"""Offline RY audit. Run python tools/ry_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
Check the bundled archive against the fixed design. The native circuits
are simulated ideally. No network requests or verification of provenance.
"""
from __future__ import annotations

import csv
import json
import os
import platform
import re
import subprocess
import sys
from collections import Counter
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from statistics import NormalDist

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator

ROOT = Path(__file__).resolve().parents[1]
TOL = 4e-11
TARGET = 0.75
ORDER = [0, 210, 120, 330, 240, 90, 300, 150, 60, 270, 180, 30]
HELD = [120, 240]
TRAIN = sorted(set(ORDER) - set(HELD))
SERIES = ["simZ", "simX", "deviceZ", "deviceX", "check"]
Z95 = NormalDist().inv_cdf(0.975)

# Observe the application and test that changes to held-out or verification
# measurements cannot steer the fit. Only the numerical checks below supply
# the independent reference values.
OBSERVATIONS = r"""
import assert from 'node:assert/strict'
import archive from './src/content/ry-study.json' with {type: 'json'}
import {ry, calibrate, readRy, ryCsv, ryRecord, ryReport} from './src/lab/ryStudy.ts'
import {replay} from './tools/replay.mjs'

const snapshot = structuredClone(archive)
const report = ryReport()
assert.deepEqual(report.data, snapshot)
replay(report)
const {data, ...summary} = report
const groups = ['simZ', 'simX', 'deviceZ', 'deviceX', 'check'].map(name => {
  const {rows, rmse, at} = ry[name]
  const points = rows.map(t => {
    assert.equal(at(t.deg), t)
    const exported = ryRecord(t)
    assert.deepEqual(exported.logical, t.counts)
    assert.equal(exported.entry.seed, null)
    assert.equal(exported.entry.shots, t.shots)
    assert.deepEqual(exported.entry.noise, [0, 0])
    assert.deepEqual(exported.mapping, [t.wire])
    assert.equal(exported.qcis, t.qcis)
    replay(exported)
    const {sequence, deg, counts, value, ideal, interval, positive, validation} = t
    return {sequence, deg, counts, value, ideal, interval, positive, validation}
  })
  return {points, rmse}
})
const paired = ry.paired.map(p => [p.base.deg, p.adjusted.deg, p.base.value, p.adjusted.value])

const invalid = [
  b => b.pop(),
  b => b[0].rows.reverse(),
  b => b[1].received = b[4].submitted,
  b => b[2].basis = 'X',
  b => b[2].wire = 0,
  b => b[2].calibration = 'enabled',
  b => b[2].rows[0].counts = [0, 512],
  b => b[2].rows[2].counts = null,
  b => b[3].rows[1].counts[1]++,
  b => b[3].rows[3].counts = [0.5, 511.5],
  b => b[4].rows[1].qcis = b[4].rows[2].qcis,
  b => b[4].rows[0].counts = [-1, 1025],
  b => b[4].rows[3].deg = 120,
  b => b[4].submitted = b[3].received,
  b => b[4].rows.splice(2, 1),
  b => delete b[4].rows[1],
]
for (const edit of invalid) {
  const d = structuredClone(snapshot)
  edit(d.batches)
  assert.throws(() => readRy(d))
}
const changes = [
  r => r.rule.X.reverse(), r => r.training[0] = 120, r => r.fit.plan.reverse(),
  r => r.classifications[1].correct++, r => r.validation.base += 0.01,
  r => r.data.batches[1].rows[2].counts.reverse(),
]
for (const edit of changes) {
  const r = structuredClone(report)
  edit(r)
  assert.throws(() => replay(r))
}
for (const i of [2, 3, 4]) {
  const d = structuredClone(snapshot)
  for (const t of d.batches[i].rows) {
    if (i === 2 && [120, 240].includes(t.deg)) t.counts = [512, 0]
    if (i === 3) t.counts = [512, 0]
    if (i === 4 && ![120, 240].includes(t.deg)) t.counts = [1024, 0]
  }
  const changed = readRy(d)
  assert.deepEqual(changed.fit, ry.fit)
  assert.equal(changed.base, ry.base)
  if (i === 4) {
    assert.deepEqual(changed.rmse, ry.rmse)
    assert.equal(changed.adjusted, 0.75)
    assert.ok(changed.adjusted > changed.base)
  } else assert.equal(changed.adjusted, ry.adjusted)
}
const train = ry.training.map(({deg, value}) => ({deg, value}))
assert.deepEqual(calibrate(train.toReversed()), ry.fit)
const excluded = [train.slice(1), [...train, train[0]], train.with(0, train[1]),
  train.with(0, {deg: 120, value: 0.75}), train.with(0, {deg: 0, value: NaN})]
for (const input of excluded) assert.throws(() => calibrate(input))
const half = theta => x => 0.75 + 0.2 * (Math.cos(theta * Math.PI / 180) - Math.cos(x))
const edges = [
  [() => 0.75, []], [() => 0, []], [x => 0.5 - 0.25 * Math.cos(x), []],
  [x => 0.625 + 0.2 * Math.sin(x), []], [half(120), []],
  [half(150.0499999), [120, 210, 150, 240]],
  [half(150.05), [120, 210, 150.1, 240]],
  [half(150.0500001), [120, 209.9, 150.1, 240]],
]
for (const [f, expected] of edges) {
  const test = train.map(({deg}) => ({deg, value: f(deg * Math.PI / 180)}))
  assert.deepEqual(calibrate(test).plan, expected)
}
assert.deepEqual(snapshot, archive)
const controls = {rejectedArchives: invalid.length, rejectedReports: changes.length,
                  excludedTrainingSets: excluded.length, splitChecks: 3, edgeFits: edges.length}
console.log(JSON.stringify({node: process.version, groups, paired, summary, csv: ryCsv(), controls}))
"""


