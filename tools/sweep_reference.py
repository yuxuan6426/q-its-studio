"""Independent single-gate sweep audit. Run python tools/sweep_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
Uses synthetic scores only. Sweep solutions are ideal single-parameter
results. Sampling checks concern pointwise intervals, not a confidence band.
"""
from __future__ import annotations

import csv
import json
import os
import platform
import subprocess
import sys
from collections import Counter
from functools import cache
from itertools import product
from pathlib import Path
from statistics import NormalDist

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])
if __name__ == "__main__":
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator, Statevector

ROOT = Path(__file__).resolve().parents[1]
SEED = 481905
TOL = 4e-11
EPS = 1e-12
ROTARY = ["RX", "RY", "RZ", "CP"]
PAIRS = ["CX", "CZ", "SWAP", "CP"]
FIXED = ["X", "Y", "Z", "S", "SDG", "T", "TDG", "SX", "SXDG", "H"]
GRID = list(range(-720, 721)) + [-719.7, -132.375, -0.003, 47.25, 186.39, 719.75]
PAULI = np.array([np.eye(2), [[0, 1], [1, 0]], [[0, -1j], [1j, 0]], np.diag([1, -1])])

# Query public entry points without a UI, stored records or a service.
OBSERVATIONS = r"""
import assert from 'node:assert/strict'
import {ordered, validScore} from './src/composer/score.ts'
import {makeKnob} from './src/composer/knobs.ts'
import {
  principal, nearby, valueAt, solution, readAt, previewAt, witnesses,
  validDial, validSweep, single, trial, sweepReport, sweepCsv,
} from './src/composer/sweep.ts'
import {replay} from './tools/replay.mjs'

const clone = x => JSON.parse(JSON.stringify(x))
function observe(item, grid) {
  const {source, index, meters, id, plan, selected, sampleAt} = item
  const saved = clone(item), dial = {source, index}
  const g = ordered(source.notes)[index]
  const ranking = witnesses(dial)
  const scans = [...meters, ranking[0].meter].map((meter, k) => {
    const spec = {...dial, meter, goal: 'max'}
    assert.ok(validSweep(spec))
    const {low, high, f} = solution(spec)
    const goals = [...new Set(['max', 'min', low + (high - low) * 0.371,
                              0, 1, meter.kind === 'pauli' ? -1 : 0])]
    const answers = goals.map(goal => {
      const result = solution({...spec, goal})
      assert.deepEqual(result.f, f)
      return {goal, ...result}
    })
    const probes = [-720, -132.375, -0.003, 0, 47.25, 90, 180, 720, g.deg].map(deg => {
      const {p, values, value} = readAt(spec, deg)
      const expected = {...source, notes: source.notes.map(t => t === g ? {...t, deg} : t),
                        axes: [...meter.basis].reverse()}
      assert.deepEqual(previewAt(spec, deg), expected)
      return {deg, p, values, value}
    })
    const values = grid.map(deg => valueAt(f, deg))
    const report = sweepReport(spec, selected, k === sampleAt ? plan : null)
    assert.deepEqual(report.analysis, solution(spec))
    assert.deepEqual(report.selected.score, previewAt(spec, selected))
    assert.equal(report.selected.value, readAt(spec, selected).value)
    const sample = report.samples
    if (sample) {
      assert.deepEqual(sample, trial(spec, plan))
      const saved = clone(report)
      replay(saved)
      saved.samples.rows[0].counts[0]++
      assert.throws(() => replay(saved))
    } else if (k === (sampleAt + 1) % 4) replay(clone(report))
    return {meter, probes, values, answers, sample, csv: sample ? sweepCsv(spec, plan) : null}
  })
  assert.deepEqual(item, saved)
  return {id, scans, ranking}
}

function boundary({source, index, plan}) {
  const meter = single(source, 0)
  const p = {source, index, meter, goal: 'max'}
  let rejected = 0
  function deny(fn) { assert.throws(fn); rejected++ }
  for (const v of [NaN, Infinity, -Infinity]) {
    deny(() => principal(v))
    deny(() => nearby(30, v))
    deny(() => nearby(v, 30))
    deny(() => valueAt({constant: 0, cos: 0, sin: 1}, v))
    deny(() => readAt(p, v))
  }
  for (const d of [-720.001, 720.001]) deny(() => previewAt(p, d))
  for (const m of [{...meter, read: '*'}, {...meter, read: '2'},
                   {kind: 'pauli', read: 'I', basis: 'X'}, {kind: 'pauli', read: 'X', basis: 'Y'}])
    deny(() => solution({...p, meter: m}))
  for (const changes of [{index: -1}, {index: 100}, {goal: -0.1}, {goal: 1.01}, {goal: null}])
    deny(() => solution({...p, ...changes}))
  for (const changes of [{points: 73}, {shots: 63}, {seed: -1}, {seed: 2 ** 32}, {seed: 1.5}])
    deny(() => trial(p, {...plan, ...changes}))
  deny(() => sweepCsv(p, trial(p, plan)))
  return rejected
}

function preview({score, selected}) {
  const old = clone(score)
  const dial = makeKnob(score, selected === null ? undefined : score.notes[selected])
  assert.deepEqual(score, old)
  if (!dial) return null
  assert.ok(validScore(dial.source) && validDial(dial.source, dial.index))
  assert.deepEqual(dial.source.axes, score.axes)
  return {source: dial.source, index: dial.index}
}

function run({cases, knobs, grid}) {
  const rejected = boundary(cases[0])
  console.log(JSON.stringify({node: process.version, rejected, knobs: knobs.map(preview)}))
  for (const item of cases) console.log(JSON.stringify(observe(item, grid)))
}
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


def note(op, q, at, to=-1, deg=0):
    return dict(op=str(op), q=int(q), at=int(at), to=int(to), deg=float(deg))


def score(n, notes, axes):
    return dict(n=n, steps=1 + max((g["at"] for g in notes), default=0),
                notes=notes, axes=list(axes))


def ordered(s):
    return sorted(s["notes"], key=lambda g: (g["at"], g["q"], g["to"]))


def fixtures():
    rng = np.random.default_rng(SEED)
    cases = []

    def text(alphabet, n):
        return "".join(rng.choice(list(alphabet), n))

    def add(name, source, gate, read=None):
        n, k = source["n"], len(cases)
        original = "".join(reversed(source["axes"]))
        slot = ordered(source).index(gate)
        mask = list(text("01*", n))
        mask[int(rng.integers(n))] = str(k % 2)
        op = list(text("IXYZ", n)) if read is None else list(read)
        if all(ch == "I" for ch in op):
            op[0] = "Y"
        basis = "".join(old if ch == "I" else ch for ch, old in zip(op, original, strict=True))
        meters = [
            dict(kind="prob", basis=original, read="*" * (n - 1) + "1"),
            dict(kind="prob", basis=text("XYZ", n), read="".join(mask)),
            dict(kind="pauli", basis=basis, read="".join(op)),
        ]
        seed = [0, 4294967295, int(rng.integers(1 << 32))][k % 3]
        plan = dict(points=[12, 24, 36, 72][k % 4], shots=64 << ((k // 4) % 6), seed=seed)
        cases.append(dict(id=name, source=source, index=slot, meters=meters, plan=plan,
                          sampleAt=(k + k // 4) % 4, selected=GRID[(k * 117) % len(GRID)]))

    for n in range(1, 7):
        symbols = FIXED + ROTARY[:3] + (PAIRS if n > 1 else [])
        for op in ROTARY if n > 1 else ROTARY[:3]:
            for length in [16, 64]:
                gates = [note("RY", q, 0, deg=rng.uniform(15, 165)) for q in range(n)]
                for i in range(n, length):
                    chosen = i == length // 2
                    kind = op if chosen else str(rng.choice(symbols))
                    q = int(rng.integers(n))
                    to = (q + rng.integers(1, n)) % n if kind in PAIRS else -1
                    deg = rng.uniform(-720, 720) if kind in ROTARY else 0
                    if chosen and length == 16:
                        deg = [-720, 720, -360, 0, 180, -180][(n + ROTARY.index(op)) % 6]
                    g = note(kind, q, i, to, deg)
                    gates.append(g)
                    if chosen:
                        selected = g
                rng.shuffle(gates)
                add(f"{n}/{op}/{length}", score(n, gates, text("XYZ", n)), selected)

    def edge(name, axes, notes, index, read):
        add(name, score(len(axes), notes, axes), notes[index], read)

    edge("turn", "Z", [note("RY", 0, 0, deg=720)], 0, "X")
    edge("eigenstate", "Y", [note("RZ", 0, 0, deg=-720)], 0, "Y")
    edge("blind-Z", "Z", [note("H", 0, 0), note("RZ", 0, 1, deg=370)], 1, "Y")
    edge("echo", "Z", [note("H", 0, 0), note("RZ", 0, 1, deg=-180), note("H", 0, 2)], 1, "Z")
    edge("inactive-CP", "XY", [note("H", 0, 0), note("CP", 0, 1, 1, 23.5)], 1, "IX")
    edge("global-CP", "XZ", [note("X", 0, 0), note("X", 1, 0),
                              note("CP", 1, 1, 0, -417.125)], 2, "YX")
    edge("active-CP", "YX", [note("H", 0, 0), note("H", 1, 0),
                              note("CP", 1, 1, 0, 720)], 2, "YY")
    for size in [0.8e-12, 1.002e-12, 1e-8]:
        edge(f"tiny-{size}", "Z", [note("RY", 0, 0, deg=np.rad2deg(size)),
                                   note("RZ", 0, 1), note("RZ", 0, 2, deg=4)], 1, "X")
    cat = [note("H", 0, 0)] + [note("CX", i, i + 1, i + 1) for i in range(5)]
    edge("six-Y", "ZYXZYX", cat + [note("RZ", 2, 6, deg=718.25)], 6, "YYYYYY")
    return cases


def knobs():
    cases = []

    def add(s, selected, expect):
        cases.append(dict(score=s, selected=selected, expect=expect))

    for op in FIXED + ["CZ", "RX", "CP"]:
        n = 2 if op in PAIRS else 1
        g = note(op, 0, 0, 1 if n == 2 else -1, 63.125 if op in ROTARY else 0)
        add(score(n, [g], "YX"[:n]), 0, True)
    add(score(1, [], "X"), None, True)
    add(score(2, [note("CX", 1, 0, 0)], "YX"), None, True)
    add(score(2, [note("SWAP", 1, 0, 0)], "XY"), 0, False)
    add(score(3, [note("CX", 0, 1, 2), note("H", 1, 0), note("SDG", 2, 2)], "XYZ"), 1, True)
    add(score(1, [note("H", 0, 63)], "Z"), 0, False)
    add(score(1, [note("H", 0, i) for i in range(64)], "Z"), 3, False)
    add(score(1, [note("X", 0, i) for i in range(64)], "Y"), 6, True)
    return cases


def circuit(n, notes):
    qc = QuantumCircuit(n)
    for g in notes:
        angles = [np.deg2rad(g["deg"])] if g["op"] in ROTARY else []
        wires = [g["q"]] + ([g["to"]] if g["to"] >= 0 else [])
        getattr(qc, g["op"].lower())(*angles, *wires)
    return qc


def check_knobs(a, inputs, previews):
    for item, preview in zip(inputs, previews, strict=True):
        s = item["score"]
        a.require(bool(preview) == item["expect"], "knob capacity")
        if not preview:
            a.counts["unavailableKnobs"] += 1
            continue
        nxt = preview["source"]
        old = Operator(circuit(s["n"], ordered(s))).data
        new = Operator(circuit(nxt["n"], ordered(nxt))).data
        phase = np.vdot(old, new)
        a.require(abs(phase) > 0, "knob phase reference")
        a.check("knob full operator", new, old * phase / abs(phase))
        a.require(nxt["steps"] == max(s["steps"], 1 + max(g["at"] for g in nxt["notes"])),
                  "knob width")
        a.counts["equivalentKnobs"] += 1


def states(a, item, scans):
    """Propagate an explicit matrix for each angle through the complete suffix."""
    s, index = item["source"], item["index"]
    n, gates = s["n"], ordered(s)
    g = gates[index]
    included = set(GRID)
    for scan in scans:
        for result in scan["answers"]:
            included.update(t["deg"] for t in result["answers"] + result["checks"])
    degrees = GRID + sorted(included.difference(GRID))
    positions = {value: i for i, value in enumerate(degrees)}
    theta = np.deg2rad(degrees)[:, None]
    v = Statevector.from_instruction(circuit(n, gates[:index])).data
    suffix = Operator(circuit(n, gates[index + 1:])).data
    bits = np.arange(1 << n)
    if g["op"] == "CP":
        active = (bits >> g["q"]) & (bits >> g["to"]) & 1
        after = np.exp(1j * theta * active) * v
    else:
        sign = 1 - 2 * ((bits >> g["q"]) & 1)
        flip = v[bits ^ (1 << g["q"])]
        direction = {"RX": flip, "RY": -1j * sign * flip, "RZ": sign * v}[g["op"]]
        after = np.cos(theta / 2) * v - 1j * np.sin(theta / 2) * direction
    output = after @ suffix.T
    for angle in [-720, -132.375, 47.25, 720]:
        changed = gates.copy()
        changed[index] = {**g, "deg": angle}
        direct = Statevector.from_instruction(circuit(n, changed)).data
        a.check("full Qiskit amplitude", output[positions[angle]], direct)
        a.counts["directStateChecks"] += 1
    return output, positions


def check_witnesses(a, source, ranking, v):
    # Expand density matrices directly in tensor products of I, X, Y, Z.
    # Interleave the row and column bit for each wire before contraction.
    n = source["n"]
    names = ["".join(x) for x in product("IXYZ", repeat=n)]
    rho = v[:, :, None] * v[:, None, :].conj()
    order = [0] + [j for k in range(n) for j in (1 + k, 1 + n + k)]
    data = rho.reshape((len(v),) + (2,) * (2 * n)).transpose(order)
    bras = PAULI.transpose(0, 2, 1).reshape(4, 4)
    for k in range(n):
        data = np.einsum("oj,ajb->aob", bras, data.reshape(len(v) * 4 ** k, 4, -1))
    values = data.reshape(len(v), -1)
    a.check("real Pauli values", abs(values.imag).max(), 0)
    freq = np.fft.rfft(values.real, axis=0) / len(v)
    a.check("witness higher harmonics", abs(freq[2:]).max(), 0)
    radii = 2 * abs(freq[1])
    radii[radii < EPS] = 0
    all_radii = dict(zip(names, radii, strict=True))
    original = "".join(reversed(source["axes"]))
    keys, expected, actual = [], [], []
    for row in ranking:
        m = row["meter"]
        name = m["read"]
        basis = "".join(z if o == "I" else o for o, z in zip(name, original, strict=True))
        weight = n - name.count("I")
        edits = sum(x != y for x, y in zip(original, basis, strict=True))
        a.require(m["kind"] == "pauli" and m["basis"] == basis, "witness basis")
        a.require(row["weight"] == weight and row["edits"] == edits, "witness cost")
        actual.append(row["radius"])
        expected.append(all_radii.pop(name))
        # The ranking buckets radii to 12 decimal places before breaking
        # ties by support and the number of edits to the current readout.
        keys.append((-int(row["radius"] * 1e12 + 0.5), weight, edits))
    a.require(list(all_radii) == ["I" * n], "all nontrivial Pauli strings")
    a.require(keys == sorted(keys), "complete witness order")
    a.check("witness radii", actual, expected)
    a.require(max(abs(np.asarray(actual) - expected)) < 1e-13, "witness resolution")
    a.require(all(b - x <= 1.01e-12 for x, b in zip(expected, expected[1:])),
              "independent ranking")
    a.require(max(expected) - expected[0] <= 1.01e-12, "maximum witness")
    a.counts["witnesses"] += len(expected)
    a.counts["silentSpectra"] += int(max(expected) == 0)


@cache
def basis(axes):
    mats = {
        "Z": np.eye(2),
        "X": np.array([[1, 1], [1, -1]]) / np.sqrt(2),
        "Y": np.array([[1, -1j], [1, 1j]]) / np.sqrt(2),
    }
    u = np.array([[1]])
    for axis in axes:
        u = np.kron(u, mats[axis])
    return u


def weights(meter):
    pattern = meter["read"]
    out = []
    for row in product("01", repeat=len(pattern)):
        pairs = zip(row, pattern, strict=True)
        if meter["kind"] == "prob":
            out.append(int(all(ch == "*" or ch == bit for bit, ch in pairs)))
        else:
            out.append((-1) ** sum(bit == "1" and ch != "I" for bit, ch in pairs))
    return np.array(out)


def verify_solution(a, result, freq, values, pos, original, lower):
    radius = 2 * abs(freq[1])
    flat = radius < EPS
    amp = 0 if flat else radius
    lo, hi = np.clip(freq[0].real + np.array([-amp, amp]), lower, 1)
    goal = result["goal"]
    target = lo if goal == "min" else hi if goal == "max" else goal
    best = np.clip(target, lo, hi)
    a.require(result["flat"] == flat, "flat classification")
    a.require(result["attainable"] == (lo - EPS <= target <= hi + EPS), "reachability")
    a.check("bounds", [result["radius"], result["low"], result["high"]], [amp, lo, hi])
    a.check("target and closest result", [result["target"], result["best"]], [target, best])
    answers = result["answers"]
    interior = not flat and min(hi - best, best - lo) >= EPS
    a.require(len(answers) == 1 + int(interior), "distinct roots per period")
    order = []
    for row in result["checks"]:
        a.check("independent check angles", [row["direct"], row["prediction"]],
                [values[pos[row["deg"]]]] * 2)
    for row in answers:
        d = row["deg"]
        a.require(-720 <= d <= 720, "answer bounds")
        a.check("answer attained", [row["value"], values[pos[d]]], [best, best])
        alternatives = [d + 360 * k for k in range(-4, 5) if -720 <= d + 360 * k <= 720]
        closest = min(abs(k - original) for k in alternatives)
        a.require(abs(d - original) <= closest + 1.01e-9, "nearest representative")
        order.append(abs((d - original + 180) % 360 - 180))
    if flat:
        a.require(answers[0]["deg"] == original, "preserve flat angle")
    if interior:
        a.require(order[0] <= order[1] + 1.01e-9, "turn distance")
        # Two distinct roots reflect around the peak. This form stays
        # well-conditioned when the radius is very small.
        x, y = [np.exp(1j * np.deg2rad(r["deg"])) for r in answers]
        a.require(abs(x - y) > 1e-10, "duplicate root")
        a.check("root reflection", np.conj(freq[1]) ** 2 / abs(freq[1]), x * y * abs(freq[1]))
    a.counts["goals"] += 1
    a.counts["answers"] += len(answers)
    a.counts["twoRoots"] += int(interior)
    a.counts["unattainable"] += int(not result["attainable"])


def draws(seed, count):
    """Mulberry32 stream computed in parallel as wrapping unsigned integers."""
    index = np.arange(1, count + 1, dtype=np.uint32)
    x = np.uint32(seed) + np.uint32(0x6D2B79F5) * index
    y = (x ^ (x >> 15)) * (x | 1)
    y = y ^ (y + (y ^ (y >> 7)) * (y | 61))
    return (y ^ (y >> 14)).astype(float) / (1 << 32)


@cache
def wilson(hits, n):
    """Invert the score inequality, including either deterministic endpoint."""
    z = NormalDist().inv_cdf(0.975)

    def limit(outer):
        inner = hits / n
        for _ in range(60):
            x = (inner + outer) / 2
            if (hits - n * x) ** 2 <= z * z * n * x * (1 - x):
                inner = x
            else:
                outer = x
        return inner

    return np.array([limit(0), limit(1)])


def check_trial(a, item, scan, probabilities, pos):
    sample, meter, plan = scan["sample"], scan["meter"], item["plan"]
    points, shots = plan["points"], plan["shots"]
    a.require(sample["plan"] == plan and len(sample["rows"]) == points, "sample plan")
    weights_row = weights(meter)
    axes = meter["basis"]
    g = ordered(item["source"])[item["index"]]
    prefix = [str(g["at"] + 1), g["op"], str(g["q"]), str(g["to"]) if g["to"] >= 0 else "",
              axes, "m_" + meter["read"]]
    header, *rows = csv.reader(scan["csv"].splitlines())
    bins = [f"count_{i:0{len(axes)}b}" for i in range(len(weights_row))]
    a.require(header == ["beat", "gate", "wire", "other", "basis", "measure", "angle_deg",
                         "shots", "seed", "ideal", "observed", "lower95", "upper95", *bins], "CSV")
    angles = np.arange(points) * 360 / points
    estimated, exact = [], []
    for j, (theta, obs, line) in enumerate(zip(angles, sample["rows"], rows, strict=True)):
        seed = (plan["seed"] + j * 0x9E3779B9) % (1 << 32)
        a.require(obs["seed"] == seed and obs["deg"] == theta, "point angle and seed")
        p = probabilities[pos[theta]]
        indices = np.searchsorted(np.cumsum(p), draws(seed, shots), side="right")
        counts = np.bincount(indices, minlength=len(p))
        positive = int(counts[weights_row == 1].sum())
        a.require(counts.tolist() == obs["counts"] and positive == obs["positive"], "sample bins")
        measured = float(counts @ weights_row) / shots
        ideal = float(p @ weights_row)
        interval = wilson(positive, shots)
        if meter["kind"] == "pauli":
            interval = 2 * interval - 1
        a.check("point values", [obs["value"], obs["ideal"]], [measured, ideal])
        a.check("pointwise Wilson", obs["interval"], interval)
        a.require(line[:6] == prefix and list(map(int, line[13:])) == counts.tolist(), "CSV bins")
        a.check("CSV values", list(map(float, line[6:13])), [theta, shots, seed, ideal, measured, *interval])
        estimated.append(measured)
        exact.append(ideal)
    radians = np.deg2rad(angles)
    design = np.stack([np.ones(points), np.cos(radians), np.sin(radians)], axis=-1)
    fit = np.linalg.lstsq(design, estimated, rcond=None)[0]
    rmse = np.sqrt(np.mean((np.array(estimated) - exact) ** 2))
    a.check("sample least squares", [sample["fit"][k] for k in ("constant", "cos", "sin")], fit)
    a.check("sample RMSE", sample["rmse"], rmse)
    a.counts["samples"] += points * shots
    a.counts["samplePoints"] += points
    a.counts["trials"] += 1
    a.counts["probabilityTrials" if meter["kind"] == "prob" else "pauliTrials"] += 1


def inspect(a, item, row):
    a.here = item["id"]
    gate = ordered(item["source"])[item["index"]]
    scans, ranking = row["scans"], row["ranking"]
    a.require(row["id"] == item["id"] and len(scans) == 4, "fixture")
    out, pos = states(a, item, scans)
    check_witnesses(a, item["source"], ranking, out[[pos[i] for i in range(0, 360, 45)]])
    for k, scan in enumerate(scans):
        meter = scan["meter"]
        a.here = f"{item['id']} {meter['basis']} {meter['read']}"
        a.require(meter == (item["meters"][k] if k < 3 else ranking[0]["meter"]), "meter")
        probabilities = abs(out @ basis(meter["basis"]).T) ** 2
        labels = weights(meter)
        values = probabilities @ labels
        lower = -1 if meter["kind"] == "pauli" else 0
        for probe in scan["probes"]:
            i = pos[probe["deg"]]
            a.require(probe["values"] == labels.tolist(), "outcome signs")
            a.check("measured bins", probe["p"], probabilities[i])
            a.check("direct observable", probe["value"], values[i])
        a.check("entire angular grid", scan["values"], values[:len(GRID)])
        a.counts["gridPoints"] += len(GRID)
        a.counts["wildcardMasks"] += int("*" in meter["read"])
        a.counts["observables"] += 1
        cycle = values[pos[0]:pos[0] + 360]
        freq = np.fft.rfft(cycle) / len(cycle)
        a.check("higher harmonics", abs(freq[2:]).max(), 0)
        result = scan["answers"][0]
        f = result["f"]
        a.check("curve coefficients", [f["constant"], f["cos"], f["sin"]],
                [freq[0].real, 2 * freq[1].real, -2 * freq[1].imag])
        if k == 3:
            a.require(result["flat"] == (ranking[0]["radius"] == 0), "first witness sensitivity")
            a.check("top witness scan", result["radius"], ranking[0]["radius"])
        a.counts["flatCurves"] += int(result["flat"])
        a.counts["blindWithWitness"] += int(result["flat"] and ranking[0]["radius"] > 0)
        for answer in scan["answers"]:
            verify_solution(a, answer, freq, values, pos, gate["deg"], lower)
        a.require(bool(scan["sample"]) == (k == item["sampleAt"]), "trial selection")
        if scan["sample"]:
            check_trial(a, item, scan, probabilities, pos)
    a.counts["fullScores"] += int(len(item["source"]["notes"]) == 64)
    a.counts["cases"] += 1
    a.counts["alteredReportsRejected"] += 1


def main(root=ROOT):
    cases, promotions = fixtures(), knobs()
    data = json.dumps(dict(cases=cases, knobs=promotions, grid=GRID), allow_nan=False)
    response = subprocess.run(
        ["node", "--input-type=module"], cwd=root, check=True,
        input=OBSERVATIONS + "\nrun(" + data + ")\n",
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    lines = iter(response.stdout.splitlines())
    meta, a = json.loads(next(lines)), Audit()
    check_knobs(a, promotions, meta["knobs"])
    widths, gates = Counter(), Counter()
    for item, line in zip(cases, lines, strict=True):
        widths[item["source"]["n"]] += 1
        gates[ordered(item["source"])[item["index"]]["op"]] += 1
        inspect(a, item, json.loads(line))
    a.require(set(widths) == set(range(1, 7)) and set(gates) == set(ROTARY), "coverage")
    for key in ["blindWithWitness", "silentSpectra", "twoRoots", "unattainable", "fullScores"]:
        a.require(a.counts[key] > 0, key)
    a.require(a.worst["answer attained"] <= 1.05 * EPS, "solver boundary precision")
    a.counts["invalidInputsRejected"] = meta["rejected"]
    report = {
        "versions": {
            "python": platform.python_version(), "node": meta["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "seed": SEED, "tolerance": TOL, "byWidth": widths, "rotations": gates,
        "counts": a.counts, "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
