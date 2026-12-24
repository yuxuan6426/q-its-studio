"""Offline cross-check of input probes, synchronized frames, and the sign archive.

Run with Python, NumPy, Qiskit and a Node release with native TypeScript support:
    python tools/probes_reference.py > audit/probes.json
QITS_COMPILER_LIB may point to an isolated directory containing the Python packages.
The Node adapter only collects application outputs. Expected amplitudes, readout
probabilities, pulse operators and hit counts are computed independently below.
"""
from __future__ import annotations

import csv
import io
import itertools
import json
import math
import os
import subprocess
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from random import Random
from statistics import NormalDist

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator

ROOT = Path(__file__).resolve().parents[1]
SEED = 416029
EPS = 2e-12
THRESHOLD = 1e-8
LINK = ("CX", "CZ", "CP", "SWAP")
TURN = ("RX", "RY", "RZ", "CP")
SINGLE = ("H", "X", "Y", "Z", "S", "SDG", "T", "TDG", "RX", "RY", "RZ", "SX", "SXDG")
SHOTS = 512
DEVICE = {"tianyan_sw": [0, 1], "tianyan176": [20, 26]}
BASES = ("Z", "X", "Y")
BRAS = np.array([
    np.eye(2),
    np.array([[1, 1], [1, -1]]) / np.sqrt(2),
    np.array([[1, -1j], [1, 1j]]) / np.sqrt(2),
])

ADAPTER = r"""
import assert from 'node:assert/strict'
import {beat,score,validScore} from './src/composer/score.ts'
import {probabilities,state} from './src/composer/wave.ts'
import {duet} from './src/composer/duet.ts'
import {probeInputs,probeReport,feed,prefix,hiddenSign} from './src/composer/probes.ts'
import {signRows,signReport,signCsv,signRecord,unpackSign} from './src/lab/signStudy.ts'
import {replay} from './tools/replay.mjs'

function run(cases){
 const good=score(2,[]),pending=score(2,[beat('CX',0,0)]),one=score(1,[])
 for(const x of [pending,one,{...good,steps:65},{...good,axes:['X','K']}]){
  assert.throws(()=>probeInputs(x,good))
  assert.throws(()=>probeInputs(good,x))
 }
 for(const text of ['','0','+++','++','A0','0 ',0,null,['0','1']])
  assert.throws(()=>prefix(text,2))
 assert.throws(()=>feed(pending,'00'))
 assert.throws(()=>duet(good,pending))
 for(const x of [pending,one]){
   const d=duet(x,good)
   assert.ok(!d.sameWidth && !d.sameReadout && d.process===null)
   assert.ok(d.frames.every(t=>t.overlap===null && t.tv===null && t.apart===null))
 }
 const specimen=probeInputs(hiddenSign.a,hiddenSign.b)
 assert.throws(()=>specimen.inspect('++'))
 const saved=probeReport(specimen,specimen.inspect('0+'))
 const copy=()=>JSON.parse(JSON.stringify(saved))
 replay(copy())
 const changes=[x=>x.selected='00',x=>x.threshold=1,x=>x.tests[0].distance=.2,
  x=>x.prepared[0].notes.pop(),x=>x.readouts[0].tv=.3,x=>x.processOverlapIgnoringReadout=1]
 for(const alter of changes){
   const corrupted=copy()
   alter(corrupted)
   assert.throws(()=>replay(corrupted))
 }
 const report=signReport()
 const sign={rows:signRows,report,csv:signCsv()}
 replay(report)
 for(const row of signRows){
   const record=signRecord(row)
   assert.deepEqual(record.logical,row.counts)
   assert.deepEqual(record.mapping,row.path)
   assert.equal(record.qcis,row.qcis)
 }
 const badBatches=[
   b=>b[0].rows.reverse(),b=>b[1].path.reverse(),b=>b[2].submitted=b[1].received,
   b=>b[2].rows[3].counts[2]++,b=>b[3].rows[8].qcis+='x'
 ]
 for(const edit of badBatches){
   const invalid=structuredClone(report.data)
   edit(invalid.batches)
   assert.throws(()=>unpackSign(invalid))
 }
 const forged=structuredClone(report)
 forged.data.batches[1].rows[0].counts[0]++
 forged.data.batches[1].rows[0].counts[1]--
 assert.throws(()=>replay(forged))
 const pairs=cases.map(([a,b])=>{
   const frozen=JSON.stringify([a,b])
   const scan=probeInputs(a,b),d=duet(a,b)
   const picks=['best','available','zero','binary'].map(k=>scan[k].pattern)
   const views={}
   const outputs=scan.tests.map(({pattern},j)=>{
     const prepared=[a,b].map(s=>feed(s,pattern))
     if(a.n<=3 || j===scan.tests.length-1 || picks.includes(pattern) || j===3){
       const view=scan.inspect(pattern)
       assert.deepEqual(view.prepared,prepared)
       views[pattern]=view.prediction
     }
     return prepared.map((s,k)=>{
       if(!s)return null
       assert.ok(validScore(s))
       assert.deepEqual(s.axes,(k?b:a).axes)
       return [s.notes.length,s.steps,Array.from(state(s,false)),probabilities(state(s))]
     })
   })
   assert.equal(JSON.stringify([a,b]),frozen)
   return {tests:scan.tests,picks,process:scan.process,views,outputs,d}
 })
 console.log(JSON.stringify({pairs,sign,saved,negative:changes.length+badBatches.length+1,node:process.versions.node}))
}
"""


