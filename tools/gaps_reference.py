"""Offline audit of the missing-gate puzzles. Run python tools/gaps_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
Enumerates both completed answers and intermediate positions. A blank slot
is the identity during play and never counts as a completed answer.
"""
from __future__ import annotations

import json
import os
import platform
import subprocess
import sys
from collections import Counter
from itertools import product
from pathlib import Path

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

ROOT = Path(__file__).resolve().parents[1]
TOL = 4e-11

OBSERVATIONS = r"""
import assert from 'node:assert/strict'
import {beat, score, validScore} from './src/composer/score.ts'
import {state} from './src/composer/wave.ts'
import {objectiveBins} from './src/composer/distribution.ts'
import {rounds, exampleDeck} from './src/composer/gapExamples.ts'
import {
  openDeck, createDeck, randomDeck, grade, compareGaps, possibilities, solutionReport,
} from './src/composer/gaps.ts'
import {replay} from './tools/replay.mjs'

const json = x => JSON.parse(JSON.stringify(x))
const one = (values, weights, phases=[0, 0], axes=['Z'], prefix=[]) => openDeck({
  format: 'qits.gaps.1', base: score(1, prefix, axes), target: {n: 1, weights, phases},
  slots: [values.map(v => Array.isArray(v) ? beat(v[0], 0, 1, -1, v[1]) : beat(v, 0, 1))],
})
const long = score(5, Array.from({length: 64}, (_, i) => {
  const q = i % 5
  if (i < 5) return beat('H', q, i)
  if (i === 63) return beat('CP', 0, i, 4, -720)
  const op = ['RZ', 'CX', 'RY', 'SWAP', 'RX', 'CP', 'SXDG'][i % 7]
  return beat(op, q, i, (q + 2) % 5, i === 61 ? 720 : i * 8.125 - 202)
}), ['X', 'Y', 'Z', 'Y', 'X'])
const complex = score(3, [
  beat('RY', 0, 0, -1, 75), beat('RX', 1, 0, -1, -31), beat('H', 2, 0),
  beat('CP', 2, 1, 0, 95.375), beat('CX', 0, 2, 2), beat('RZ', 1, 3, -1, -122.3),
], ['Y', 'X', 'X'])
const decks = [
  ...rounds.map((_, i) => exampleDeck(i)),
  one([['RZ', 0], 'S', 'T', 'SDG'], [1, 1], [0, -0.003], ['Z'], [beat('H', 0, 0)]),
  one([0.006, 0, 0.004, 0.003].map(d => ['RY', d]), [1, 0]),
  one(['H', ['RY', 90.000001], ['RY', 90.00001], ['RY', -90]], [1, 1], [32, 32], ['Y']),
  one(['X', 'Y', 'Z', 'H'], [0, 1], [0, -75], ['X']),
  one(['H', 'S', 'X', 'T'], [1, 0], [0, 0], ['Y']),
  createDeck(complex, [5, 3, 4], 0),
  createDeck(long, [61, 63], 4294967295),
]
assert.equal(rounds.length, 6)
assert.deepEqual(randomDeck(complex, 4, 71), randomDeck(complex, 4, 71))
const card = decks[0].card
const edits = [
  c => c.format = 'other', c => c.base.n++, c => c.target.weights.fill(0),
  c => c.target.phases[0] = 361, c => c.slots = [], c => c.slots = Array(5).fill(c.slots[0]),
  c => c.slots[0].pop(), c => c.slots[0][1] = c.slots[0][0], c => c.slots[0][0].at++,
  c => c.slots[1] = c.slots[0], c => delete c.slots[0][1], c => c.base.axes[0] = 'W',
  c => c.slots[1][0].to = -1, c => c.extra = 'unexpected',
]
for (const edit of edits) {
  const c = structuredClone(card)
  edit(c)
  assert.throws(() => openDeck(c))
}
const invalid = [
  () => one(['Z', 'S', 'T', 'SDG'], [1, 0]),
  () => one(['Z', 'S', 'T', 'SDG'], [0, 1]),
  () => createDeck(complex, [2, 2], 1), () => createDeck(complex, [0], -1),
  () => createDeck(complex, [0], 4294967296), () => createDeck(complex, [], 1),
  () => createDeck(complex, [6], 1), () => randomDeck(complex, 0, 1),
  () => randomDeck(score(2, [beat('CX', 0, 0, 1)]), 1, 1),
  () => grade(decks[0], [1]), () => grade(decks[0], [4, 2]),
  () => grade(decks[0], [-2, 0]), () => grade(decks[0], [0.5, -1]),
  () => grade(decks[0], new Array(2)), () => possibilities(decks[0], [0, 0], 2),
]
for (const fn of invalid) assert.throws(fn)


function observe(deck) {
  const {card, table, solutions} = deck
  const saved = json(card)
  assert.deepEqual(json(openDeck(saved)), json(deck))
  replay(saved)
  const vectors = [], ids = new Map(), rows = []
  for (let k = 0; k < 5 ** card.slots.length; k++) {
    const picks = card.slots.map((_, i) => Math.floor(k / 5 ** i) % 5 - 1)
    const {current, ...g} = grade(deck, picks)
    const chosen = picks.flatMap((x, i) => x === -1 ? [] : [card.slots[i][x]])
    const notes = [...card.base.notes, ...chosen].sort((a, b) => a.at - b.at || a.q - b.q)
    assert.ok(validScore(current))
    assert.deepEqual(current, {...card.base, notes})
    const v = [...state(current, false)], key = JSON.stringify(v)
    // Identical vectors within a card also have identical target and axes.
    if (!ids.has(key)) {
      ids.set(key, vectors.length)
      vectors.push({v, reads: compareGaps(deck, picks), objective: objectiveBins(card.target, current)})
    }
    rows.push({picks, ...g, vector: ids.get(key)})
    if (!g.pass) assert.throws(() => solutionReport(deck, picks))
    else {
      const report = json(solutionReport(deck, picks))
      assert.deepEqual(report, json({
        format: 'qits.filled.1', card, picks, score: current, overlap: g.overlap, tv: g.tv,
        alternatives: solutions.length, combinations: table.length,
      }))
      replay(report)
      for (const change of [{alternatives: 0}, {picks: []}, {tv: 1}, {score: null}])
        assert.throws(() => replay({...report, ...change}))
    }
  }
  const lookup = new Map(rows.map(r => [r.picks.join(), r]))
  for (const {picks} of rows) for (let i = 0; i < picks.length; i++) {
    const expected = card.slots[i].map((gate, k) => {
      const {fits, overlap, tv, required} = lookup.get(picks.with(i, k).join())
      return {gate, fits, overlap, tv, required}
    })
    assert.deepEqual(possibilities(deck, picks, i), expected)
  }
  assert.deepEqual(json(card), saved)
  return {card, table, winners: solutions.map(s => s.picks), vectors, rows}
}
console.log(JSON.stringify({node: process.version, rejected: edits.length + invalid.length}))
for (const deck of decks) console.log(JSON.stringify(observe(deck)))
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


def reference_target(index):
    """Prepare directly from the six problem statements, without any gates."""
    n = [3, 2, 1, 3, 4, 6][index]
    v = np.zeros(1 << n, complex)
    if index in [0, 1, 5]:
        v[0] = 1 / np.sqrt(2)
        v[-1] = -v[0] if index == 1 else v[0]
    elif index == 2:
        v[1] = 1
    elif index == 3:
        v[1], v[6] = np.sqrt(0.7), 1j * np.sqrt(0.3)
    else:
        for i in range(len(v)):
            v[i] = (-1) ** (i & (i >> 1)).bit_count() / 4
    return v


def simulate(card, picks):
    s = card["base"]
    circuit = QuantumCircuit(s["n"])
    notes = list(s["notes"])
    for options, pick in zip(card["slots"], picks, strict=True):
        if pick != -1:
            notes.append(options[pick])
    for g in sorted(notes, key=lambda item: (item["at"], item["q"])):
        angles = [np.deg2rad(g["deg"])] if g["op"] in ("RX", "RY", "RZ", "CP") else []
        wires = [g["q"]] + ([g["to"]] if g["to"] >= 0 else [])
        getattr(circuit, g["op"].lower())(*angles, *wires)
    return Statevector.from_instruction(circuit).data


def readouts(v, n):
    # Apply all three Pauli eigenbases on each wire. Tensor axes run from
    # wire n-1 to wire 0, matching the printed bit and basis strings.
    bras = np.array([np.eye(2), np.array([[1, 1], [1, -1]]) / np.sqrt(2),
                     np.array([[1, -1j], [1, 1j]]) / np.sqrt(2)])
    for k in range(n):
        columns = v.reshape(-1, 1 << k, 2, 1 << (n - k - 1))
        v = np.einsum("xij,rujv->rxuiv", bras, columns)
    return abs(v.reshape(3 ** n, 1 << n)) ** 2


def check_readouts(a, card, vectors, states, target):
    n = card["base"]["n"]
    keys = ["".join(row) for row in product("ZXY", repeat=n)]
    original = "".join(reversed(card["base"]["axes"]))
    expected = readouts(target, n)
    for i, data in enumerate(vectors):
        prepared = readouts(states[i], n)
        distances = abs(prepared - expected).sum(axis=1) / 2
        a.counts["basisChecks"] += len(keys)
        a.check("rotated objective", data["objective"], expected[keys.index(original)])
        for mode, basis in [("z", "Z" * n), ("original", original), ("best", None)]:
            obs = data["reads"][mode]
            a.require(not basis or obs["basis"] == basis, "axis order")
            j = keys.index(obs["basis"])
            a.check("observed probabilities", obs["p"], prepared[j])
            a.check("target probabilities", obs["q"], expected[j])
            a.check("readout TV", obs["tv"], distances[j])
            if mode == "best":
                a.check("best basis TV", obs["tv"], distances.max())
        a.counts["distinctVectors"] += 1
        a.counts["nonZVectors"] += original != "Z" * n


def check_hints(a, rows, winners):
    # Count edits of occupied slots only. Filling a blank costs no replacement.
    for picks, row in rows.items():
        errors = {w: [i for i, x in enumerate(picks) if x >= 0 and x != w[i]] for w in winners}
        minimum = min(map(len, errors.values()))
        a.require(row["required"] == minimum, "minimum replacements")
        a.require(row["fits"] == sum(not e for e in errors.values()), "remaining solutions")
        preferred, step = tuple(row["preferred"]), row["next"]
        a.require(preferred in winners and len(errors[preferred]) == minimum, "nearest solution")
        if row["pass"]:
            a.require(step == -1, "no hint after success")
            continue
        choices = errors[preferred] or [i for i, p in enumerate(picks) if p < 0]
        a.require(step in choices, "hint position")
        after = picks[:step] + (preferred[step],) + picks[step + 1:]
        remaining = rows[after]["required"] + after.count(-1)
        a.require(remaining + 1 == minimum + picks.count(-1), "hint shortens the path")
        a.counts["progressHints"] += 1


def check_card(a, index, data):
    card, vectors = data["card"], data["vectors"]
    size, n = len(card["slots"]), card["base"]["n"]
    rows = {tuple(row["picks"]): row for row in data["rows"]}
    table = {tuple(row["picks"]): row for row in data["table"]}
    a.require(len(data["rows"]) == len(rows) == 5 ** size, "all positions")
    a.require(len(data["table"]) == len(table) == 4 ** size, "all complete positions")
    p = np.array(card["target"]["weights"], float)
    goal = np.sqrt(p / sum(p)) * np.exp(1j * np.deg2rad(card["target"]["phases"]))
    if index < 6:
        expected = reference_target(index)
        a.check("relative phases of target", np.outer(goal, goal.conj()), np.outer(expected, expected.conj()))
        goal = expected

    winners, states = set(), {}
    for picks in product(range(-1, 4), repeat=size):
        a.here = f"card {index + 1} {picks}"
        row = rows[picks]
        psi = simulate(card, picks)
        k = row["vector"]
        states[k] = psi
        vector = np.array(vectors[k]["v"]).reshape(-1, 2) @ [1, 1j]
        a.check("complex state", vector, psi)
        f = abs(np.vdot(goal, psi)) ** 2
        tv = abs(abs(psi) ** 2 - abs(goal) ** 2).sum() / 2
        match = f > 1 - 1e-9 and tv < 1e-8
        phase = not match and tv < 1e-8 and np.dot(abs(psi), abs(goal)) ** 2 > 1 - 1e-9
        filled = -1 not in picks
        a.check("fidelity", row["overlap"], f)
        a.check("Z TV", row["tv"], tv)
        a.require(match == row["match"] and phase == row["phaseOnly"], "phase diagnosis")
        a.require(filled == row["filled"] and row["pass"] == (filled and match), "completion")
        a.counts["phaseOnly"] += int(phase)
        a.counts["smallWeightMismatch"] += int(not match and not phase and tv < 1e-8)
        a.counts["matchingButIncomplete"] += int(match and not filled)
        if filled:
            entry = table[picks]
            a.check("table fidelity", entry["overlap"], f)
            a.check("table TV", entry["tv"], tv)
            a.require(match == entry["pass"], "completion table")
            if match:
                winners.add(picks)

    a.here = f"card {index + 1}"
    a.require(len(winners) == len(data["winners"]) and winners == set(map(tuple, data["winners"])),
              "all solutions")
    check_hints(a, rows, winners)
    check_readouts(a, card, vectors, states, goal)
    a.counts.update(positions=len(rows), complete=len(table), solutions=len(winners),
                    optionChecks=4 * size * len(rows), alteredReportsRejected=4 * len(winners))
    return dict(wires=n, slots=size, combinations=len(table), solutions=len(winners))


def main(root=ROOT):
    response = subprocess.run(
        ["node", "--input-type=module"], cwd=root, check=True, input=OBSERVATIONS,
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    lines = iter(response.stdout.splitlines())
    meta, a = json.loads(next(lines)), Audit()
    cards = [check_card(a, i, json.loads(line)) for i, line in enumerate(lines)]
    a.require(len(cards) >= 13 and {c["wires"] for c in cards} == set(range(1, 7)), "coverage")
    for key in ["matchingButIncomplete", "phaseOnly", "smallWeightMismatch", "nonZVectors"]:
        a.require(a.counts[key], key)
    a.counts["invalidInputsRejected"] = meta["rejected"]
    report = {
        "versions": {
            "python": platform.python_version(), "node": meta["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "tolerance": TOL, "examples": cards[:6], "extraCards": len(cards) - 6,
        "counts": a.counts, "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