class Audit:
    def __init__(self):
        self.here = ""
        self.counts = Counter()
        self.worst = {}

    def require(self, ok, label):
        if not ok:
            raise AssertionError((self.here, label))

    def check(self, label, actual, expected):
        x, y = np.asarray(actual), np.asarray(expected)
        self.require(x.shape == y.shape, (label, x.shape, y.shape))
        error = float(np.max(np.abs(x - y)))
        self.require(error <= TOL, (label, error))
        self.worst[label] = max(error, self.worst.get(label, 0.0))


def utc(s):
    if not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", s):
        raise ValueError("Expected UTC in milliseconds")
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def wilson(hits, n):
    """Numerically invert the 95% score inequality for each binomial point."""
    def limit(outer):
        inner = hits / n
        for _ in range(60):
            x = (inner + outer) / 2
            if (hits - n * x) ** 2 <= Z95 ** 2 * n * x * (1 - x):
                inner = x
            else:
                outer = x
        return inner
    return np.array([limit(0), limit(1)])


def ry(deg):
    angle = np.deg2rad(deg) / 2
    c, s = np.cos(angle), np.sin(angle)
    return np.array([[c, -s], [s, c]])


def check_qcis(a, text, wire, axis, deg):
    """Read radians and physical labels straight from the frozen QCIS."""
    qc = QuantumCircuit(1)
    *lines, last = text.splitlines()
    a.require(last == f"M Q{wire}", "final measurement")
    for line in lines:
        op, q, *args = line.split()
        a.require(q == f"Q{wire}", "physical wire")
        if op == "RZ":
            a.require(len(args) == 1 and np.isfinite(float(args[0])), "native radians")
            qc.rz(float(args[0]), 0)
        else:
            a.require(op in {"X2P", "X2M", "Y2P", "Y2M"} and not args, "native quarter turn")
            turn = qc.rx if op[0] == "X" else qc.ry
            turn(np.pi / 2 if op[-1] == "P" else -np.pi / 2, 0)
    actual = Operator(qc).data
    expected = ry(deg) if axis == "Z" else ry(-90) @ ry(deg)
    # Match both columns to the same global phase. X readout corresponds
    # to projecting the original preparation onto the minus eigenvector.
    phase = np.vdot(expected, actual)
    a.require(abs(phase) > 0, "global phase")
    a.check("native operator", actual, expected * phase / abs(phase))
    bra = np.array([0, 1]) if axis == "Z" else np.array([1, -1]) / np.sqrt(2)
    ideal = float(abs(bra @ ry(deg)[:, 0]) ** 2)
    a.check("native probability", abs(actual[1, 0]) ** 2, ideal)
    a.counts["operatorColumns"] += 2
    return ideal


