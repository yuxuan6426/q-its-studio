"""Offline phase decision audit. Run python tools/decision_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
Read only the bundled archive. Model the QCIS as ideal operations and
rescore the recorded counts separately. No job lookup or submission.
"""
from __future__ import annotations

import json
import os
import platform
import re
import subprocess
import sys
from collections import Counter
from datetime import datetime
from functools import cache
from itertools import product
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
PATHS = [(0, 1, 2), (13, 20, 26), (13, 20, 26), (8, 14, 21), (56, 62, 57)]
PAIRS = [("ZZZ", "A"), ("YXX", "B"), ("YXX", "A"), ("ZZZ", "B")]
CONTROLS = ["direct001", "linked001", "linked110", "direct110"]
AXES = ["ZZZ", "YXX"]
Z95 = NormalDist().inv_cdf(0.975)

# This small adapter extracts the same values displayed and exported by the
# application. Only the independent Python calculation defines expectations.
OBSERVATIONS = r"""
import assert from 'node:assert/strict'
import archive from './src/content/phase-study.json' with {type:'json'}
import {phasePlan, phasePrograms, probePrograms} from './src/composer/phaseStudy.ts'
import {fromRaw} from './src/composer/compiler.ts'
import {state} from './src/composer/wave.ts'
import {asLogical} from './src/composer/records.ts'
import {
  phaseStudy, phaseTotal, readStudy, controlsFor, matched, decision, theory,
  referenceRule, evenRule, decisionReport,
} from './src/lab/phaseEvidence.ts'

const original = structuredClone(archive)
const groups = phaseStudy.map(({index, backend, records, path}) => {
  const plans = index < 2 ? phasePrograms(backend) : probePrograms(index - 2)
  const rows = records.map(({score, record}, k) => {
    const program = plans[k].program
    const token = Array.from({length: 8}, (_, i) => i)
    return {
      axis: [...score.axes].reverse().join(''),
      prepared: [...state(score, false)], output: [...state(score)],
      layout: program.layout, permutation: fromRaw(token, program, path),
      logical: record ? asLogical(record) : null,
    }
  })
  const controls = controlsFor(index).map(({word, linked, correct, rate}) => ({
    word, linked, correct, rate,
  }))
  return {rows, controls}
})

function inspect(axis) {
  const ref = referenceRule(axis)
  const {exp} = theory(axis, ref)
  const baseline = phaseStudy.map(({index}) => decision(index, axis))
  const observations = Array.from({length: 256}, (_, i) => {
    const rule = i.toString(2).padStart(8, '0').replaceAll('0', 'A').replaceAll('1', 'B')
    const {a, b, expected, original, exp} = theory(axis, rule)
    const out = decisionReport(axis, rule)
    assert.equal(out.format, 'qits.decision.1')
    assert.equal(out.axis, axis)
    assert.equal(out.rule, rule)
    assert.equal(out.reference, ref)
    assert.equal(out.original, original)
    assert.equal(out.expected, expected)
    assert.equal(out.referenceRate, exp.accuracy)
    assert.equal(exp.rules.map(r => r.guess).join(''), rule)
    assert.deepEqual(out.raw, archive.batches)
    const scores = out.estimates.map(({index, score, reference, controls}, k) => {
      assert.equal(index, k)
      assert.deepEqual(reference, baseline[k])
      assert.deepEqual(controls, groups[k].controls.map(({word, linked, correct}) =>
        ({word, linked, correct})))
      assert.deepEqual(score, decision(index, axis, rule))
      assert.equal(score === null, matched(index, axis) === null)
      return score
    })
    return {rule, a, b, expected, original, scores}
  })
  return {ref, table: exp.rules, accuracy: exp.accuracy, tv: exp.tv, observations}
}

const axes = {ZZZ: inspect('ZZZ'), YXX: inspect('YXX')}
const rejected = [
  b => b[4].path = ['56,62,57'],
  b => b[4].path = ['56', 62, '57'],
  b => b[4].checked = '2099',
  b => b[3].checked = b[4].checked,
  b => b[4].rows[0].qcis = b[4].rows[0].qcis.replace('M Q57\nM Q62', 'M Q62\nM Q57'),
  b => b[3].rows[0].raw = Array(8).fill(0),
  b => b[4].rows[0].raw = [512, 0, 0, 0, 0, 0, 0, 0],
  b => b[2].rows[0].raw = null,
  b => b[1].rows[0].raw[0]++,
  b => b[0].rows[1].branch = 'A',
  b => b[2].rows.reverse(),
  b => b[4].status = 'completed',
  b => delete b[4],
  b => delete b[4].rows[0],
  b => delete b[0].rows[0].raw[0],
]
for (const edit of rejected) {
  const changed = structuredClone(original)
  edit(changed.batches)
  assert.throws(() => readStudy(changed))
}
assert.deepEqual(archive, original)
const {overlap, bound, options} = phasePlan
console.log(JSON.stringify({
  node: process.version, phaseTotal, groups, axes, evenRule, overlap, bound, options,
  rejected: rejected.length,
}))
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
        self.require(error <= TOL, (label, error, TOL))
        self.worst[label] = max(error, self.worst.get(label, 0.0))

    def aligned(self, label, actual, expected):
        phase = np.vdot(expected, actual)
        self.require(abs(phase) > 0, label)
        self.check(label, actual, expected * phase / abs(phase))


def utc(text):
    if not isinstance(text, str) or not re.fullmatch(
        r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z", text
    ):
        raise ValueError("Expected a UTC timestamp")
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def ideal(branch):
    v = np.zeros(8, complex)
    if branch in ("A", "B"):
        v[1] = np.sqrt(0.7)
        v[6] = np.sqrt(0.3) * (1j if branch == "A" else -1j)
    else:
        v[int(branch[-3:], 2)] = 1
    return v


def readout(axis):
    # Exact basis rotations in QCIS, including row phases.
    x = np.array([[1, 1], [-1, 1]]) / np.sqrt(2)
    y = np.array([[1, -1j], [-1j, 1]]) / np.sqrt(2)
    return np.eye(8) if axis == "ZZZ" else np.kron(y, np.kron(x, x))


def preparation(branch):
    """Closed-form reference on all eight inputs, with q0 on the right."""
    def flip(mask):
        return np.eye(8)[:, np.arange(8) ^ mask]

    # CX(0,1) then CX(1,2) sends (c,b,a) to (c xor b xor a,b xor a,a).
    chain = np.eye(8)[:, [0, 7, 6, 1, 4, 3, 2, 5]]
    if branch == "direct001":
        return flip(1)
    if branch == "direct110":
        return flip(6)
    if branch == "linked001":
        return flip(1) @ chain
    if branch == "linked110":
        return flip(1) @ chain @ flip(1)
    c, s = np.sqrt(0.7), np.sqrt(0.3)
    rotation = np.array([[c, -s], [s, c]])
    phase = np.diag([1, 1j if branch == "A" else -1j])
    return flip(1) @ chain @ np.kron(np.eye(4), phase @ rotation)


def physical_order(path):
    """Logical outcome -> raw bin. The lowest measured physical label is bit 0."""
    order = sorted(path, reverse=True)
    indices = []
    for j in range(8):
        bits = dict(zip(path, f"{j:03b}"[::-1], strict=True))
        indices.append(int("".join(bits[q] for q in order), 2))
    return indices


def qcis_operator(a, text, path, branch):
    """Parse the archived native instructions without the application compiler."""
    order = sorted(path)
    circuit = QuantumCircuit(3)
    measurements, pairs = [], []

    def wire(token):
        a.require(bool(re.fullmatch(r"Q(?:0|[1-9]\d*)", token)), "physical label")
        return order.index(int(token[1:]))

    for line in text.splitlines():
        op, qname, *args = line.split()
        q = wire(qname)
        if op == "M":
            a.require(not args, "measurement arguments")
            measurements.append(order[q])
            continue
        a.require(not measurements, "gate after measurement")
        if op == "CZ":
            a.require(len(args) == 1, "CZ arguments")
            t = wire(args[0])
            pairs.append({order[q], order[t]})
            circuit.cz(q, t)
        elif op == "RZ":
            a.require(len(args) == 1 and np.isfinite(float(args[0])), "RZ radians")
            circuit.rz(float(args[0]), q)
        else:
            a.require(op in {"X2P", "X2M", "Y2P", "Y2M"} and not args, "native gate")
            rotate = circuit.rx if op[0] == "X" else circuit.ry
            rotate(np.pi / 2 if op[-1] == "P" else -np.pi / 2, q)
    a.require(measurements == order, "ascending final measurements")
    expected = [] if branch.startswith("direct") else [set(path[:2]), set(path[1:])]
    a.require(pairs == expected, "native entangling chain")
    raw = Operator(circuit).data
    indices = physical_order(path)
    return raw[np.ix_(indices, indices)]


def wave(data):
    return np.asarray(data).reshape(-1, 2) @ [1, 1j]


def check_circuit(a, row, obs, path):
    branch, axis = row["branch"], row["axis"]
    a.require(obs["axis"] == axis and obs["layout"] == [0, 1, 2], "readout mapping")
    # The populated basis words and the parity rule are permutation-invariant
    # under q1/q2 exchange. Eight distinct bin labels expose that exchange.
    a.require(obs["permutation"] == physical_order(path), "asymmetric bin labels")
    matrix = qcis_operator(a, row["qcis"], path, branch)
    expected = readout(axis) @ preparation(branch)
    a.aligned("QCIS operator", matrix, expected)
    before = readout(axis).conj().T @ matrix[:, 0]
    a.aligned("QCIS preparation", before, ideal(branch))
    a.aligned("editor preparation", wave(obs["prepared"]), ideal(branch))
    a.aligned("editor output", wave(obs["output"]), matrix[:, 0])
    a.check("output probabilities", abs(matrix[:, 0]) ** 2, abs(readout(axis) @ ideal(branch)) ** 2)
    if branch in ("A", "B"):
        relative = np.angle(before[6] / before[1], deg=True)
        a.check("relative phase degrees", relative, 90 if branch == "A" else -90)
        a.counts["relativePhases"] += 1
    a.counts["circuits"] += 1
    a.counts["operatorColumns"] += 8
    if list(path) != sorted(path):
        a.counts["nonmonotoneCircuits"] += 1
    return matrix


def check_group(a, index, batch, observed, previous):
    a.here = f"batch {index}"
    path, shots, rows = batch["path"], batch["shots"], batch["rows"]
    a.require(path == list(PATHS[index]) and all(type(v) is int for v in path), "path")
    a.require(shots == (1024 if index < 2 else 512), "shots")
    a.require(batch["calibration"] == "disabled", "readout correction")
    complete = index < 3
    a.require(batch["status"] == ("completed" if complete else "failed"), "status")
    submitted, checked = utc(batch["submitted"]), utc(batch["checked"])
    a.require(previous is None or previous < submitted, "follow-up order")
    a.require(submitted <= checked, "status time")
    if complete:
        last = utc(batch["received"])
        a.require(submitted <= last <= checked, "receipt order")
    else:
        last = checked
        a.require(batch["received"] is None, "failed batch receipt")

    sequence = PAIRS if index < 2 else [("ZZZ", name) for name in CONTROLS] + PAIRS
    records, matrices = {}, {}
    for row, obs, key in zip(rows, observed["rows"], sequence, strict=True):
        a.here = f"batch {index} {key[0]} {key[1]}"
        a.require((row["axis"], row["branch"]) == key, "acquisition order")
        matrices[key] = check_circuit(a, row, obs, path)
        raw = row["raw"]
        if not complete:
            a.require(raw is None and obs["logical"] is None, "unobserved counts")
            a.counts["missingRows"] += 1
            records[key] = None
            continue
        a.require(isinstance(raw, list) and len(raw) == 8, "bin count")
        a.require(all(type(x) is int and x >= 0 for x in raw) and sum(raw) == shots, "shot sum")
        logical = [raw[i] for i in physical_order(path)]
        a.require(obs["logical"] == logical, "logical bins")
        records[key] = logical
        a.counts["observedRows"] += 1
        a.counts["decisionShots" if key[1] in ("A", "B") else "controlShots"] += shots

    controls = CONTROLS if index >= 2 else []
    hits = {}
    for branch, obs in zip(controls, observed["controls"], strict=True):
        word = branch[-3:]
        a.require(obs["word"] == word and obs["linked"] == branch.startswith("linked"), "control")
        logical = records["ZZZ", branch]
        correct = logical[int(word, 2)] if complete else None
        a.require(obs["correct"] == correct, "control hits")
        a.require(obs["rate"] == (correct / shots if complete else None), "control rate")
        if complete:
            hits[branch] = correct
    if controls:
        for word in ("001", "110"):
            direct = matrices["ZZZ", "direct" + word]
            linked = matrices["ZZZ", "linked" + word]
            a.aligned("same zero-input control", direct[:, 0], linked[:, 0])
            # The controls agree on input 000, but these are different operations.
            a.check("control process overlap", abs(np.vdot(direct, linked) / 8) ** 2, 1 / 16)
            a.counts["controlPairs"] += 1
    return records, hits, last


def probabilities(axis):
    """Project onto ideal Pauli eigenvectors, independent of the native rotations."""
    bras = {
        "Z": np.eye(2),
        "X": np.array([[1, 1], [1, -1]]) / np.sqrt(2),
        "Y": np.array([[1, -1j], [1, 1j]]) / np.sqrt(2),
    }
    matrix = np.array([[1]])
    for key in axis:
        matrix = np.kron(matrix, bras[key])
    return np.array([abs(matrix @ ideal(branch)) ** 2 for branch in ("A", "B")])


def check_bases(a, data):
    a.here = "Pauli bases"
    first, second = ideal("A"), ideal("B")
    fidelity = abs(np.vdot(first, second)) ** 2
    delta = np.outer(first, first.conj()) - np.outer(second, second.conj())
    bound = 0.5 + np.linalg.norm(delta, ord="nuc") / 4
    a.check("state fidelity", data["overlap"], fidelity)
    a.check("pure-state bound", data["bound"], bound)
    a.check("analytic success", bound, (1 + np.sqrt(0.84)) / 2)
    values = {}
    for axes in product("XYZ", repeat=3):
        axis = "".join(axes)
        p, q = probabilities(axis)
        values[axis] = float(np.abs(p - q).sum() / 2)
    options = data["options"]
    a.require(len(options) == 27 and set(values) == {x["basis"] for x in options}, "basis set")
    max_tv = max(values.values())
    a.check("best Pauli success", (1 + max_tv) / 2, bound)
    a.check("top basis", options[0]["tv"], max_tv)
    for row in options:
        axis = row["basis"]
        a.check("basis TV", row["tv"], values[axis])
        a.require(row["edits"] == 3 - axis.count("Z"), "readout edits")
    a.counts["bases"] = len(values)
    return {
        "stateFidelity": round(float(fidelity), 14),
        "optimalAccuracy": round(float(bound), 14),
        "optimalBases": sorted(k for k, v in values.items() if max_tv - v < TOL),
    }


@cache
def wilson(hits, n):
    """Invert the binomial score inequality numerically, including boundary counts."""
    p = hits / n

    def endpoint(outer):
        inner = p
        for _ in range(64):
            x = (inner + outer) / 2
            if (hits - n * x) ** 2 <= Z95 ** 2 * n * x * (1 - x):
                inner = x
            else:
                outer = x
        return inner

    return endpoint(0.0), endpoint(1.0)


def check_observation(a, pair, axis, rule, score):
    left, right = pair[axis, "A"], pair[axis, "B"]
    if left is None or right is None:
        a.require(left is right is None and score is None, "missing scores stay null")
        a.counts["missingScores"] += 1
        return None
    a.require(score["a"] == left and score["b"] == right, "displayed logical counts")
    n = sum(left)
    a.require(n == sum(right), "balanced priors")
    # Rows are the true class and columns the prediction, including ties.
    confusion = [[0, 0], [0, 0]]
    for i, guess in enumerate(rule):
        col = int(guess == "B")
        confusion[0][col] += left[i]
        confusion[1][col] += right[i]
    x, y = confusion[0][0], confusion[1][1]
    obs = score["obs"]
    for key, value in {
        "hitA": x, "hitB": y, "correct": x + y, "shots": n,
        "total": 2 * n, "ties": 2 * n if axis == "ZZZ" else 0,
    }.items():
        a.require(obs[key] == value, key)
    a.check("observed accuracy", obs["accuracy"], (x + y) / (2 * n))
    if len(set(rule)) == 1:
        a.require(x + y == n, "constant guess under balanced sampling")
    a.check("Wilson limits", score["intervalA"], wilson(x, n))
    a.check("Wilson limits", score["intervalB"], wilson(y, n))
    a.counts["scoredRules"] += 1
    a.counts["classIntervals"] += 2
    return [x + y, 2 * n]


def check_rules(a, axis, data, groups):
    a.here = axis
    p, q = probabilities(axis)
    even = np.array([i.bit_count() % 2 == 0 for i in range(8)])
    if axis == "YXX":
        signs = np.where(even, 1, -1)
        a.check("parity A", p, (1 + signs * np.sqrt(0.84)) / 8)
        a.check("parity B", q, (1 - signs * np.sqrt(0.84)) / 8)
    else:
        a.check("Z distribution", p, [0, 0.7, 0, 0, 0, 0, 0.3, 0])
        a.check("Z ties", q, p)
    ref = "AAAAAAAA" if axis == "ZZZ" else "".join("A" if flag else "B" for flag in even)
    a.require(data["ref"] == ref and len(data["table"]) == 8, "reference rule")
    a.check("ideal accuracy", data["accuracy"], np.maximum(p, q).sum() / 2)
    a.check("ideal TV", data["tv"], np.abs(p - q).sum() / 2)
    for i, cell in enumerate(data["table"]):
        a.require(cell["word"] == f"{i:03b}" and cell["index"] == i, "bit order")
        a.require(cell["guess"] == ref[i] and cell["even"] == (axis == "ZZZ"), "ideal ties")
        a.check("ideal bins", [cell["pa"], cell["pb"], cell["delta"]], [p[i], q[i], p[i] - q[i]])

    preset = None
    for letters, item in zip(product("AB", repeat=8), data["observations"], strict=True):
        rule = "".join(letters)
        a.here = f"{axis} {rule}"
        a.require(item["rule"] == rule and item["original"] == (rule == ref), "rule label")
        choose_a = np.asarray(letters) == "A"
        pa, pb = p[choose_a].sum(), q[~choose_a].sum()
        a.check("rule expectation", [item["a"], item["b"], item["expected"]],
                [pa, pb, (pa + pb) / 2])
        results = []
        for i, (pair, score) in enumerate(zip(groups, item["scores"], strict=True)):
            a.here = f"{axis} {rule} batch {i}"
            results.append(check_observation(a, pair, axis, rule, score))
        a.counts["theoryRules"] += 1
        if rule == ref:
            preset = results
    a.require(preset is not None, "preset coverage")
    return preset


def main(root=ROOT):
    archive = json.loads((root / "src/content/phase-study.json").read_text(encoding="utf-8"))
    result = subprocess.run(
        ["node", "--input-type=module"], cwd=root, check=True, input=OBSERVATIONS,
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    observed = json.loads(result.stdout)
    a = Audit()
    groups, controls, previous = [], {}, None
    batches = archive["batches"]
    a.require(len(batches) == len(PATHS), "batch count")
    for i, (batch, obs) in enumerate(zip(batches, observed["groups"], strict=True)):
        group, hits, previous = check_group(a, i, batch, obs, previous)
        groups.append(group)
        controls.update(hits)
    a.counts["batches"] = len(groups)
    a.counts["rejectedArchiveEdits"] = observed["rejected"]
    a.require(a.counts["decisionShots"] + a.counts["controlShots"] == observed["phaseTotal"],
              "observed shots exclude failed batches")
    a.require(observed["evenRule"] == "ABBABAAB", "parity shortcut")
    ideal_values = check_bases(a, observed)
    preset = {axis: check_rules(a, axis, observed["axes"][axis], groups) for axis in AXES}
    report = {
        "versions": {
            "python": platform.python_version(), "node": observed["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "tolerance": TOL, "counts": a.counts, "ideal": ideal_values,
        "presetHitsAndTotals": preset, "controlHitsOf512": controls,
        "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
