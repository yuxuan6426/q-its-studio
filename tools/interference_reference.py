"""Offline interference audit. Run python tools/interference_reference.py.

Requires Node 24, NumPy and Qiskit (tools/requirements-compiler.txt).
The Node process emits synthetic observations. This script reconstructs
the circuits independently, including all-wire non-selective Z measurement.
"""
from __future__ import annotations

import json
import os
import platform
import subprocess
import sys
from collections import Counter
from pathlib import Path

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator

ROOT = Path(__file__).resolve().parents[1]
TOL = 4e-11
AXES = {
    "Z": np.eye(2),
    "X": np.array([[1, 1], [-1, 1]]) / np.sqrt(2),
    "Y": np.array([[1, -1j], [-1j, 1]]) / np.sqrt(2),
}


class Audit:
    def __init__(self):
        self.here = ""
        self.worst = {}
        self.counts = Counter()

    def require(self, ok, label):
        if not ok:
            raise AssertionError((self.here, label))

    def check(self, label, actual, expected, tolerance=TOL):
        a, b = np.asarray(actual), np.asarray(expected)
        self.require(a.shape == b.shape, (label, a.shape, b.shape))
        if not a.size:
            return
        error = float(np.max(np.abs(a - b)))
        self.require(error <= tolerance, (label, error, tolerance))
        self.worst[label] = max(error, self.worst.get(label, 0.0))


def unitary(n, notes):
    """Use public logical gates, without importing the application's compiler."""
    if not notes:
        return np.eye(1 << n)
    circuit = QuantumCircuit(n)
    for note in sorted(notes, key=lambda item: item["at"]):
        op = note["op"].lower()
        angles = [np.deg2rad(note["deg"])] if op in ("rx", "ry", "rz", "cp") else []
        wires = [note["q"]] + ([note["to"]] if note["to"] >= 0 else [])
        getattr(circuit, op)(*angles, *wires)
    return Operator(circuit).data


def basis(axes):
    # Rows are measurement bras, including the phase convention of RY(-π/2)
    # for X and RX(π/2) for Y. Displayed words have q0 on the right.
    result = np.array([[1.0]])
    for axis in reversed(axes):
        result = np.kron(result, AXES[axis])
    return result


def operators(score):
    n = score["n"]
    groups = [[] for _ in range(score["steps"])]
    for note in score["notes"]:
        groups[note["at"]].append(note)
    beats = [unitary(n, g) for g in groups]
    prefix = [np.eye(1 << n)]
    for gate in beats:
        prefix.append(gate @ prefix[-1])
    suffix = [basis(score["axes"])]
    for gate in reversed(beats):
        suffix.append(suffix[-1] @ gate)
    return beats, prefix, suffix[::-1]


def wave(data):
    return np.asarray(data).reshape(-1, 2) @ [1, 1j]


def pure(v):
    return np.outer(v, v.conj())


def evolve(u, rho):
    return u @ rho @ u.conj().T


def forget_z(rho):
    """Non-selective projection onto every computational basis state."""
    return np.diag(np.diag(rho))


def phases(bits, degrees):
    return np.exp(1j * (bits - 0.5) * np.deg2rad(degrees))


def sweep(v, suffix, bits):
    # Infer the full sinusoid from four actual forward evolutions. Every
    # outcome and wire is evaluated, independently of the recommended pair.
    k, n = bits.shape
    turns = phases(bits[:, :, None], [0, 90, 180, 270])
    batches = (turns * v[:, None, None]).reshape(k, -1)
    p = (np.abs(suffix @ batches) ** 2).reshape(k, n, 4)
    cosine = p[:, :, 0] - p[:, :, 2]
    sine = p[:, :, 1] - p[:, :, 3]
    return np.hypot(cosine, sine), (p[:, :, 0] + p[:, :, 2]) / 2, cosine, sine


def has_space(s, cut, q, deg):
    if deg == 0:
        return True
    if len(s["notes"]) >= 64 or cut >= 64:
        return False
    occupied = any(
        op["at"] == cut and (
            q == op["q"] or op["to"] >= 0 and (q - op["q"]) * (q - op["to"]) <= 0
        )
        for op in s["notes"]
    )
    return not (occupied and any(op["at"] == 63 for op in s["notes"]))