def check(condition, detail):
    if not condition:
        raise AssertionError(detail)


def gate(op, q, at, to=-1, deg=0):
    return dict(op=op, q=q, at=at, to=to, deg=deg)


def score(n, notes=(), axes=None, steps=None):
    return dict(n=n, notes=list(notes), axes=list(axes or "Z"*n),
                steps=steps or max((g["at"] + 1 for g in notes), default=1))


def fixtures():
    rng = Random(SEED)

    def random_score(n, length, axes, steps, last):
        times = rng.sample(range(steps-1), length-1) + [steps-1] if last else rng.sample(range(steps), length)
        notes = []
        for at in times:
            op = rng.choice(SINGLE + (LINK * 2 if n > 1 else ()))
            q = rng.randrange(n)
            t = rng.choice([i for i in range(n) if i != q]) if op in LINK else -1
            angle = rng.uniform(-720, 720) if op in TURN else 0
            notes.append(gate(op, q, at, t, angle))
        return score(n, notes, axes, steps)

    for n in range(1, 7):
        axes = ("XYZ"*2)[:n]
        for lengths in [(17, 11), (12, 29), (63, 42), (64, 14)]:
            a, b = lengths
            other = ("YZX"*2)[:n] if a == 12 else axes
            yield random_score(n, a, axes, 64 if a >= 63 else a+4, True), \
                random_score(n, b, other, 64, True)
        # Parallel diagonal rotations leave every classical truth-table entry unchanged.
        diagonal = [gate("RZ", i, 63, deg=(i+1)*28.12*(-1)**i) for i in range(n)]
        yield score(n, axes=axes), score(n, diagonal, axes)
    yield score(1), score(1, [gate("RY", 0, 0, deg=-360), gate("RZ", 0, 1, deg=720)])
    yield score(1, axes="X"), score(1, [gate("RY", 0, 0, deg=.001)], "X")
    yield score(1, [gate("RY", 0, 0, deg=70)]), score(1, [dict(q=0, op="RY", at=0, deg=70, to=-1)])
    yield score(1, [gate("H", 0, 0), gate("H", 0, 4)]), \
        score(1, [gate("H", 0, 0), gate("Z", 0, 2), gate("H", 0, 4)])
    yield score(2), score(2, [gate("CP", 0, 63, 1, -93.7)])
    yield score(2), score(2, [gate("RY", 0, 0, deg=1.1458926719498413e-6),
                              gate("RZ", 1, 0, deg=1.0249380625208506e-8)])
    yield score(2, [gate("CX", 0, 0, 1)]), score(2, [gate("RY", 1, 0, deg=90),
        gate("CZ", 0, 1, 1), gate("RY", 1, 2, deg=-90)])


def timeline(s, steps):
    """Propagate a full matrix by one Qiskit operator per populated beat."""
    n = s["n"]
    u = np.eye(2**n, dtype=complex)
    yield u
    for at in range(steps):
        layer = QuantumCircuit(n)
        for g in s["notes"]:
            if g["at"] != at:
                continue
            op = g["op"]
            args = [math.radians(g["deg"])] if op in TURN else []
            args.append(g["q"])
            if op in LINK:
                args.append(g["to"])
            getattr(layer, op.lower())(*args)
        if layer.data:
            u = Operator(layer).data @ u
        yield u