def check_batch(a, index, batch, group, csv_rows, plan):
    a.here = SERIES[index]
    axis = "ZXZXZ"[index]
    backend = "tianyan_sw" if index < 2 else "tianyan176"
    verify = index == 4
    wire = 0 if index < 2 else 20
    shots = 1024 if verify else 512
    a.require(batch["basis"] == axis and batch["backend"] == backend, "axis and backend")
    a.require(batch["wire"] == wire and batch["shots"] == shots, "wire and shots")
    a.require(batch["stage"] == ("verify" if verify else "scan"), "stage")
    a.require(batch["calibration"] == "disabled", "readout correction")
    source, points = batch["rows"], group["points"]
    a.require([t["deg"] for t in source] == plan, "submission order")
    a.require([t["deg"] for t in points] == sorted(plan), "chart order")
    values, errors = {}, []
    for row in points:
        deg = row["deg"]
        a.here = f"{SERIES[index]}/{deg}"
        seq = plan.index(deg)
        raw = source[seq]
        counts = raw["counts"]
        a.require(len(counts) == 2 and all(type(x) is int and x >= 0 for x in counts), "counts")
        a.require(sum(counts) == shots and row["counts"] == counts, "shot sum")
        a.require(row["sequence"] == seq + 1 and row["validation"] == verify, "row position")
        a.require(row["positive"] == counts[1], "positive bin")
        value = counts[1] / shots
        ideal = check_qcis(a, raw["qcis"], wire, axis, deg)
        interval = wilson(counts[1], shots)
        a.check("ideal and observed", [row["ideal"], row["value"]], [ideal, value])
        a.check("pointwise Wilson", row["interval"], interval)
        errors.append(value - ideal)
        values[deg] = value
        line = next(csv_rows)
        stage = "verify" if verify else "scan"
        if index == 2:
            stage = "held_out" if deg in HELD else "train"
        a.require(line[:5] == [stage, backend, str(wire), axis, str(seq + 1)], "CSV labels")
        a.require(line[13:] == [batch["submitted"], batch["received"], batch["stage"]], "CSV timing and scan provenance")
        a.check("CSV values", list(map(float, line[5:13])), [deg, *counts, shots, ideal, value, *interval])
        a.counts["pointIntervals"] += 1
        a.counts["circuits"] += 1
        a.counts["shots"] += shots
    rmse = float(np.linalg.norm(errors) / np.sqrt(len(errors)))
    a.check("batch RMSE", group["rmse"], rmse)
    return values, rmse


def classification(a, batch, obs):
    """Fixed ideal rule for two equally likely preparations, in order 120, 240."""
    axis = batch["basis"]
    rows = {t["deg"]: t["counts"] for t in batch["rows"]}
    n = batch["shots"]
    left, right = (rows[d] for d in HELD)
    hits = [left[0], right[1]] if axis == "X" else [sum(left), 0]
    ideal = 0.5 if axis == "Z" else (1 + np.sqrt(3) / 2) / 2
    a.require(obs["axis"] == axis and obs["backend"] == batch["backend"], "classification label")
    a.require([obs["hitA"], obs["hitB"]] == hits, "conditional hits")
    a.require(obs["correct"] == sum(hits) and obs["total"] == 2 * n, "balanced totals")
    a.check("classification rates", [obs["ideal"], obs["accuracy"]], [ideal, sum(hits) / (2 * n)])
    result = dict(hits=hits, perClass=n, accuracy=sum(hits) / (2 * n))
    a.counts["classifications"] += 1
    if axis == "X":
        # Transform the first angle's P(1) interval to an interval for P(0).
        limits = [1 - wilson(left[1], n)[::-1], wilson(right[1], n)]
        a.check("X class Wilson", limits, [wilson(k, n) for k in hits])
        result["classIntervals"] = np.round(limits, 10).tolist()
    return result


def design(deg):
    x = np.deg2rad(deg)
    return np.stack([np.ones_like(x), np.cos(x), np.sin(x)], axis=-1)


def fit_and_holdout(a, scan, summary):
    """Solve by SVD on ten rows. Find one crossing per half-circle by bisection."""
    a.here = "fit"
    a.require(summary["training"] == TRAIN, "training selection")
    x, y = design(TRAIN), np.array([scan[d] for d in TRAIN])
    coefficients, _, rank, _ = np.linalg.lstsq(x, y, rcond=None)
    a.require(rank == 3, "full-rank design")
    fit = summary["fit"]
    a.check("fit coefficients", [fit["f"][k] for k in ("constant", "cos", "sin")], coefficients)
    low, high = coefficients[0] + np.array([-1, 1]) * np.linalg.norm(coefficients[1:])
    a.check("fit extrema", [fit["low"], fit["high"]], [low, high])
    a.require(low < TARGET < high, "crossing")
    residual = float(np.sqrt(np.mean((x @ coefficients - y) ** 2)))
    a.check("train RMSE", fit["residual"], residual)

    def difference(deg):
        return float(design(deg) @ coefficients - TARGET)

    roots = []
    for left, right in [(0, 180), (180, 360)]:
        a.require(difference(left) * difference(right) < 0, "separate half-circle crossings")
        for _ in range(60):
            mid = (left + right) / 2
            if difference(left) * difference(mid) <= 0:
                right = mid
            else:
                left = mid
        roots.append((left + right) / 2)
    a.check("unrounded crossing", design(roots) @ coefficients, [TARGET, TARGET])
    angles = [float(Decimal(str(v)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)) % 360
              for v in roots]
    plan = [120, angles[1], angles[0], 240]
    a.require(len(set(plan)) == 4 and angles[0] < 180 < angles[1], "verification eligibility")
    a.require(fit["plan"] == plan, "rounded verification order")

    # Neither of these original 512-shot outcomes is used in the fresh MAE.
    observed = np.array([scan[d] for d in HELD])
    predicted = design(HELD) @ coefficients
    metrics = {
        "coefficients": coefficients.tolist(), "trainingRMSE": residual, "roots": roots,
        "verificationOrder": plan, "heldOutAngles": HELD, "heldOutValues": observed.tolist(),
        "heldOutPredictions": predicted.tolist(),
        "heldOutFitRMSE": float(np.sqrt(np.mean((observed - predicted) ** 2))),
        "heldOutIdealRMSE": float(np.sqrt(np.mean((observed - TARGET) ** 2))),
    }
    return metrics, plan


