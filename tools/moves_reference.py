"""Offline move audit. Run python tools/moves_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
All fixtures are synthetic. The reference prepares the zero input in
logical order, before readout, and checks the axis settings separately.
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
if __name__ == "__main__":
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator, Statevector

ROOT = Path(__file__).resolve().parents[1]
TOL = 4e-11
SEED = 216708
ROTATIONS = ["RX", "RY", "RZ", "CP"]
PAIRS = ["CP", "CX", "CZ", "SWAP"]
FIXED = ["H", "X", "Y", "Z", "S", "SDG", "T", "TDG", "SX", "SXDG"]
GRID = list(range(-720, 721)) + [-719.9375, -147.13579, 0.00007, 64.75839, 198.3875, 719.5]


class Audit:
    def __init__(self):
        self.here = ""
        self.worst = {}
        self.counts = Counter()
        self.gates = Counter()
        self.kinds = Counter()

    def require(self, ok, label):
        if not ok:
            raise AssertionError((self.here, label))

    def check(self, label, actual, expected, tolerance=TOL):
        a, b = np.asarray(actual), np.asarray(expected)
        self.require(a.shape == b.shape, (label, a.shape, b.shape))
        error = float(np.max(np.abs(a - b)))
        self.require(error <= tolerance, (label, error, tolerance))
        self.worst[label] = max(error, self.worst.get(label, 0.0))


def note(op, q, at, to=-1, angle=0):
    return dict(op=str(op), q=int(q), at=int(at), to=int(to), deg=float(angle))


def sparse(n, entries):
    weights, phases = np.zeros(1 << n), np.zeros(1 << n)
    for i, weight, angle in entries:
        weights[i], phases[i] = weight, angle
    return dict(n=n, weights=weights.tolist(), phases=phases.tolist())


class Fixtures:
    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)

    def score(self, n, notes):
        steps = 1 + max(g["at"] for g in notes)
        axes = self.rng.choice(["X", "Y", "Z"], n).tolist()
        return dict(n=n, notes=notes, steps=steps, axes=axes)

    def target(self, n):
        v = self.rng.normal(size=1 << n) + 1j * self.rng.normal(size=1 << n)
        return dict(n=n, weights=(np.abs(v) ** 2).tolist(), phases=np.angle(v, deg=True).tolist())

    def mixed(self, n, length):
        symbols = FIXED + ROTATIONS[:3] + (PAIRS if n > 1 else [])
        required = ROTATIONS + ["SWAP", "CP", "CX"] if n > 1 else ROTATIONS[:3]
        ops = [note("RY", q, 0, angle=self.rng.uniform(-172, 176)) for q in range(n)]
        for i in range(length - n):
            op = required[i] if i < len(required) else str(self.rng.choice(symbols))
            q = self.rng.integers(n)
            to = (q + self.rng.integers(1, n)) % n if op in PAIRS else -1
            angle = self.rng.uniform(-720, 720) if op in ROTATIONS else 0
            ops.append(note(op, q, i + 1, to, angle))
        # The index of a dial refers to the sorted score even after importing
        # an unordered list of notes. The first beat has simultaneous gates.
        self.rng.shuffle(ops)
        return self.score(n, ops)

    def sweeps(self):
        for n in range(1, 7):
            for length in [16, 26, 64]:
                yield dict(id=f"{n}/mixed-{length}", s=self.mixed(n, length), goal=self.target(n))

            ops = [note("RZ", 0, 0, angle=720)]
            if n > 1:
                ops.append(note("CP", n - 1, 1, 0, -720))
            yield dict(id=f"{n}/flat", s=self.score(n, ops), goal=self.target(n))

            # Z rotations of |0> above and X or Y rotations against an
            # eigenstate of that axis below all have constant overlap.
            for op, phase in [("RX", 0), ("RY", 90)]:
                goal = sparse(n, [(0, 1, 0), (1, 1, phase)])
                prepared = self.score(n, [note(op, 0, 0, angle=-56.12375)])
                yield dict(id=f"{n}/flat-{op}", s=prepared, goal=goal)
            if n > 1:
                ops = [note("H", q, 0) for q in range(n)] + [
                    note("SWAP", 0, 1, n - 1), note("CP", n - 1, 2, 0, -173.3),
                    note("CX", n - 1, 3, 0), note("RY", 0, 4, angle=97),
                ]
                yield dict(id=f"{n}/routed", s=self.score(n, ops), goal=self.target(n))

    def pair(self, n, x, y, swapped=False):
        """Two unequal weights, a nonzero relative phase and optional wire exchange."""
        active = [i for i in range(n) if (x ^ y) >> i & 1]
        root = active[-1]
        ops = [
            note("RY", root, 0, angle=2 * np.rad2deg(np.arcsin(np.sqrt(0.713)))),
            note("RZ", root, 1, angle=37.725),
        ]
        ops.extend(note("CX", root, j + 2, i) for j, i in enumerate(active[:-1]))
        if len(active) > 1:
            ops.append(note("CP", active[0], len(ops), root, -101.375))
        ops.append(note("RZ", active[0], len(ops), angle=156.3125))
        for q in range(n):
            if x >> q & 1:
                ops.append(note("X", q, len(ops)))
        if swapped:
            ops.append(note("SWAP", 0, len(ops), n - 1))
        return self.score(n, ops)

    def searches(self):
        cases = []

        def add(name, s, goal, scope="grow", limits=None, check=False):
            cases.append(dict(
                id=f"{s['n']}/{name}", s=s, goal=goal, scope=scope,
                limits=limits or {}, check=check,
            ))

        for n in range(1, 7):
            top, high = (1 << n) - 1, 1 << (n - 1)
            add("pair-phase", self.pair(n, top, 0),
                sparse(n, [(top, 0.375, 135.5), (0, 0.625, -95.123)]), check=n in [1, 3])
            if n > 1:
                add("pair-swap", self.pair(n, 1, 0),
                    sparse(n, [(1, 0.601, -172.125), (1 | high, 0.399, 79.615)]), check=n == 6)
                add("pair-input-swap", self.pair(n, top, top ^ 1, True),
                    sparse(n, [(0, 5, 113.25), (1, 8, -56.425)]))
                add("pair-same-masses", self.pair(n, top, 0),
                    sparse(n, [(0, 0.713, -17), (1, 0.287, 200.75)]))
            if n > 2:
                x, y = self.rng.choice(1 << n, 2, replace=False)
                a, b = self.rng.choice(1 << n, 2, replace=False)
                add("pair-general", self.pair(n, int(x), int(y), True),
                    sparse(n, [(a, 1, 15.375), (b, 8, -117)]))

            # Adjacent, obstructed, same-column and over-budget connections.
            prefix = [note("RY", q, 0, angle=15 + 13 * q) for q in range(n)]
            start = prefix + [note("CX", 0, 1)]
            add("link-open", self.score(n, start), self.target(n), check=n == 4)
            if n > 1:
                add("link-closed", self.score(n, start + [note("SX", 1, 1)]), self.target(n))
                add("link-turns", self.score(n, start + [note("CP", n - 1, 2, angle=-131.5)]),
                    self.target(n), "edit")
                add("link-same", self.score(n, start + [note("CZ", n - 1, 1)]), self.target(n),
                    check=n == 6)
                add("link-max2", self.score(n, start), self.target(n), limits=dict(maxTwo=0))
            if n > 2:
                add("link-adjacent", self.score(n, start + [note("X", 2, 1)]), self.target(n))
                add("link-three", self.score(n, start + [note("CZ", 2, 2), note("SWAP", 1, 3)]),
                    self.target(n))

            add("long-edit", self.mixed(n, 64), self.target(n), "edit", check=n in [2, 5])
            add("short-grow", self.mixed(n, 15), self.target(n), check=n == 2)
            add("budget", self.mixed(n, 15), self.target(n), limits=dict(maxGates=15))
            add("keep", self.mixed(n, 15), self.target(n), "dial", limits=dict(keep=True))
            add("only-erase", self.score(n, [note("H", 0, 0)]), sparse(n, [(0, 1, 0)]),
                "edit", limits=dict(maxGates=0), check=n == 1)
            add("edit-rotation", self.score(n, [note("RY", n - 1, 0, angle=23.456)]),
                sparse(n, [(0, 0.2, 53.625), (high, 0.8, 53.625)]), "edit", check=n == 5)
            if n > 1:
                add("adjacent-bell", self.score(n, [note("H", n - 2, 3)]),
                    sparse(n, [(0, 1, 0), (3 << (n - 2), 1, 0)]))
            if n > 2:
                add("remote-bell", self.score(n, [note("H", 0, 0)]),
                    sparse(n, [(0, 1, 0), (high | 1, 1, 0)]))
        return cases


def ordered(s):
    return sorted(s["notes"], key=lambda g: (g["at"], g["q"], g["to"]))


def circuit(n, ops):
    """Qiskit uses the least significant bit for logical wire zero."""
    qc = QuantumCircuit(n)
    for g in ops:
        args = [np.deg2rad(g["deg"])] if g["op"] in ROTATIONS else []
        wires = [g["q"]] + ([g["to"]] if g["to"] >= 0 else [])
        getattr(qc, g["op"].lower())(*args, *wires)
    return qc


def state(s):
    return Statevector.from_instruction(circuit(s["n"], ordered(s))).data


def target(goal):
    weights = np.asarray(goal["weights"], float)
    return np.sqrt(weights / weights.sum()) * np.exp(1j * np.deg2rad(goal["phases"]))


def evaluate(a, result, v, w, label):
    overlap = float(abs(np.vdot(w, v)) ** 2)
    tv = 0.5 * float(np.sum(np.abs(abs(v) ** 2 - abs(w) ** 2)))
    a.check(label + " fidelity", result["overlap"], overlap)
    a.check(label + " TV", result["tv"], tv)
    a.require(result["match"] == (overlap > 1 - 1e-9 and tv < 1e-8), label + " threshold")


def layout(n, ops):
    """Trace the line router using a physical-to-logical array, then invert it."""
    wires = list(range(n))
    for g in ops:
        if g["to"] < 0:
            continue
        left, right = wires.index(g["q"]), wires.index(g["to"])
        if g["op"] == "SWAP":
            wires[left], wires[right] = wires[right], wires[left]
        elif abs(right - left) > 1:
            # Bring the first operand to the site adjacent to the second.
            neighbor = right - 1 if left < right else right + 1
            wires.insert(neighbor, wires.pop(left))
    return [wires.index(i) for i in range(n)]


def batch_states(g, v, angles):
    """Explicit forward propagation for all angles, with no fitted coefficients."""
    theta = np.deg2rad(angles)[:, None]
    ix = np.arange(len(v))
    q = g["q"]
    if g["op"] == "CP":
        active = (ix >> q) & (ix >> g["to"]) & 1
        return v[None, :] * np.exp(1j * theta * active[None, :])
    # exp(-i theta P / 2) = I cos(theta/2) - i P sin(theta/2), P^2 = I.
    sign = 1 - 2 * ((ix >> q) & 1)
    flipped = v[ix ^ (1 << q)]
    pauli = {"RX": flipped, "RY": -1j * flipped * sign, "RZ": v * sign}[g["op"]]
    return np.cos(theta / 2) * v[None, :] - 1j * np.sin(theta / 2) * pauli[None, :]


def check_sweep(a, item, row):
    s, goal = item["s"], target(item["goal"])
    n, ops = s["n"], ordered(s)
    expected = layout(n, ops)
    a.require(row["layout"] == expected, "initial layout")
    a.counts["nonidentityLayouts"] += expected != list(range(n))
    indices = [i for i, g in enumerate(ops) if g["op"] in ROTATIONS]
    a.require([r["index"] for r in row["output"]] == indices, "swept gate coverage")
    for obs in row["output"]:
        i, curve, probes = obs["index"], obs["curve"], obs["probes"]
        g = ops[i]
        a.here = f"{item['id']} note {i} {g['op']}"
        a.gates[g["op"]] += 1
        a.counts["sweptRotations"] += 1
        angles = [p["angle"] for p in probes]
        prefix = Statevector.from_instruction(circuit(n, ops[:i])).data
        suffix = Operator(circuit(n, ops[i + 1:])).data
        # Each row stores one column state transposed, so apply the transpose
        # of the suffix on the right. Only the target bra is conjugated.
        outputs = batch_states(g, prefix, GRID + angles) @ suffix.T
        values = abs(outputs @ goal.conj()) ** 2
        a.check("full sweep overlap", obs["values"], values[:len(GRID)])
        a.counts["gridPoints"] += len(GRID)

        # Recover all harmonics from 360 forward simulations over one period.
        # The three samples used by the application cannot reveal aliasing.
        start = GRID.index(0)
        freq = np.fft.fft(values[start:start + 360]) / 360
        a.check("DC", curve["average"], freq[0].real)
        a.check("cosine", curve["cosine"], 2 * freq[1].real)
        a.check("sine", curve["sine"], -2 * freq[1].imag)
        a.check("higher harmonics", np.max(abs(freq[2:-1])), 0)
        radius = 2 * abs(freq[1])
        peak = freq[0].real + radius
        a.check("peak", curve["peak"], peak)
        a.require(-180 <= curve["angle"] <= 180, "peak angle range")
        peak_index = angles.index(curve["angle"])
        a.check("peak attained", values[len(GRID) + peak_index], peak)
        if curve["flat"]:
            a.counts["flatCurves"] += 1
            a.require(radius <= 1.01e-13, "constant curve")
        else:
            a.require(radius >= 0.99e-13, "nonconstant curve")
            # Weight by amplitude since a constant curve has no unique peak.
            direction = np.exp(1j * np.deg2rad(curve["angle"])) * abs(freq[1])
            a.check("peak direction residual", direction, freq[1].conjugate(), 2e-12)
        for point, psi in zip(probes, outputs[len(GRID):], strict=True):
            a.counts["layoutChecks"] += 1
            evaluate(a, point["result"], psi, goal, "dial")

        # Cross-check the matrix shortcut at an interior angle via a full
        # Qiskit circuit. This comparison includes the complex global phase.
        interior = angles.index(-173.475)
        direct = ops.copy()
        direct[i] = {**g, "deg": angles[interior]}
        full = Statevector.from_instruction(circuit(n, direct)).data
        a.check("direct Qiskit amplitude", outputs[len(GRID) + interior], full)
        a.counts["directQiskitChecks"] += 1


def valid_columns(notes):
    occupied = set()
    for g in notes:
        if g["to"] == g["q"]:
            return False
        end = g["q"] if g["to"] < 0 else g["to"]
        for q in range(min(end, g["q"]), max(end, g["q"]) + 1):
            position = (g["at"], q)
            if position in occupied:
                return False
            occupied.add(position)
    return True


def cost(s):
    ops = ordered(s)
    depth = [0] * s["n"]
    two = 0
    for g in ops:
        q, to = g["q"], g["to"]
        if to < 0:
            depth[q] += 1
        else:
            two += 1
            depth[q] = depth[to] = 1 + max(depth[q], depth[to])
    return dict(total=len(ops), two=two, depth=max(depth),
                beats=1 + max((g["at"] for g in ops), default=-1))


def allowed(s, limits):
    sizes = cost(s)
    return (sizes["two"] <= limits.get("maxTwo", 64)
            and sizes["total"] <= limits.get("maxGates", 64)
            and sizes["depth"] <= limits.get("maxDepth", 64))


def check_links(a, item, row, goal):
    """Enumerate all endpoints, including self-links and crossing counterexamples."""
    s = item["s"]
    opens = [g for g in s["notes"] if g["op"] in PAIRS and g["to"] == -1]
    closed = [g for g in s["notes"] if g not in opens]
    possible = []
    if len(opens) <= 2:
        for endpoints in product(range(s["n"]), repeat=len(opens)):
            notes = closed + [{**g, "to": q} for g, q in zip(opens, endpoints, strict=True)]
            if valid_columns(notes):
                possible.append({**s, "notes": notes})
            else:
                a.counts["obstructedOrSelfLinks"] += 1
    a.require(row["attempts"] == len(possible), "legal assignments")
    a.counts["legalLinkAssignments"] += len(possible)
    permitted = [v for v in possible if allowed(v, item["limits"])]
    a.require(bool(permitted) == bool(row["choices"]), "link budget")
    if permitted:
        best = max(abs(np.vdot(goal, state(v))) ** 2 for v in permitted)
        a.check("best dangling connection", row["choices"][0]["result"]["overlap"], best)
    if "link-adjacent" in item["id"]:
        a.require(len(permitted) == 1 and row["choices"][0]["added"][0]["to"] == 1,
                  "only adjacent wire")
    if "link-three" in item["id"]:
        a.require(not row["choices"], "at most two dangling gates")


def check_search(a, item, row):
    s, goal, name = item["s"], target(item["goal"]), item["id"]
    a.counts["attempts"] += row["attempts"]
    a.require(row["replayed"] == item["check"], "selected report replay")
    a.counts["replayedReports"] += int(row["replayed"])
    if "link-" in name:
        a.require(row["before"] is None, "unfinished score")
        check_links(a, item, row, goal)
    else:
        evaluate(a, row["before"], state(s), goal, "original")
    choices = row["choices"]
    if "keep" in name or "budget" in name:
        a.require(not choices, "locked or full score")
    previous, reached = 1, True
    for j, plan in enumerate(choices):
        a.here = f"{name} candidate {j}"
        nxt, result = plan["next"], plan["result"]
        a.kinds[plan["kind"]] += 1
        a.counts["rescoredPlans"] += 1
        a.require(valid_columns(nxt["notes"]), "occupied cells")
        a.require(allowed(nxt, item["limits"]), "gate limits")
        a.require(cost(nxt) == plan["cost"], "logical cost")
        a.require(layout(s["n"], ordered(nxt)) == plan["layout"], "candidate layout")
        evaluate(a, result, state(nxt), goal, "rescored")
        current = result["overlap"]
        if row["before"] and not result["match"]:
            a.require(current >= row["before"]["overlap"] - 1e-13, "improvement")
        if reached == result["match"]:
            a.require(current <= previous + 1.1e-11, "ranking among tied outcomes")
        if not reached:
            a.require(not result["match"], "matches before incomplete moves")
        previous, reached = current, result["match"]
        if plan["kind"] in ("continue", "tail") and len(plan["added"]) > 1:
            a.counts["firstStepChecks"] += 1

    a.here = name
    if "pair-" in name:
        a.counts["twoBranchGoals"] += 1
        a.require(choices and choices[0]["result"]["match"], "two-branch continuation")
        psi = state(choices[0]["next"])
        phase = np.vdot(goal, psi)
        a.require(abs(phase) > 0, "phase reference")
        a.check("pair up to global phase", psi, goal * phase / abs(phase))
        if "pair-swap" in name or "pair-input-swap" in name:
            found = any(
                p["result"]["match"] and any(g["op"] == "SWAP" for g in p["added"])
                for p in choices
            )
            a.require(found, "continuation with SWAP")
            a.counts["swapContinuations"] += 1
    if "bell" in name or "only-erase" in name or "edit-rotation" in name:
        a.require(choices and choices[0]["result"]["match"], "known exact move")


def main():
    fixtures = Fixtures(SEED)
    sweeps = list(fixtures.sweeps())
    searches = fixtures.searches()
    response = subprocess.run(
        ["node", "tools/moves_observables.mjs"], cwd=ROOT, check=True,
        input=json.dumps(dict(sweeps=sweeps, searches=searches, grid=GRID), allow_nan=False),
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    lines = iter(response.stdout.splitlines())
    meta = json.loads(next(lines))
    a = Audit()
    widths, axes = Counter(), set()
    for group, inspect in [(sweeps, check_sweep), (searches, check_search)]:
        for item in group:
            a.here = item["id"]
            widths[item["s"]["n"]] += 1
            axes.update(item["s"]["axes"])
            row = json.loads(next(lines))
            a.require(row["id"] == a.here, "fixture order")
            inspect(a, item, row)
    a.here = "coverage"
    a.require(next(lines, None) is None, "extra observations")
    a.require(set(widths) == set(range(1, 7)) and axes == set("XYZ"), "width and axes")
    a.require(set(a.gates) == set(ROTATIONS), "rotation types")
    a.require(set(a.kinds) == {"continue", "tail", "insert", "replace", "erase", "retune", "link"},
              "move kinds")
    for feature in [
        "nonidentityLayouts", "flatCurves", "firstStepChecks", "obstructedOrSelfLinks",
        "legalLinkAssignments", "twoBranchGoals", "swapContinuations", "replayedReports",
    ]:
        a.require(a.counts[feature], feature)
    report = {
        "versions": {
            "python": platform.python_version(), "node": meta["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "seed": SEED, "tolerance": TOL, "sweepScores": len(sweeps), "searches": len(searches),
        "byWidth": widths, "axes": sorted(axes), "rotations": a.gates, "moveKinds": a.kinds,
        "counts": a.counts, "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