def kron(factors):
    out = 1
    for arr in factors:
        out = np.kron(out, arr)
    return out


def vector(label):
    states = {"0": [1, 0], "1": [0, 1], "+": np.ones(2)/np.sqrt(2)}
    return kron(states[d] for d in label)


def axes_operator(axes):
    return kron(BRAS[BASES.index(ch)] for ch in reversed(axes))


def all_readouts(states, n):
    """Tensor all measurement bras onto each state, most significant wire first."""
    a = states
    for q in reversed(range(n)):
        group = a.reshape(2, -1, 1 << (n-1-q), 2, 1 << q)
        a = np.einsum("bji,skuit->skbujt", BRAS, group).reshape(2, -1, 1 << n)
    probabilities = np.abs(a)**2
    tv = np.abs(probabilities[0]-probabilities[1]).sum(axis=-1)/2
    return {"".join(p): v for p, v in zip(itertools.product(BASES, repeat=n), tv)}


def distance(u, v):
    # Orthogonal residual equals the pure-state trace distance. It remains
    # accurate near coincidence without subtracting two nearly equal squares.
    return np.linalg.norm(v - u * (np.vdot(u, v)/np.vdot(u, u))) / np.linalg.norm(v)


def process(u, v):
    return abs(np.vdot(u, v)/len(u))**2


class Audit:
    def __init__(self):
        self.counts = Counter()
        self.errors = {}

    def close(self, label, got, expected):
        err = float(np.max(np.abs(np.asarray(got) - np.asarray(expected))))
        check(err <= EPS, (label, err))
        self.errors[label] = max(self.errors.get(label, 0), err)

    def frames(self, s, t, d):
        steps = max(s["steps"], t["steps"])
        same = s["axes"] == t["axes"]
        check(d["complete"] and d["sameWidth"] and d["sameReadout"] == same, "duet eligibility")
        check(d["steps"] == steps and len(d["frames"]) == steps+1, "duet duration")
        check(d["padded"] == [dict(x, steps=steps) for x in (s, t)], "duet padding")
        first = dict(gate=None, state=None, distribution=None)
        read = axes_operator(s["axes"])
        for h, (m, n) in enumerate(zip(timeline(s, steps), timeline(t, steps))):
            a, b = m[:, 0], n[:, 0]
            frame = d["frames"][h]
            gates = [sorted([g for g in x["notes"] if g["at"] == h-1],
                            key=lambda g: g["q"]) for x in (s, t)]
            changed = gates[0] != gates[1]
            check(frame["head"] == h and frame["gates"] == gates and frame["changed"] == changed,
                  ("gate difference", h, gates))
            apart = distance(a, b)
            self.close("frameFidelity", frame["overlap"], abs(np.vdot(a, b))**2)
            self.close("frameDistance", frame["apart"], apart)
            tv = 0
            if same:
                tv = np.abs(np.abs(read @ a)**2 - np.abs(read @ b)**2).sum()/2
                self.close("frameTV", frame["tv"], tv)
            else:
                check(frame["tv"] is None, "incompatible axes")
            for key, found in zip(first, (changed, apart >= THRESHOLD, tv >= THRESHOLD)):
                if found and first[key] is None:
                    first[key] = h
            self.counts["frames"] += 1
        check(all(d[k] == v for k, v in first.items()), ("first change", first, [d[k] for k in first]))
        if same:
            self.close("process", d["process"], process(m, n))
        else:
            check(d["process"] is None, "duet process with incompatible axes")
        return m, n

    def pair(self, s, t, obs):
        n = s["n"]
        labels = {"".join(p) for p in itertools.product("01+", repeat=n) if p.count("+") <= 1}
        rows = obs["tests"]
        check({r["pattern"] for r in rows} == labels and len(rows) == len(labels), "input coverage")
        check(len(rows) == (2**n + n*2**(n-1)), "input cardinality")
        u, v = self.frames(s, t, obs["d"])
        self.close("process", obs["process"], process(u, v))
        read = [axes_operator(x["axes"]) for x in (s, t)]
        # Validate the actual picker against the measured table and a separately
        # evaluated near-tie tolerance. Avoid depending on machine epsilon for ties.
        valid = []
        for row, observed in zip(rows, obs["outputs"], strict=True):
            label = row["pattern"]
            cost = n-label.count("0")
            ket = vector(label)
            psi = np.stack([u @ ket, v @ ket])
            d = distance(*psi)
            fits = max(len(s["notes"]), len(t["notes"])) + cost <= 64
            self.close("inputDistance", row["distance"], d)
            check(row["overhead"] == cost and row["fits"] == fits, "budget")
            valid.append((label, float(d), fits, cost))
            self.counts["inputs"] += 1
            self.counts["singlePlusInputs"] += int("+" in label)
            for index, x in enumerate((s, t)):
                total = len(x["notes"]) + cost
                out = observed[index]
                if total > 64:
                    check(out is None, "write beyond 64 gates")
                    self.counts["blockedWrites"] += 1
                    continue
                count, steps, raw, prob = out
                check(count == total and 1 <= steps <= 64, "prefix size")
                amp = np.asarray(raw[::2]) + 1j*np.asarray(raw[1::2])
                self.close("amplitude", amp, psi[index])
                self.close("probability", prob, np.abs(read[index] @ psi[index])**2)
                self.counts["checkedWrites"] += 1
                if cost and any(g["at"] == 63 for g in x["notes"]):
                    self.counts["compactedWrites"] += 1
            if label not in obs["views"]:
                continue
            view = obs["views"][label]
            self.close("viewFidelity", view["overlap"], abs(np.vdot(*psi))**2)
            self.close("helstrom", view["bound"], (1+d)/2)
            table = all_readouts(psi, n)
            ranks = view["options"]
            check(len(ranks) == 3**n and set(table) == {r["basis"] for r in ranks}, "Pauli coverage")
            ref = s["axes"][::-1]
            prev = 1
            for axis in ranks:
                key = axis["basis"]
                self.close("pauliTV", axis["tv"], table[key])
                check(axis["edits"] == sum(x != y for x,y in zip(key, ref)), "axis order")
                check(table[key] <= prev+EPS and table[key] <= d+EPS, "ranking or pure-state bound")
                prev = table[key]
            self.counts["views"] += 1
            self.counts["pauliReadouts"] += len(table)
        options = [valid, [r for r in valid if r[2]], [r for r in valid if r[0] == "0"*n],
                   [r for r in valid if "+" not in r[0]]]
        for family, pick in zip(options, obs["picks"], strict=True):
            best = max(r[1] for r in family)
            chosen = next(r for r in family if r[0] == pick)
            check(best-chosen[1] <= 1.1e-12, ("input ranking", chosen, best))
            check((best >= THRESHOLD) == (chosen[1] >= THRESHOLD), "detection boundary")
        self.counts["pairs"] += 1
        self.counts["limitedPicks"] += int(obs["picks"][0] != obs["picks"][1])