def check_paths(a, probe, v, suffix, bit, expected, ignored):
    q, k, angle = probe["q"], probe["k"], probe["deg"]
    terms, report = probe["terms"], probe["report"]
    n = len(v).bit_length() - 1
    a.require(report["format"] == "qits.paths.1", "format")
    a.require(report["wire"] == q and report["readout"] == f"{k:0{n}b}", "export labels")
    a.require(report["cut"] == probe["cut"] and report["angleDegrees"] == angle, "export location")

    # Multiply two forward amplitudes before taking any absolute values.
    full = suffix[k] * v
    ids = [t["index"] for t in terms]
    a.require(ids == sorted(set(ids)) and all(0 <= j < len(v) for j in ids), "path order")
    a.require(len(probe["groups"]) == 2, "branch count")
    observed = np.zeros_like(full, dtype=complex)
    observed[ids] = [complex(t["re"], t["im"]) for t in terms]
    a.check("path amplitudes", observed, full)
    a.check("path sum", np.sum(observed), (suffix @ v)[k])
    a.counts["nonzeroPaths"] += len(terms)
    if not terms:
        a.counts["emptyOutcomes"] += 1
    if len(terms) > 1 and abs(np.sum(full)) < 1e-10:
        a.counts["cancelledOutcomes"] += 1
    for flag, group in enumerate(probe["groups"]):
        a.check("group amplitudes", complex(group["x"], group["y"]), full[bit == flag].sum())

    # RZ has a common -theta/2 phase. The exported arrows remove that phase
    # and use the first contributing term at zero dial angle as their reference.
    frame = np.conj(full[ids[0]]) / abs(full[ids[0]]) if ids else 1
    arrows = full * frame * np.exp(1j * np.deg2rad(angle) * bit)
    for t, item, deg in zip(terms, report["terms"], probe["directions"], strict=True):
        j = t["index"]
        a.require(item["word"] == f"{j:0{n}b}", "export path order")
        sizes = [abs(v[j]) ** 2, abs(suffix[k, j]) ** 2, abs(full[j]) ** 2]
        a.check("path probabilities", [t["atCut"], t["transition"], t["power"]], sizes)
        a.check("export path sizes", [
            item["probabilityAtCut"], item["conditional"], item["incoherent"]
        ], sizes)
        a.check("export arrow", complex(*item["contribution"]), arrows[j])
        a.check("arrow direction", abs(full[j]) * np.exp(1j * np.deg2rad(deg)), arrows[j])
    a.check("resultant", probe["endpoint"], [arrows.sum().real, arrows.sum().imag, expected])
    a.check("exported probabilities", [report["coherent"], report["afterIgnoredZ"]], [expected, ignored])


def check_probe(a, s, probe, prefix, suffix, bits, curve, ignored):
    k, q, angle, cut = probe["k"], probe["q"], probe["deg"], probe["cut"]
    bit, v = bits[:, q], prefix[:, 0]
    a.counts["probes"] += 1
    turns = phases(bit[:, None], probe["angles"])
    values = np.abs(suffix[k] @ (v[:, None] * turns)) ** 2
    a.check("dial probabilities", probe["values"], values)
    a.counts["dialValues"] += len(values)

    span, center, cosine, sine = (data[k, q] for data in curve)
    bounds = [center - span / 2, center + span / 2]
    a.check("extrema", [probe["min"], probe["max"]], bounds)
    a.check("extrema reached", values[-2:], bounds)
    for field, sign in [("minAngle", -1), ("maxAngle", 1)]:
        theta = probe[field]
        a.require(-180 <= theta <= 180, "angle range")
        # Weight by the peak-to-trough range. Constant curves have no preferred angle.
        a.check("extremum direction", span * np.exp(1j * np.deg2rad(theta)),
                sign * complex(cosine, sine))

    rho = pure(v)
    one_wire = rho * (bit[:, None] == bit[None, :])
    a.check("one-wire measurement", center, evolve(suffix, one_wire)[k, k])
    a.check("all-wire measurement", probe["measured"], ignored[k])
    if abs(center - ignored[k]) > 1e-6:
        a.counts["distinctMeasurementChannels"] += 1

    rz = np.diag(phases(bit, angle))
    expected = suffix @ rz @ prefix
    answer = abs(expected[k, 0]) ** 2
    a.check("phase after discarded Z", evolve(suffix @ rz, forget_z(rho))[k, k], ignored[k])
    check_paths(a, probe, v, suffix, bit, answer, ignored[k])

    updated = probe["updated"]
    a.require(bool(updated) == has_space(s, cut, q, angle), "write-back capacity")
    if updated is None:
        a.counts["blockedByCapacity"] += 1
        return
    a.counts["writtenScores"] += 1
    a.require(updated["axes"] == s["axes"] and updated["n"] == s["n"], "write-back axes")
    a.require(len(updated["notes"]) == len(s["notes"]) + int(angle != 0), "write-back size")
    actual = basis(updated["axes"]) @ unitary(updated["n"], updated["notes"])
    a.check("written operator", actual, expected)
    a.check("written output density", pure(wave(probe["output"])), pure(expected[:, 0]))


