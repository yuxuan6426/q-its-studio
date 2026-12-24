"""Independent offline audit of the two-wire repeat experiment.

Run from the repository with Python, NumPy and a Node runtime supporting TS:
    python tools/stability_reference.py > audit/stability.json
No SDK or network
connection is needed. The bundled JSON is the source of the observations;
this audit checks its consistency, not their physical provenance.
"""
from __future__ import annotations

import csv
import io
import json
import math
import re
import subprocess
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import NormalDist

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SHOTS = 512
TOL = 1e-12
CST = timezone(timedelta(hours=8))
# Count order is |Q26 Q20>. A logical zero on Q20 corresponds to 00 or 10.
DESIGN = {
    "ctrl00.ZZ": ((0,), [1., 0., 0., 0.]),
    "ctrl11.ZZ": ((3,), [0., 0., 0., 1.]),
    "ramsey.0": ((0, 2), [1., 0., 0., 0.]),
    "ramsey.180": ((0, 2), [0., 1., 0., 0.]),
    "bell.0.ZZ": ((0, 3), [.5, 0., 0., .5]),
    "bell.0.XX": ((0, 3), [.5, 0., 0., .5]),
    "bell.180.XX": ((0, 3), [0., .5, .5, 0.]),
    "bell.90.XX": ((0, 3), [.25, .25, .25, .25]),
}


def require(ok, detail):
    if not ok:
        raise AssertionError(detail)