PRIMARY = [("00", "ZZ"), ("11", "ZZ"), ("01", "ZZ"), ("10", "ZZ"), ("0+", "ZZ"), ("0+", "XX")]
CONTROLS = ["read", "round", "linked"]


def schedule(primary):
    if primary:
        return [(p, axis, s) for j, (p, axis) in enumerate(PRIMARY)
                for s in ("BA" if j % 2 else "AB")]
    return [(p, "ZZ", CONTROLS[(j+k) % 3])
            for k, p in enumerate(["01", "10", "00", "11"]) for j in range(3)]


def pulse_matrix(qcis, path):
    circuit = QuantumCircuit(2)
    wires = [f"Q{x}" for x in path]
    lines = qcis.splitlines()
    check(lines[-2:] == [f"M {q}" for q in wires], "physical measurement order")
    for line in lines[:-2]:
        op, wire, *args = line.split()
        q = wires.index(wire)
        if op in ("X2P", "X2M", "Y2P", "Y2M"):
            check(not args, "malformed pulse")
            turn = circuit.rx if op[0] == "X" else circuit.ry
            turn((1 if op[2] == "P" else -1) * math.pi / 2, q)
        elif op == "CZ" and len(args) == 1:
            circuit.cz(q, wires.index(args[0]))
        elif op == "RZ" and len(args) == 1:
            circuit.rz(float(args[0]), q)
        else:
            raise ValueError("unrecognized QCIS operation")
    return Operator(circuit).data


def target_matrix(pattern, axis, side):
    # A is CX. B is CX followed by Z on the *control*, which changes the
    # relative sign of the control=1 branch. Both retain all 4 columns.
    circuit = QuantumCircuit(2)
    for q, ch in enumerate(pattern[::-1]):
        if ch == "1":
            circuit.x(q)
        elif ch == "+":
            circuit.h(q)
    if side in ("A", "B", "linked"):
        circuit.cx(0, 1)
    if side == "B":
        circuit.z(0)
    if axis == "XX":
        circuit.ry(-math.pi/2, 0)
        circuit.ry(-math.pi/2, 1)
    return Operator(circuit).data