def check_score(a, row):
    s, cuts = row["score"], row["cuts"]
    n = s["n"]
    a.require(len(cuts) == s["steps"] + 1, "cut count")
    a.require(0 <= row["best"] < len(cuts), "recommended index")
    _, prefix, suffix = operators(s)
    bits = (np.arange(1 << n)[:, None] >> np.arange(n)) & 1
    final = np.abs(suffix[0][:, 0]) ** 2
    a.check("final probabilities", row["final"], final)
    maxima, changes = [], []
    for i, (c, pre, post) in enumerate(zip(cuts, prefix, suffix, strict=True)):
        a.here = f"{row['id']} cut {i}"
        a.require(c["index"] == i, "index")
        a.counts["cuts"] += 1
        v = pre[:, 0]
        a.check("forward amplitudes", wave(c["forward"]), v)
        ignored = evolve(post, forget_z(pure(v))).diagonal().real
        a.check("discarded distribution", c["without"], ignored)
        a.check("discarded mass", sum(c["without"]), 1)
        a.counts["discardedBins"] += len(ignored)
        tv = np.sum(np.maximum(ignored - final, 0))
        a.check("total variation", c["tv"], tv)
        curve = sweep(v, post, bits)
        span, center = curve[:2]
        expected = np.stack([center - span / 2, center + span / 2], axis=-1)
        bounds = np.asarray(c["bounds"])
        a.check("all curve extrema", bounds[:, :, :2], expected)
        a.check("all extrema reached", bounds[:, :, 2:], expected)
        picked = c["best"]
        a.require(0 <= picked["wire"] < n and 0 <= picked["outcome"] < 1 << n, "pair bounds")
        a.counts["wireOutcomeCurves"] += span.size
        a.check("best span per cut", picked["modulation"], span.max())
        a.check("recommended pair", span[picked["outcome"], picked["wire"]], span.max())
        maxima.append(span.max())
        changes.append(tv)
        for probe in row["probes"]:
            if probe["cut"] == i:
                check_probe(a, s, probe, pre, post, bits, curve, ignored)
    a.check("timeline peak", row["peak"], max(max(maxima), max(changes)))
    a.check("recommended cut", maxima[row["best"]], max(maxima))
    a.check("best modulation", row["change"], max(maxima))
    if max(changes) > max(maxima) + 1e-6:
        a.counts["tvExceedsModulation"] += 1


def check_ensemble(a, members):
    """Prepare a mixed input by averaging four density matrices."""
    a.here = "mixed input"
    weights = np.array([0.1, 0.2, 0.3, 0.4])
    inputs = [0, 3, 5, 6]
    runs = [members[i] for i in inputs]
    beats, _, suffix = operators(runs[0]["score"])
    # The first beat sets the computational input. The remaining gates agree.
    rho = np.zeros((8, 8), complex)
    rho[inputs, inputs] = weights
    final = evolve(suffix[1], rho)
    a.check("mixed final", weights @ [r["final"] for r in runs], final.diagonal())
    for i, post in enumerate(suffix[1:], 1):
        averaged = weights @ [r["cuts"][i]["without"] for r in runs]
        a.check("mixed ignored", averaged, evolve(post, forget_z(rho)).diagonal())
        if i == 4:
            rz = np.diag(phases((np.arange(8) >> 1) & 1, 82.375))
            outputs = [pure(wave(r["probes"][-1]["output"])) for r in runs]
            mixture = np.tensordot(weights, outputs, axes=1)
            a.check("mixed written density", mixture, evolve(post @ rz, rho))
            a.check("mixed purity", np.trace(mixture @ mixture), weights @ weights)
        if i < len(beats):
            rho = evolve(beats[i], rho)


def main():
    response = subprocess.run(
        ["node", "tools/interference_observables.mjs"], cwd=ROOT, check=True,
        stdout=subprocess.PIPE, encoding="utf-8", timeout=120,
    )
    lines = iter(response.stdout.splitlines())
    meta = json.loads(next(lines))
    a = Audit()
    ensemble, widths = {}, Counter()
    gates, axes = set(), set()
    for line in lines:
        row = json.loads(line)
        s = row["score"]
        a.here = row["id"]
        widths[s["n"]] += 1
        gates.update(g["op"] for g in s["notes"])
        axes.update(s["axes"])
        if "/mixed-" in row["id"]:
            a.counts["seededScores"] += 1
        if len(s["notes"]) == 64:
            a.counts["fullScores"] += 1
        if "/ensemble-" in row["id"]:
            ensemble[int(row["id"].split("-")[-1])] = row
        check_score(a, row)
    a.require(a.counts["seededScores"] == 36 and a.counts["fullScores"] == 6, "random fixtures")
    check_ensemble(a, ensemble)
    a.require(set(widths) == set(range(1, 7)) and len(gates) == 17 and axes == set("XYZ"), "coverage")
    for feature in [
        "cancelledOutcomes", "emptyOutcomes", "distinctMeasurementChannels",
        "blockedByCapacity", "tvExceedsModulation",
    ]:
        a.require(a.counts[feature], feature)
    report = {
        "versions": {
            "python": platform.python_version(), "node": meta["node"],
            "qiskit": qiskit.__version__, "numpy": np.__version__,
        },
        "seed": meta["seed"], "tolerance": TOL, "scores": sum(widths.values()),
        "byWidth": widths, "gates": sorted(gates), "axes": sorted(axes),
        "counts": a.counts, "maxAbsError": dict(sorted(a.worst.items())),
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