def timestamp(text):
    require(isinstance(text, str) and re.fullmatch(
        r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?\+08:00", text), "Beijing timestamp")
    stamp = datetime.fromisoformat(text)
    require(stamp.tzinfo == CST, "time zone")
    return stamp


def elapsed(a, b):
    return (timestamp(b)-timestamp(a)) // timedelta(milliseconds=1)


def duration_text(ms):
    hours, rest = divmod((abs(ms)+500)//1000, 3600)
    minutes, seconds = divmod(rest, 60)
    return (f"{hours} 小时 " if hours else "") + (f"{minutes} 分 " if minutes else "") + f"{seconds} 秒"


def intervals(k):
    """Invert the two-sided score test by bisection, including both endpoints."""
    target = NormalDist().inv_cdf(.975)**2
    def inside(p):
        return (k-SHOTS*p)**2 <= target*SHOTS*p*(1-p)
    result = []
    for outside in (0., 1.):
        accepted = k/SHOTS
        for _ in range(70):
            mid = (accepted+outside)/2
            if inside(mid):
                accepted = mid
            else:
                outside = mid
        result.append(accepted)
    return result


def ideal(qcis):
    """Evaluate native instructions directly, with Q20 as least significant."""
    lines = qcis.splitlines()
    require(lines[-2:] == ["M Q20", "M Q26"], "physical measurement order")
    v = np.array([1., 0., 0., 0.], dtype=complex)
    for line in lines[:-2]:
        if line == "CZ Q20 Q26":
            v[3] *= -1
            continue
        op, q, *args = line.split()
        require(q in ("Q20", "Q26"), "physical index")
        if op in ("Y2P", "Y2M") and not args:
            sign = 1 if op == "Y2P" else -1
            gate = np.array([[1, -sign], [sign, 1]]) / np.sqrt(2)
        elif op == "RZ" and len(args) == 1:
            angle = float(args[0])
            require(math.isfinite(angle), "finite RZ angle")
            gate = np.diag(np.exp(1j*angle*np.array([-.5, .5])))
        else:
            raise ValueError("unexpected native instruction")
        v = (np.kron(np.eye(2), gate) if q == "Q20" else np.kron(gate, np.eye(2))) @ v
    return np.abs(v)**2


def nearest(rows):
    ordered = sorted((r for r in rows if r.get("started") and r["entries"]),
                     key=lambda row: timestamp(row["started"]))
    gaps = [(elapsed(a["started"], b["started"]), a, b) for a, b in zip(ordered, ordered[1:])]
    if not gaps:
        return None
    gap, a, b = min(gaps, key=lambda item: item[0])
    def stamp(r):
        return {k: r[k] for k in ("index", "submitted", "started")}
    return {"first": stamp(a), "second": stamp(b), "gap": gap}


def keys_ok(obj, required, optional=()):
    require(set(required) <= set(obj) <= set(required) | set(optional), "record fields")


class Audit:
    def __init__(self):
        self.errors = {}
        self.counts = Counter()
        self.programs = {}

    def close(self, key, got, expected):
        error = float(np.max(np.abs(np.asarray(got)-np.asarray(expected))))
        require(error < TOL, (key, error))
        self.errors[key] = max(self.errors.get(key, 0.), error)

    def source(self, data):
        keys_ok(data, ["backend", "pair", "shots", "calibration", "series"])
        require(data["backend"] == "tianyan176" and data["pair"] == [20, 26] and
                data["shots"] == SHOTS and data["calibration"] == "disabled", "fixed experiment")
        series = data["series"]
        require(1 <= len(series) <= 7, "submitted batch count")
        methods = Counter()
        timing = []
        for j, r in enumerate(series):
            keys_ok(r, ["index", "submitted", "received", "entries", "method"], ["started", "finished"])
            require(type(r["index"]) is int and 0 <= r["index"] < 7, "index")
            timestamp(r["submitted"])
            if j:
                require(series[j-1]["index"] < r["index"] and
                        elapsed(series[j-1]["submitted"], r["submitted"]) > 0, "submission order")
            method = r["method"]
            methods[method] += 1
            available = method in ("sdk", "console")
            require(available or method in ("pending", "unavailable"), "retrieval method")
            require(isinstance(r["entries"], list) and len(r["entries"]) == (8 if available else 0),
                    "row count")
            require(available == (r["received"] is not None), "return time availability")
            when = {"batch": r["index"]+1, "method": method}
            if available:
                when["returnMs"] = elapsed(r["submitted"], r["received"])
                require(when["returnMs"] >= 0, "receipt before submission")
            if "started" in r or "finished" in r:
                when["queueMs"] = elapsed(r["submitted"], r["started"])
                when["deviceMs"] = elapsed(r["started"], r["finished"])
                require(when["queueMs"] >= 0 and when["deviceMs"] > 0, "execution interval")
                if available:
                    when["retrievalMs"] = elapsed(r["finished"], r["received"])
                    require(when["retrievalMs"] >= 0, "receipt before completion")
            timing.append(when)
            if not available:
                continue
            self.counts["batchesWithCounts"] += 1
            for key, row in zip(DESIGN, r["entries"], strict=True):
                keys_ok(row, ["key", "qcis", "counts"])
                require(row["key"] == key, "protocol order")
                bins = row["counts"]
                require(len(bins) == 4 and all(type(v) is int and v >= 0 for v in bins)
                        and sum(bins) == SHOTS, "integer counts")
                require(self.programs.setdefault(key, row["qcis"]) == row["qcis"], "circuit changed")
                self.close("idealProbability", ideal(row["qcis"]), DESIGN[key][1])
                self.counts["rows"] += 1
                self.counts["shots"] += SHOTS
        if self.programs:
            require(self.programs["ramsey.0"] == self.programs["ctrl00.ZZ"], "shared native program")
            require(len(set(self.programs.values())) == 7, "distinct native programs")
        self.counts["submittedBatches"] = len(series)
        self.counts["distinctNativePrograms"] = len(set(self.programs.values()))
        return dict(methods), timing


    def series(self, data, observation, real=False):
        rows = data["series"]
        available = [r for r in rows if r["entries"]]
        match = nearest(rows)
        require(observation["closest"] == match, "closest starts")
        interval = elapsed(rows[0]["submitted"], rows[-1]["submitted"])
        require(observation["span"] == duration_text(interval), "total submission span")
        if match:
            diff = elapsed(match["first"]["submitted"], match["second"]["submitted"])
            require(observation["spacing"] == duration_text(diff), "submission interval")
        require(len(observation["metrics"]) == len(DESIGN), "metric count")
        summary = {}
        for k, (key, (bins, expected_p)) in enumerate(DESIGN.items()):
            metric = observation["metrics"][k]
            require(metric["key"] == key and metric["bins"] == list(bins), "event definition")
            require(metric["ideal"] == sum(expected_p[i] for i in bins), "ideal reference")
            require(metric["usable"] == len(available), "usable batches")
            hit_counts = []
            for r, point in zip(rows, metric["points"], strict=True):
                if not r["entries"]:
                    require(point is None, "missing observation turned into a number")
                    hit_counts.append(None)
                    continue
                hits = sum(r["entries"][k]["counts"][i] for i in bins)
                require(point["n"] == hits and point["p"] == hits/SHOTS, "event frequency")
                self.close("wilson95", [point["low"], point["high"]], intervals(hits))
                hit_counts.append(hits)
                self.counts["archivedPoints" if real else "syntheticPoints"] += 1
            ns = [v for v in hit_counts if v is not None]
            span = (max(ns)-min(ns))/SHOTS if len(ns) >= 2 else None
            require(metric["difference"] == span, "event range")
            summary[key] = {"hits": hit_counts, "spreadPercentagePoints": None if span is None else 100*span}
        return summary

    def export(self, data, report, csv_text, timing):
        require(report["format"] == "qits.stability.1" and report["data"] == data, "report source")
        require(report["total"] == self.counts["shots"], "shot total")
        require(report["binOrder"] == ["00", "01", "10", "11"], "bit order")
        closest = nearest(data["series"])
        pair = None if not closest else {
            "periods": [closest["first"]["index"]+1, closest["second"]["index"]+1],
            "startGapMs": closest["gap"],
            "submissionGapMs": abs(elapsed(closest["first"]["submitted"], closest["second"]["submitted"])),
        }
        require(report["closest"] == pair, "nearest pair report")
        expected = []
        for row, times, line in zip(data["series"], timing, report["timeline"], strict=True):
            require(line == {"period": row["index"]+1, "waitMs": times.get("queueMs"),
                             "runMs": times.get("deviceMs"), "retrievalMs": times.get("retrievalMs")},
                    "execution timeline")
            for entry in row["entries"]:
                expected.append({
                    "backend": data["backend"], "q0": "20", "q1": "26",
                    "stage": "replicate", "circuit": entry["key"], "period": str(row["index"]+1),
                    "retrieval": row["method"], "submitted": row["submitted"], "returned": row["received"],
                    "shots": str(SHOTS), "device_start": row.get("started", ""),
                    "device_end": row.get("finished", ""), "qcis": entry["qcis"],
                    **{format(i, "02b"): str(v) for i, v in enumerate(entry["counts"])},
                })
        # The quoted QCIS field contains newlines. Never split this CSV by line.
        parsed = list(csv.DictReader(io.StringIO(csv_text, newline="")))
        require(parsed == expected, "CSV provenance, ordering, timestamps, programs or counts")
        self.counts["csvRows"] = len(parsed)
        return pair


def scenarios(data):
    """Seven synthetic periods, including a later submission that starts earlier."""
    from copy import deepcopy
    prototype = next(r for r in data["series"] if len(r["entries"]) == 8)
    base = datetime(2026, 12, 1, 18, 12, 0, tzinfo=CST)
    sentinels = [[512, 0, 0, 0], [0, 512, 0, 0], [0, 0, 512, 0], [0, 0, 0, 512],
                 [1, 0, 511, 0], [0, 1, 0, 511], [127, 213, 91, 81]]
    synthetic = dict(data, series=[])
    for i in range(7):
        submitted = base+timedelta(minutes=i*80)
        wait = 4_870_000 if i == 1 else 45_875 if i == 2 else 5800+i
        started = submitted+timedelta(milliseconds=wait)
        finished = started+timedelta(milliseconds=2500+i)
        received = finished+timedelta(milliseconds=7400+i)
        entries = deepcopy(prototype["entries"])
        for k, entry in enumerate(entries):
            entry["counts"] = sentinels[(k+i) % len(sentinels)]
        synthetic["series"].append(dict(
            index=i, method="console" if i == 1 else "sdk", entries=entries,
            submitted=submitted.isoformat(timespec="seconds"),
            started=started.isoformat(timespec="milliseconds"),
            finished=finished.isoformat(timespec="milliseconds"),
            received=received.isoformat(timespec="milliseconds")))
    sparse = deepcopy(synthetic)
    for j, method in [(1, "pending"), (5, "unavailable")]:
        sparse["series"][j].update(method=method, received=None, entries=[])
    for k in ("started", "finished"):
        del sparse["series"][4][k]
    single = dict(sparse, series=[sparse["series"][4]])
    absent = dict(sparse, series=[sparse["series"][1], sparse["series"][5]])
    return [synthetic, sparse, single, absent]



ADAPTER = r"""
import assert from 'node:assert/strict'
import data from './src/content/stability.json' with {type:'json'}
import {assemble,closestStarts,duration,measures,periods,repeatRows,since,
 stabilityCSV,stabilityReport,values} from './src/lab/stability.ts'
import {replay} from './tools/replay.mjs'

const roundTrip=x=>JSON.parse(JSON.stringify(x))
function describe(list){
 const closest=closestStarts(list)
 const metrics=measures.map(([key,,,bins,ideal],k)=>{
   const {points,difference,usable}=values(k,list)
   const clean=points.map((point,j)=>{
     if(point===null)return null
     const {x,...summary}=point
     assert.deepEqual(x.row,list[j].batch.entries[k])
     assert.equal(x.batch.period,list[j].index+1)
     assert.equal(x.batch.retrieval,list[j].method)
     return summary
   })
   return {key,bins,ideal,usable,difference,points:clean}
 })
 return {metrics,closest,span:duration(list[0].submitted,list.at(-1).submitted),
   spacing:closest?duration(closest.first.submitted,closest.second.submitted):null}
}
function run(fixtures){
 const report=stabilityReport(),current=describe(periods)
 assert.deepEqual(report.metrics,current.metrics)
 const replayText=replay(roundTrip(report))
 const archive=repeatRows.map(({batch,row})=>({...batch,entries:[row]}))
 const libraryText=archive.length?replay(roundTrip(archive)):[]
 const prefixes=periods.map((_,i)=>{
   const shorter=stabilityReport(i+1)
   replay(roundTrip(shorter))
   assert.deepEqual(shorter.data.series,data.series.slice(0,i+1))
   assert.deepEqual(shorter.timeline,report.timeline.slice(0,i+1))
   assert.deepEqual(shorter.metrics,describe(periods.slice(0,i+1)).metrics)
   return {total:shorter.total,closest:shorter.closest}
 })
 for(const record of periods)
   assert.equal(since(record.submitted),record.submitted.slice(5,16).replace('T',' '))
 const synthetic=fixtures.map(f=>describe(assemble(f)))
 let rejected=0
 const fails=fn=>{assert.throws(fn);rejected++}
 for(const n of [0,-1,1.5,'1',periods.length+1])fails(()=>stabilityReport(n))
 const badData=[
   d=>d.series=[],d=>d.series.push(d.series.at(-1)),d=>delete d.series[1],
   d=>d.backend='other',d=>d.pair=['20','26'],d=>d.pair.reverse(),d=>d.shots=1024,
   d=>d.calibration='enabled',d=>d.note=1,d=>d.series[0].extra=1,
   d=>d.series[2].index=1,d=>d.series[0].method='unknown',
   d=>d.series[0].features=[],d=>d.series[0].entries[0].extra=1,
   d=>d.series[0].submitted=2025,d=>d.series[0].submitted='2026-02-31T00:00:00+08:00',
   d=>d.series[0].submitted='2026-02-01',d=>d.series[0].submitted='2026-01-01T08:00:00Z',
   d=>d.series[0].submitted='2026-01-01T24:00:00+08:00',
   d=>d.series[1].submitted=d.series[0].submitted,
   d=>delete d.series[0].started,d=>delete d.series[0].finished,
   d=>d.series[0].finished=d.series[0].started,
   d=>d.series[0].received=d.series[0].submitted,
   d=>d.series[0].received=null,d=>d.series[1].method='pending',
   d=>d.series[0].entries.reverse(),d=>delete d.series[0].entries[1],
   d=>d.series[0].entries[0].counts[1]+=1,
   d=>d.series[0].entries[0].counts=[511.5,.5,0,0],
   d=>d.series[0].entries[0].counts=[-1,512,1,0],
   d=>d.series[0].entries[0].qcis=d.series[0].entries[3].qcis,
   d=>d.series[0].entries[2].key=d.series[0].entries[0].key,
 ]
 for(const alter of badData){
   const wrong=structuredClone(fixtures[0])
   alter(wrong)
   fails(()=>assemble(wrong))
 }
 const badReport=[
   d=>d.total++,d=>d.timeline[0].runMs+=1e-12,d=>d.data.series[0].index+=1e-12,
   d=>d.data.series[1].method='sdk',d=>d.data.series[1].entries[0].counts[1]+=1e-12,
   d=>{const c=d.data.series[0].entries[0].counts;c[0]--;c[1]++},
   d=>d.metrics[1].points[0].n+=1e-12,d=>d.metrics[2].points[0].low+=.01,
   d=>d.metrics[5].difference+=.01,d=>d.metrics[6].bins.reverse(),
   d=>d.binOrder.reverse(),d=>d.closest.startGapMs++,d=>d.data.series.splice(1,1)
 ]
 for(const alter of badReport){
   const wrong=structuredClone(report)
   alter(wrong)
   fails(()=>replay(wrong))
 }
 const repeated=structuredClone(archive)
 repeated.push(repeated[0])
 fails(()=>replay(repeated))
 const wrong=structuredClone(archive)
 wrong[8].retrieval='sdk'
 fails(()=>replay(wrong))
 console.log(JSON.stringify({report,current,prefixes,synthetic,csv:stabilityCSV(),rejected,
   replayText,libraryText,node:process.versions.node}))
}
"""



# A separate Node process sees only the in-memory synthetic archive below.
# No repository file is replaced. Exercise seven-period exports while the
# actual period count may be lower, with no synthetic data in the real report.
VIRTUAL = r"""
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
async function run(virtual){
 const url=new URL('./src/content/stability.json',import.meta.url).href
 registerHooks({load(spec,ctx,next){
   if(spec!==url)return next(spec,ctx)
   return {format:'json',source:JSON.stringify(virtual),shortCircuit:true}
 }})
 const {closestStarts,duration,periods,stabilityCSV,stabilityReport}=await import('./src/lab/stability.ts')
 const {replay}=await import('./tools/replay.mjs')
 const report=stabilityReport(),closest=closestStarts(periods)
 assert.deepEqual(report.data,virtual)
 const prefixes=periods.map((_,i)=>{
   const shorter=stabilityReport(i+1)
   replay(JSON.parse(JSON.stringify(shorter)))
   assert.deepEqual(shorter.data.series,virtual.series.slice(0,i+1))
   return {total:shorter.total,closest:shorter.closest}
 })
 const current={closest,metrics:report.metrics,span:duration(periods[0].submitted,periods.at(-1).submitted),
   spacing:closest?duration(closest.first.submitted,closest.second.submitted):null}
 console.log(JSON.stringify({current,report,prefixes,csv:stabilityCSV()}))
}
"""


def observe(root, script, data):
    command = script + "\nawait run(" + json.dumps(data) + ")\n"
    result = subprocess.run(["node", "--input-type=module"], cwd=root, check=True,
                            input=command, stdout=subprocess.PIPE, encoding="utf-8", timeout=60)
    return json.loads(result.stdout)


def prefix_check(data, archive):
    for n, got in enumerate(archive, 1):
        head = data["series"][:n]
        expected_shots = sum(len(r["entries"]) for r in head)*SHOTS
        require(got["total"] == expected_shots, "prefix volume")
        closest = nearest(head)
        if closest is None:
            require(got["closest"] is None, "insufficient start times")
        else:
            a, b = closest["first"], closest["second"]
            require(got["closest"] == {"periods": [a["index"]+1, b["index"]+1],
                    "startGapMs": closest["gap"], "submissionGapMs": abs(elapsed(a["submitted"], b["submitted"]))},
                    "prefix closest starts")
    require(len(archive) == len(data["series"]), "prefix count")


def cli_check(root, report, work):
    """Run the file-based CLI on an unmodified export and a changed copy."""
    from copy import deepcopy
    from tempfile import TemporaryDirectory
    forged = deepcopy(report)
    forged["data"]["series"][1]["method"] = "sdk"
    with TemporaryDirectory(dir=work) as temp:
        file = Path(temp).resolve()/"repeat.json"
        for document, expected in ((report, 0), (forged, 1)):
            file.write_text(json.dumps(document), encoding="utf-8")
            result = subprocess.run(["node", "tools/check-report.mjs", str(file)], cwd=root,
                                    capture_output=True, encoding="utf-8", timeout=60)
            require(result.returncode == expected, "file replay status")
            if not expected:
                require(str(report["total"]) in result.stdout, "CLI volume")


def main(root=ROOT, work=None):
    data = json.loads((root/"src/content/stability.json").read_text(encoding="utf-8"))
    audit = Audit()
    methods, timing = audit.source(data)
    cases = scenarios(data)
    observed = observe(root, ADAPTER, cases)
    summary = audit.series(data, observed["current"], real=True)
    nearest_pair = audit.export(data, observed["report"], observed["csv"], timing)
    prefix_check(data, observed["prefixes"])
    cli_check(root, observed["report"], work)
    require(str(audit.counts["shots"]) in observed["replayText"][0], "JSON volume")
    require(str(audit.counts["shots"]) in observed["libraryText"][0], "catalogue volume")
    for fixture, actual in zip(cases, observed["synthetic"], strict=True):
        audit.series(fixture, actual)
    # Exercise both a complete synthetic seventh round and a seven-period
    # archive containing pending and unavailable rows with missing clock data.
    virtual_rows = []
    for fixture in cases[:2]:
        test = Audit()
        _, times = test.source(fixture)
        result = observe(root, VIRTUAL, fixture)
        test.series(fixture, result["current"])
        test.export(fixture, result["report"], result["csv"], times)
        prefix_check(fixture, result["prefixes"])
        virtual_rows.append(test.counts["csvRows"])
    require(virtual_rows == [56, 40], "seven-period CSV lengths")
    rows = data["series"]
    require(rows[1]["index"] == 1 and rows[1]["method"] == "console", "period two provenance")
    # A returned file is not a second device start. The third receipt
    # preceded the second even though both submissions and starts were ordered.
    require(elapsed(rows[1]["received"], rows[2]["received"]) < 0, "receipt reversal")
    def gaps(field):
        return [elapsed(a[field], b[field]) if a.get(field) and b.get(field) else None
                for a, b in zip(rows, rows[1:])]
    print(json.dumps({
        "format": "qits.stability.audit.1",
        "versions": {"numpy": np.__version__, "python": sys.version.split()[0], "node": observed["node"]},
        "coverage": dict(audit.counts), "retrievalMethods": methods,
        "checks": {"replayedArchivePrefixes": len(observed["prefixes"]),
                   "adversarialCasesRejected": observed["rejected"], "fileChecks": 2,
                   "syntheticSevenPeriodCSVRows": virtual_rows},
        "maximumAbsoluteError": {k: float(f"{v:.5g}") for k, v in audit.errors.items()},
        "absoluteTolerance": TOL,
        "timeline": timing, "closestStarts": nearest_pair,
        "submissionSpanMs": elapsed(rows[0]["submitted"], rows[-1]["submitted"]),
        "adjacentGapsInSubmissionOrderMs": {k: gaps(k) for k in ("submitted", "started", "received")},
        "metrics": summary,
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