def wilson(k, n):
    # Invert the score-test acceptance inequality using the quadratic roots.
    z2 = NormalDist().inv_cdf(.975)**2
    return sorted(np.roots([n*n+n*z2, -2*k*n-n*z2, k*k]))


def archive_check(audit, observed, path):
    archive = json.loads(path.read_text(encoding="utf-8"))
    rep, rows = observed["report"], observed["rows"]
    csv_rows = list(csv.DictReader(io.StringIO(observed["csv"])))
    check(rep["data"] == archive and len(archive["batches"]) == 4, "archived report")
    check(len(rows) == len(csv_rows) == 48 and rep["total"] == 48*SHOTS, "archive size")
    check(rep["primaryDecision"] == dict(input="0+", basis="XX", prior=[.5, .5],
                                         guess=["A", "B", "B", "A"]), "sign rule")
    check(rep["diagnosticColumns"] == CONTROLS and rep["order"] == "Q1 Q0", "column order")
    prev = None
    results = {}
    records = {}
    spans = []
    for j, batch in enumerate(archive["batches"]):
        kind = "primary" if j < 2 else "diagnostic"
        name = list(DEVICE)[j % 2]
        address = DEVICE[name]
        check(batch["backend"] == name and batch["type"] == kind and batch["path"] == address,
              "device schedule")
        check(batch["calibration"] == "disabled" and batch["shots"] == SHOTS, "acquisition setup")
        start, stop = [datetime.fromisoformat(batch[k].replace("Z", "+00:00"))
                       for k in ("submitted", "received")]
        check((prev is None or prev < start) and start < stop, "batch chronology")
        local = timezone(timedelta(hours=8))
        spans.append([t.astimezone(local).isoformat(timespec="milliseconds") for t in (start, stop)])
        prev = stop
        for i, (raw, key) in enumerate(zip(batch["rows"], schedule(j < 2), strict=True)):
            row, flat = rows[12*j+i], csv_rows[12*j+i]
            pattern, axis, side = key
            check(tuple(raw[k] for k in ("input", "axis", "side")) == key, "presentation order")
            counts = raw["counts"]
            check(len(counts) == 4 and sum(counts) == SHOTS and
                  all(type(x) is int and x >= 0 for x in counts), "bin count")
            check(all(raw[k] == row[k] for k in raw), "archive vs app")
            check(row["backend"] == name and row["kind"] == kind and row["sequence"] == i+1,
                  "application row order")
            check(row["program"]["layout"] == [0, 1], "logical output order")
            matrix, expected = pulse_matrix(raw["qcis"], address), target_matrix(*key)
            phase = np.vdot(expected, matrix)
            # A single phase across the complete matrix. Per-column phases
            # would accept a lost minus sign on the controlled branch.
            audit.close("qcisMatrix", matrix, expected * phase/abs(phase))
            p = np.abs(expected[:, 0])**2
            audit.close("signProbability", row["ideal"], p)
            support = np.flatnonzero(p > 1e-12)
            hits = sum(counts[k] for k in support)
            expected_bin = int(support[0]) if len(support) == 1 else None
            target = format(expected_bin, "02b") if expected_bin is not None else (
                "同值" if set(support) == {0, 3} else "异值")
            check(row["expected"] == expected_bin and row["target"] == target, "target event")
            check(row["equal"] == counts[0]+counts[3], "same-bit count")
            event = row["observed"]
            check((event["hits"], event["total"]) == (hits, SHOTS), "hit count")
            audit.close("hitRate", event["value"], hits/SHOTS)
            audit.close("wilson", event["interval"], wilson(hits, SHOTS))
            check([int(flat[w]) for w in ("00", "01", "10", "11")] == counts, "CSV bins")
            check([flat[k] for k in ("batch", "backend", "input", "axis", "variant", "target")] ==
                  [kind, name, pattern, axis, side, target], "CSV keys")
            check([flat[k+"_utc"] for k in ("submitted", "received")] ==
                  [batch["submitted"], batch["received"]], "CSV times")
            check([int(flat[k]) for k in ("sequence", "q0", "q1", "shots", "hits")] ==
                  [i+1, *address, SHOTS, hits], "CSV row")
            audit.close("hitRate", float(flat["observed"]), hits/SHOTS)
            records[(name, *key)] = (p, np.asarray(counts), hits, raw["qcis"])
            audit.counts["signPrograms"] += 1
            audit.counts["signShots"] += SHOTS
    for name, table in zip(DEVICE, rep["analysis"], strict=True):
        check(table["backend"] == name, "device association")
        for (p, axis), pair in zip(PRIMARY, table["comparisons"], strict=True):
            left, right = [records[(name, p, axis, side)] for side in "AB"]
            check((pair["input"], pair["axis"]) == (p, axis), "pair association")
            audit.close("idealPairTV", pair["ideal"], np.abs(left[0]-right[0]).sum()/2)
            audit.close("observedPairTV", pair["empirical"], np.abs(left[1]-right[1]).sum()/(2*SHOTS))
        x = [records[(name, "0+", "XX", s)][2] for s in "AB"]
        z = [records[(name, "0+", "ZZ", s)][2] for s in "AB"]
        check(table["test"] == dict(hits=sum(x), total=2*SHOTS, value=sum(x)/(2*SHOTS)), "main score")
        groups = {}
        for q0, group in zip("01", table["groups"], strict=True):
            check(group["control"] == q0, "control stratification")
            totals = {}
            for side, value in zip(CONTROLS, group["values"], strict=True):
                k = sum(records[(name, q1+q0, "ZZ", side)][2] for q1 in "01")
                check(value == dict(hits=k, total=2*SHOTS, value=k/(2*SHOTS)), "diagnostics")
                totals[side] = k
            groups[q0] = totals
            for q1 in "01":
                read, trip, linked = [records[(name, q1+q0, "ZZ", s)][3] for s in CONTROLS]
                without_cz = "\n".join(line for line in linked.splitlines() if not line.startswith("CZ "))
                check(trip == without_cz and linked.count("CZ ") == 1, "single inserted CZ")
                if q1 == "0":
                    wire = "Q"+str(DEVICE[name][1])
                    check(f"Y2P {wire}\nY2M {wire}" in read and
                          f"Y2M {wire}\nY2P {wire}" in trip, "idle target pulse order")
        results[name] = {"xxCorrectAB": x, "xxTotalCorrect": sum(x), "zzEqualAB": z,
                         "diagnosticHitsByQ0": groups}
    return {"batchTimesUTCPlus08": spans, "shotsPerRow": SHOTS, "shotsPerGroup": 2*SHOTS,
            "results": results}