def fresh_check(a, plan, values, paired, result):
    a.here = "fresh validation"
    proposed = [plan[2], plan[1]]
    expected = [[b, d, values[b], values[d]] for b, d in zip(HELD, proposed, strict=True)]
    a.check("matched verification pairs", paired, expected)
    errors = np.abs(np.array(expected)[:, 2:] - TARGET)
    base, adjusted = errors.mean(axis=0)
    a.require(result["metric"] == "mean absolute error", "declared metric")
    a.check("fresh MAE", [result["base"], result["adjusted"]], [base, adjusted])
    return {
        "angles": [HELD, proposed],
        "absoluteErrors": errors.T.tolist(), "baseMAE": float(base), "adjustedMAE": float(adjusted),
        "differenceAdjustedMinusBase": float(adjusted - base),
    }


def main(root=ROOT):
    archive = json.loads((root / "src/content/ry-study.json").read_text(encoding="utf-8"))
    proc = subprocess.run(
        ["node", "--input-type=module"], cwd=root, check=True, input=OBSERVATIONS,
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    data, a = json.loads(proc.stdout), Audit()
    summary = data["summary"]
    a.require(summary["format"] == "qits.ry.1" and summary["input"] == "zero", "report")
    a.require(summary["target"] == TARGET and summary["prior"] == [0.5, 0.5], "design")
    a.require(len(summary["classifications"]) == 4, "four scan comparisons")
    a.require(summary["rule"] == {"Z": ["A", "A"], "X": ["A", "B"]}, "fixed decisions")

    batches, groups = archive["batches"], data["groups"]
    a.require(len(batches) == len(groups) == len(SERIES), "batch count")
    start = [utc(b["submitted"]) for b in batches]
    end = [utc(b["received"]) for b in batches]
    a.require(all(t <= r for t, r in zip(start, end, strict=True)), "receipt order")
    a.require(all(x < y for x, y in zip(start, start[1:])), "submission order")
    # The two backends are independent. Their scans may overlap.
    a.require(end[0] < start[1] and end[2] < start[3], "within-backend order")
    a.require(max(end[:4]) < start[4] <= end[4] <= utc(archive["settled"]), "fresh batch")

    rows = csv.reader(data["csv"].splitlines())
    header = ("stage backend physical_wire axis sequence degrees count_0 count_1 shots "
              "ideal_1 observed_1 lower95 upper95 submitted_utc received_utc batch_stage").split()
    a.require(next(rows) == header, "CSV header")
    series, rmse, scores = {}, {}, {}
    for i, key in enumerate(SERIES[:4]):
        series[key], rmse[key] = check_batch(a, i, batches[i], groups[i], rows, ORDER)
        scores[key] = classification(a, batches[i], summary["classifications"][i])
    a.check("reported scan RMSE", summary["rmse"], list(rmse.values()))
    metrics, plan = fit_and_holdout(a, series["deviceZ"], summary)
    fresh, _ = check_batch(a, 4, batches[4], groups[4], rows, plan)
    a.require(next(rows, None) is None, "extra CSV row")
    verification = fresh_check(a, plan, fresh, data["paired"], summary["validation"])
    a.require(a.counts["shots"] == summary["total"] == 28672 and a.counts["circuits"] == 52,
              "fixed run budget")
    a.counts.update(trainingAngles=len(TRAIN), heldOutAngles=len(HELD), freshAngles=len(plan))
    result = {
        "versions": {
            "python": platform.python_version(), "node": data["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "tolerance": TOL, "counts": a.counts, "controls": data["controls"],
        "scanRMSE": rmse, "classification": scores, "fit": metrics, "fresh": verification,
        "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