def main(root=ROOT):
    cases = list(fixtures())
    proc = subprocess.run(["node", "--input-type=module"], cwd=root, check=True,
                          input=ADAPTER + "\nrun(" + json.dumps(cases) + ")\n",
                          stdout=subprocess.PIPE, encoding="utf-8", timeout=120)
    app = json.loads(proc.stdout)
    audit = Audit()
    for pair, result in zip(cases, app["pairs"], strict=True):
        audit.pair(*pair, result)
    sample = app["saved"]
    check(sample["maximum"] == "0+" and sample["maximumBinary"] == "00", "hidden-sign pick")
    check(sample["order"] == "rightmost bit is Q0" and sample["threshold"] == THRESHOLD, "input format")
    check(sample["prefix"] == [gate("H", 0, 0)], "hidden-sign prefix")
    audit.close("process", sample["processOverlapIgnoringReadout"], 0)
    audit.close("viewFidelity", sample["stateFidelity"], 0)
    audit.close("helstrom", sample["pureStateBound"], 1)
    check({t["basis"] for t in sample["readouts"] if t["tv"] > EPS} == {"XX", "YY"}, "sign readouts")
    report = archive_check(audit, app["sign"], root/"src/content/sign-study.json")
    check(audit.counts["limitedPicks"] and audit.counts["compactedWrites"], "capacity coverage")
    audit.counts["tamperRejections"] = app["negative"]
    print(json.dumps({
        "format": "qits.probes.audit.1", "seed": SEED, "widths": [1, 2, 3, 4, 5, 6],
        "versions": {"qiskit": qiskit.__version__, "numpy": np.__version__,
                     "python": sys.version.split()[0], "node": app["node"]},
        "coverage": dict(audit.counts), "absoluteTolerance": EPS,
        "maximumAbsoluteError": {k: float(f"{v:.4g}") for k, v in audit.errors.items()},
        "sign": report,
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
