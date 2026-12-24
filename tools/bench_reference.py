"""Independent offline checks for the two-wire studio. Never opens a remote session."""
from __future__ import annotations

import hashlib
import json
import math
import subprocess
from collections import Counter, defaultdict
from copy import deepcopy
from datetime import datetime
from importlib.metadata import version
from itertools import combinations, product
from pathlib import Path
from statistics import NormalDist

import numpy as np
from cqlib.ir import qcis
from cqlib.qis.state import Statevector

ROOT = Path(__file__).resolve().parents[1]
PIN = "b39fab8f6b76229847c374759ed8abbc263cd7439513f5498e8751f0a557ea11"
WORDS = ["00", "01", "10", "11"]
BASES = ["".join(x) for x in product("XYZ", repeat=2)]
I = np.eye(2, dtype=complex)
X = np.array([[0, 1], [1, 0]], dtype=complex)
Y = np.array([[0, -1j], [1j, 0]])
Z = np.diag([1, -1])
PAULI = dict(I=I, X=X, Y=Y, Z=Z)
CX = np.eye(4)[:, [0, 3, 2, 1]]
SWAP = np.eye(4)[:, [0, 2, 1, 3]]
LOCAL = [(np.kron(I, p), np.kron(p, I)) for p in (X, Y, Z)]
H = 1 / math.sqrt(2)
R = np.array([[H, H], [-H, H]])
GOALS = [
    np.array([H, H, 0, 0]),
    np.array([H, 0, 0, -H]),
    np.array([H, 0, 0, 1j * H]),
    CX,
    SWAP,
    np.kron(I, R) @ CX,
]
BUDGET = [1, 4, 5, 3, 9, 4]
TOL = 2e-11
FIT_TOL = 2e-8


class Checks:
    """Track comparisons by quantity. A vector or matrix counts as one comparison."""

    def __init__(self):
        self.count = Counter()
        self.errors = defaultdict(float)
        self.here = "startup"

    def match(self, key, observed, expected, tol=TOL):
        a, b = np.asarray(observed), np.asarray(expected)
        assert a.shape == b.shape, (self.here, key, a.shape, b.shape)
        error = float(np.max(np.abs(a - b)))
        assert math.isfinite(error) and error <= tol, (self.here, key, error, tol)
        self.count[key] += 1
        self.errors[key] = max(self.errors[key], error)


def complex_values(a):
    x = np.array(a)
    assert x.shape[-1] == 2
    return x[..., 0] + 1j * x[..., 1]


def projector(v):
    return np.outer(v, np.conj(v))


def axis(a):
    if a in ("Y", "X", "Z"):
        return PAULI[a]
    t = math.radians(a)
    return math.sin(t) * X + math.cos(t) * Z


def effects(axes):
    # The computational basis is q1 q0. Use projectors, not compiled rotations.
    left, right = map(axis, axes)
    return np.array([
        np.kron(I + i * left, I + j * right) / 4 for i, j in product((1, -1), repeat=2)
    ])


def born(rho, axes):
    p = np.trace(effects(axes) @ rho, axis1=1, axis2=2).real
    assert np.isclose(np.sum(p), 1) and min(p) > -TOL
    return p


def operator(gates):
    # exp(-i theta P/2) for a Pauli P. Compute full 4 x 4 matrices per gate.
    u = np.eye(4, dtype=complex)
    for name, bit, deg in gates:
        if name == "CZ":
            m = np.diag([1, 1, 1, -1])
        else:
            if name == "RZ":
                theta, p = math.radians(deg), Z
            else:
                theta, p = math.copysign(math.pi / 2, 1 if name[-1] == "P" else -1), PAULI[name[0]]
            rot = math.cos(theta / 2) * I - 1j * math.sin(theta / 2) * p
            m = np.kron(rot, I) if bit == 1 else np.kron(I, rot)
        u = m @ u
    return u


def sdk_counts(program, pair, checks):
    """Run the circuit without M. Return ideal probabilities in declared bit order."""
    lines = program.splitlines()
    assert lines[-2:] == [f"M Q{x}" for x in pair]
    full = qcis.loads(program)
    assert full.num_qubits == 2
    values = []
    for source in (lines, qcis.dumps(full).strip().splitlines()):
        assert source[-2:] == lines[-2:]
        c = qcis.loads("\n".join(source[:-2]))
        ids = [x.index for x in c.qubits]
        assert sorted(ids) == pair
        p = np.asarray(Statevector.from_circuit(c).probabilities())
        if ids != pair:
            # Cqlib assigns state-vector positions by first occurrence, even if
            # the two M instructions at the end use ascending physical IDs.
            p = p[[0, 2, 1, 3]]
        values.append(p)
    # The SDK writes nonsymbolic RZ angles to ten decimal places. A change
    # d theta can move an event probability by at most |d theta| / 2.
    rounding = sum(x.startswith("RZ ") for x in lines) * 2.5e-11
    checks.match("sdkRoundTrip", values[1], values[0], 2e-12 + rounding)
    return values[0]


def bell_state(angle, odd=False):
    z = np.exp(1j * math.radians(angle))
    return H * np.array([0, 1, z, 0] if odd else [1, 0, 0, z])


def target(key):
    name, *pieces = key.split(".")
    if name == "ramsey":
        t = math.radians(int(pieces[0])) / 2
        return np.array([math.cos(t), 1j * math.sin(t), 0, 0]), [0, 0]
    basis = pieces[-1]
    if "," in basis:
        axes = list(map(int, basis.split(",")))
    else:
        axes = [dict(X=90, Y="Y", Z=0)[x] for x in basis]
    if name == "bell":
        return bell_state(int(pieces[0])), axes
    if name == "omit":
        return np.array([H, H, 0, 0]), axes
    assert name.startswith("ctrl") and len(name) == 6
    states = {"0": [1, 0], "1": [0, 1], "+": [H, H], "-": [H, -H]}
    return np.kron(states[name[4]], states[name[5]]), axes


def check_state(checks, row, state, axes, pair):
    assert row["axes"] == axes
    rho = projector(state)
    checks.match("projector", projector(complex_values(row["state"])), rho)
    vectors = np.array([[np.trace(rho @ op).real for op in term] for term in LOCAL]).T
    checks.match("bloch", row["bloch"], vectors)
    # For a pure bipartite state, C is twice the product of Schmidt coefficients.
    c = 2 * np.prod(np.linalg.svd(state.reshape(2, 2), compute_uv=False))
    checks.match("concurrence", row["concurrence"], c)
    p = born(rho, axes)
    checks.match("probability", row["p"], p)
    checks.match("sdkBorn", sdk_counts(row["source"], pair, checks), p)
    return p


def wilson(k, n):
    # Invert the two-sided 95% score test instead of reproducing the UI formula.
    z = NormalDist().inv_cdf(0.975)
    ends = []
    for edge in (0.0, 1.0):
        inner = k / n
        for _ in range(64):
            p = 0.5 * (edge + inner)
            if (k - n * p) ** 2 > n * p * (1 - p) * z * z:
                edge = p
            else:
                inner = p
        ends.append(inner)
    return np.array(ends)


def tv(p, q):
    # Maximum probability gap over events, independently of half-L1 code.
    return sum(max(a - b, 0) for a, b in zip(p, q, strict=True))


def correl(counts):
    return np.average([1, -1, -1, 1], weights=counts)


def simplex_oracle(a, b):
    """Enumerate all 15 possible supports of the probability simplex."""
    best = None
    for size in range(1, 5):
        for support in combinations(range(4), size):
            v = np.zeros(4)
            last = support[-1]
            if size > 1:
                # Eliminate the last coordinate using sum(x) = 1.
                d = a[:, support[:-1]] - a[:, [last]]
                y = np.linalg.lstsq(d, b - a[:, last], rcond=None)[0]
                v[list(support[:-1])] = y
            v[last] = 1 - v.sum()
            if v.min() < -TOL:
                continue
            residual = np.linalg.norm(a @ v - b)
            if best is None or residual < best[0]:
                best = residual, v
    assert best is not None
    return best[1]


def round_values(arr):
    return np.round(np.asarray(arr, dtype=float), 9).tolist()


def check_sweep(checks, b, values):
    step = 2 * math.pi / 360
    x = np.arange(0, 361, 30)
    rows = b["entries"]
    assert len(rows) == len(x)
    assert [int(r["key"].split(".")[1]) for r in rows] == x.tolist()
    include = [0, 2] if b["stage"] == "ramsey" else [0, 3]
    k = np.array([sum(r["counts"][i] for i in include) for r in rows])
    y = 2 * k / b["shots"] - 1
    sweep = values["sweep"]
    for angle, count, point in zip(x, k, sweep["points"], strict=True):
        assert point["x"] == angle and point["row"] == rows[angle // 30]
        limits = 2 * wilson(count, b["shots"]) - 1
        checks.match("sweepPoint", [point["low"], point["y"], point["high"]],
                     [limits[0], y[angle // 30], limits[1]])

    def model(t):
        return np.stack([np.ones(len(t)), np.cos(t * step), np.sin(t * step)], axis=1)

    # Twelve distinct phase samples. The endpoint is reserved for a repeat check.
    a = model(x[:-1])
    w = np.linalg.lstsq(a, y[:-1], rcond=None)[0]
    checks.match("sweepFit", values["samples"], model(np.arange(361)) @ w)
    expected = [
        w[0], np.linalg.norm(w[1:]), math.degrees(np.angle(complex(w[1], w[2]))),
        y[-1] - y[0], np.linalg.norm(a @ w - y[:-1]) / math.sqrt(len(a)),
    ]
    names = ["center", "amplitude", "peak", "repeat", "rms"]
    checks.match("sweepTerms", [sweep[name] for name in names], expected)
    return dict(zip(names, round_values(expected), strict=True))


def check_tomography(checks, b, values):
    # Solve all 36 equations Tr(P_i rho)=p_i as a 36 x 16 complex system.
    measured, equations = [], []
    assert sorted(x["key"] for x in b["entries"]) == ["bell.0." + p for p in BASES]
    for item in b["entries"]:
        measured.extend(np.array(item["counts"]) / b["shots"])
        equations.extend([p.T.ravel() for p in effects(item["key"].split(".")[-1])])
    sol, _, rank, _ = np.linalg.lstsq(np.asarray(equations), measured, rcond=None)
    assert rank == 16
    rho = sol.reshape((4, 4))
    checks.match("trace", np.trace(rho), 1)
    checks.match("hermitian", rho, rho.conj().T)
    checks.match("linearInversion", complex_values(values["rho"]), rho)
    for a, q in product(PAULI, repeat=2):
        ev = np.trace(rho @ np.kron(PAULI[a], PAULI[q]))
        checks.match("pauliExpectation", values["ev"][a + q], ev)
    eig = np.linalg.eigvalsh(rho)
    checks.match("tomographyEigen", values["eigen"], eig)
    assert values["physical"] == (min(eig) >= -1e-8)
    phi = bell_state(0)
    overlap = np.vdot(phi, rho @ phi).real
    norm2 = np.trace(rho @ rho).real
    checks.match("linearOverlap", values["overlap"], overlap)
    checks.match("quadraticTrace", values["purity"], norm2)
    return {
        "rank": int(rank), "eigenvalues": round_values(eig),
        "positiveSemidefinite": bool(min(eig) >= -1e-8),
        "phiPlusLinearOverlap": round_values(overlap), "quadraticTrace": round_values(norm2),
    }


def known_input_errors(ctrl, held):
    """Pool equally many 00/01/10/11 preparations, separately for each wire and direction."""
    assert all(a["qcis"] == b["qcis"]
               for a, b in zip(ctrl["entries"], held["entries"][:4], strict=True))
    result = {}
    for bit, label in enumerate(ctrl["pair"]):
        errors = {}
        for expected in (0, 1):
            inputs = [i for i in range(4) if (i >> bit) & 1 == expected]
            wrong = set(range(4)) - set(inputs)
            pairs = []
            for batch in [ctrl, held]:
                k = sum(batch["entries"][i]["counts"][j] for i in inputs for j in wrong)
                pairs.append([k, len(inputs) * batch["shots"]])
            gap = pairs[1][0] / pairs[1][1] - pairs[0][0] / pairs[0][1]
            errors[f"{expected}to{1 - expected}"] = {
                "control": pairs[0], "held": pairs[1], "rateDifference": round_values(gap),
            }
        result[f"Q{label}"] = errors
    return result


def check_held(checks, b, ctrl, results):
    assert ctrl["pair"] == b["pair"] and ctrl["backend"] == b["backend"]
    assert datetime.fromisoformat(ctrl["received"]) < datetime.fromisoformat(b["submitted"])
    required = ["ctrl" + word + ".ZZ" for word in WORDS]
    assert [r["key"] for r in ctrl["entries"]] == required
    assert [r["key"] for r in b["entries"]] == required + ["bell.180.ZZ", "bell.0.XX"]
    a = np.array([r["counts"] for r in ctrl["entries"]]).T / ctrl["shots"]
    assert np.linalg.matrix_rank(a) == 4
    scores = []
    for record, output in zip(b["entries"], results, strict=True):
        u = np.array(record["counts"]) / b["shots"]
        expected = born(projector(target(record["key"])[0]), target(record["key"])[1])
        best = simplex_oracle(a, u)
        checks.match("heldInput", output["raw"], u)
        checks.match("heldTarget", output["target"], expected)
        checks.match("heldSolution", output["solution"], best, FIT_TOL)
        assert min(output["solution"]) >= 0 and output["converged"] is True
        checks.match("simplexSum", sum(output["solution"]), 1)
        errors = [tv(p, expected) for p in (u, best)]
        checks.match("heldTV", [output["before"], output["after"]], errors, FIT_TOL)
        scores.append(errors)
    return {
        "conditionNumber": round_values(np.linalg.cond(a)),
        "knownInputErrors": known_input_errors(ctrl, b),
        "order": [r["key"] for r in b["entries"]],
        "rawAndAdjustedTV": round_values(scores),
        "improved": sum(bool(after < before - TOL) for before, after in scores),
        "worsened": sum(bool(after > before + TOL) for before, after in scores),
    }


def check_batch(checks, b, values, controls, summary):
    stage, source = b["stage"], values["source"]
    assert values["stage"] == stage
    rows = b["entries"]
    assert len({x["key"] for x in rows}) == len(rows) == len(values["rows"])
    if stage in ("basis", "control"):
        known = ["ctrl++.XX", "ctrl+-.XX"] if stage == "basis" else [
            "ctrl" + s + ".ZZ" for s in WORDS]
        assert [x["key"] for x in rows] == known
    bounds = []
    for i, (r, result) in enumerate(zip(rows, values["rows"], strict=True)):
        key = r["key"]
        checks.here = (source, stage, key)
        assert result["key"] == key and result["source"] == r["qcis"]
        state, axes = target(key)
        p = check_state(checks, result, state, axes, b["pair"])
        counts = r["counts"]
        assert len(counts) == 4 and all(type(n) is int and n >= 0 for n in counts)
        n = sum(counts)
        assert n == b["shots"]
        freq = np.asarray(counts) / n
        checks.match("observedFrequency", result["freq"], freq)
        checks.match("parity", [result["corr"], result["same"]], [
            correl(counts), (counts[0] + counts[3]) / n])
        checks.match("totalVariation", result["delta"], tv(freq, p))
        intervals = [wilson(k, n) for k in counts]
        checks.match("scoreIntervals", result["wilson"], intervals)
        if stage in ("control", "basis"):
            t = values["screen"]["rows"][i]
            j = int(np.argmax(p))
            assert p[j] >= 1 - TOL
            k = counts[j]
            assert j == t["j"] and k == t["n"] and t["row"] == r
            checks.match("screenInterval", t["interval"], intervals[j])
            ok = all(k > x for h, x in enumerate(counts) if h != j) and intervals[j][0] > .8
            assert t["ok"] == ok
            bounds.append(intervals[j][0])
        if b["backend"] == "tianyan_sw":
            assert not any(k for prob, k in zip(p, counts, strict=True) if prob < 1e-15)
    checks.here = (source, stage)
    if bounds:
        checks.match("screenMinimum", values["screen"]["floor"], min(bounds))
        assert values["screen"]["pass"] == (min(bounds) > .8)
        summary["screening"][source + "/" + stage] = round_values(min(bounds))
    elif stage == "angles":
        assert [x["key"] for x in rows] == [
            "bell.0." + s for s in ["45,0", "45,90", "-45,0", "-45,90"]]
        e = [correl(item["counts"]) for item in rows]
        score = np.dot(e, [1, 1, 1, -1])
        checks.match("chshTerms", values["angles"]["values"], e)
        checks.match("chshScore", values["angles"]["S"], score)
        half_width = values["angles"]["margin"]
        checks.match("chshUnion", 8 * math.exp(-b["shots"] * (half_width / 4) ** 2 / 2), .05)
        summary["chsh"][source] = {"S": float(score), "margin": round_values(half_width)}
    elif stage == "pair":
        assert [x["key"] for x in rows] == ["bell." + phase + "." + axis
                                           for axis in ["ZZ", "XX"] for phase in ["180", "0"]]
        stats = []
        for i, sign in enumerate([-1, 1]):
            e = correl(rows[i]["counts"]) + sign * correl(rows[i + 2]["counts"])
            w = values["witness"][i]
            assert w["z"] == rows[i] and w["x"] == rows[i + 2]
            checks.match("witness", w["score"], e)
            gap = e - w["lower"]
            assert gap > 0
            checks.match("witnessUnion", 2 * math.exp(-b["shots"] * (gap / 2) ** 2 / 2), .05)
            stats.append([e, w["lower"]])
        summary["witnessMinusThenPlus"][source] = round_values(stats)
    elif stage in ("fringe", "ramsey"):
        summary["fits"][source + "/" + stage] = check_sweep(checks, b, values)
    elif stage == "pauli":
        summary["tomography"][source] = check_tomography(checks, b, values["tomography"])
    elif stage == "held":
        summary["held"][source] = check_held(checks, b, controls[source], values["adjusted"])
    elif stage == "mix":
        assert [x["key"] for x in rows] == ["ctrl00.XX", "ctrl11.XX"]
    elif stage == "probe":
        assert [x["key"] for x in rows] == ["bell.180.ZX", "omit.ZX", "omit.ZZ", "bell.180.XZ"]
    else:
        raise AssertionError(stage)


MASK = 2**32 - 1


def stream(seed):
    """Reference integer arithmetic for the JS generator and its nested seeds."""
    s = seed
    while True:
        s = (s + 0x6D2B79F5) & MASK
        t = ((s ^ (s >> 15)) * (s | 1)) & MASK
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & MASK)) & MASK
        yield (t ^ (t >> 14)) & MASK


def draw(p, n, seed):
    numbers = stream(seed)
    u = np.fromiter((next(numbers) for _ in range(n)), dtype=float) / 2**32
    labels = np.searchsorted(np.cumsum(p)[:3], u, side="right")
    return np.bincount(labels, minlength=4)


def channel(errors):
    zero, one = np.asarray(errors) / 100
    return np.array([[1 - zero, one], [zero, 1 - one]])


def check_grade(checks, index, u, length, actual):
    expected = GOALS[index]
    if index < 3:
        fidelity = abs(np.vdot(expected, u[:, 0])) ** 2
    else:
        fidelity = abs(np.trace(expected.conj().T @ u) / 4) ** 2
    checks.match("taskFidelity", actual["fidelity"], fidelity)
    assert actual["within"] == (length <= BUDGET[index])
    assert actual["correct"] == (length <= BUDGET[index] and fidelity > 1 - 1e-10)
    if "tests" in actual:
        for i, case in enumerate(actual["tests"]):
            t = expected if index < 3 else expected[:, i]
            overlap = np.vdot(t, u[:, i])
            checks.match("taskInput", case["p"], abs(u[:, i]) ** 2)
            checks.match("taskGoal", case["wanted"], abs(t) ** 2)
            checks.match("taskColumn", case["overlap"], abs(overlap) ** 2)
            if abs(overlap) > TOL:
                checks.match("taskRelativePhase", np.exp(1j * math.radians(case["phase"])),
                             overlap / abs(overlap))


def check_generated(checks, observed):
    assert len(observed["generated"]) == 125
    flips = 0
    for i, row in enumerate(observed["generated"]):
        checks.here = ("generated", i)
        gates = row["gates"]
        assert len(gates) == i % 25
        u = operator(gates)
        checks.match("unitary", complex_values(row["basisStates"]).T, u)
        p = check_state(checks, row, u[:, 0], row["axes"], [31, 37])
        flips += int(qcis.loads(row["source"]).qubits[0].index == 37)
        v = channel(row["noise"])
        noisy = np.kron(v, v) @ p
        checks.match("confusion", row["noisy"], noisy)
        checks.match("seededCounts", row["counts"], draw(noisy, row["shots"], row["seed"]), 0)
        for j, grade in enumerate(row["grades"]):
            check_grade(checks, j, u, len(gates), grade)
    assert flips > 0, "No reversed SDK wire-order cases exercised"
    for row in observed["tasks"]:
        checks.here = ("task", row["task"])
        check_grade(checks, row["task"], operator(row["gates"]), len(row["gates"]), row)
    assert [t["correct"] for t in observed["tasks"]] == [True] * 6 + [False, False]
    assert [x["angle"] for x in observed["sweep"]] == list(range(-360, 361))
    for row in observed["sweep"]:
        angle = row["angle"]
        checks.here = ("signed sweep", angle)
        a = math.radians(angle)
        z = np.array([np.exp(-1j * a / 2), np.exp(1j * a / 2)]) * H
        state = np.kron([H, 1j * H], z)
        checks.match("rzAmplitude", complex_values(row["state"]), state)
        checks.match("tiltedAxes", row["p"], born(projector(state), row["axes"]))
        checks.match("bellPhase", row["bell"], born(projector(bell_state(angle)), ["Y", "X"]))
    for i, x in enumerate(observed["randomSpectra"]):
        checks.here = ("spectrum", i)
        checks.match("extraEigen", x["eigen"], np.linalg.eigvalsh(complex_values(x["rho"])))
    return {"circuits": len(observed["generated"]), "reorderedSdkWires": flips,
            "signedAngles": len(observed["sweep"]), "extraHermitian": len(observed["randomSpectra"]),
            "challengeExamples": len(observed["tasks"])}


def blind_states():
    plus, minus = (projector(bell_state(a)) for a in (0, 180))
    return [
        [plus, minus, projector(bell_state(0, True)), projector(bell_state(180, True))],
        [plus, np.diag([.5, 0, 0, .5]), minus],
        [plus, projector(bell_state(90)), minus, projector(bell_state(-90))],
        [projector([H, H, 0, 0]), np.diag([.5, .5, 0, 0]), projector([H, -H, 0, 0]), minus],
    ]


def information(probabilities, w):
    # Average KL divergence in bits. Applies to a single outcome.
    mixture = w @ probabilities
    return np.sum(w[:, None] * probabilities * np.log2(probabilities / mixture))


def entropy(w):
    return -np.dot(w, np.log2(w))


def outcome_table(probs, shots):
    """Repeatedly convolve one-shot laws, merging identical count vectors."""
    zero = np.zeros(len(probs))
    table = {(0, 0, 0, 0): np.ones(len(probs))}
    for _ in range(shots):
        nxt = {}
        for cell, prob in enumerate(probs.T):
            for counts, weights in table.items():
                target = list(counts)
                target[cell] += 1
                key = tuple(target)
                nxt[key] = nxt.get(key, zero) + weights * prob
        table = nxt
    assert len(table) == math.comb(shots + 3, 3)
    return np.array(list(table.values()))


def round_information(table, w, shots, single):
    # Expected posterior entropy over all possible count vectors, in bits.
    joint = table * w
    marginal = joint.sum(axis=1)
    posterior = joint / marginal[:, None]
    gain = entropy(w) + np.sum(joint * np.log2(posterior))
    assert single - TOL <= gain <= min(entropy(w), shots * single) + TOL
    return gain


def check_blind(checks, observed):
    assert sorted(observed["bases"]) == BASES
    counts = Counter()
    for level, (m, states) in enumerate(zip(observed["challenges"], blind_states(), strict=True)):
        assert level == m["level"] and len(m["trials"]) == 64
        n, bias = m["shots"], m["bias"]
        assert (n, bias) == [(6, 2), (5, 4), (10, 3), (9, 5)][level]
        transition = channel([bias, bias])
        count = len(states)
        prior = np.full(count, 1 / count)
        assignment = np.kron(transition, transition)
        models, tables = {}, {}
        for entry in m["table"]:
            k = entry["basis"]
            checks.here = ("blind option", level, k)
            true = np.array([born(rho, k) for rho in states])
            noisy = true @ assignment.T
            checks.match("blindIdeal", entry["ideal"], true)
            checks.match("blindNoise", entry["measured"], noisy)
            single = information(noisy, prior)
            checks.match("priorInformation", entry["information"], single)
            models[k] = noisy
            table = tables[k] = outcome_table(noisy, n)
            counts["distinctRoundCountsAcrossSettings"] += len(table)
            checks.match("roundMass", table.sum(axis=0), np.ones(count))
            checks.match("priorRoundInformation", entry["batchInformation"],
                         round_information(table, prior, n, single))
        assert sorted(models) == BASES
        seen = set()
        for r in m["trials"]:
            checks.here = ("blind path", level, r["seed"])
            g = stream(r["seed"])
            hidden = next(g) * count // 2**32
            assert r["target"] == hidden
            seen.add(hidden)
            w = prior
            assert len(r["path"]) == [3, 4, 4, 3][level]
            for setting, row in zip(r["path"], r["history"], strict=True):
                probs = models[setting]
                draws = draw(probs[hidden], n, next(g))
                assert row["basis"] == setting and sum(row["counts"]) == n
                checks.match("blindCounts", row["counts"], draws, 0)
                # A normalised multinomial likelihood, not cumulative log scores.
                mass = w * math.factorial(n) / math.prod(math.factorial(k) for k in draws)
                mass *= np.prod(probs ** draws, axis=1)
                posterior = mass / mass.sum()
                checks.match("posterior", row["weights"], posterior)
                checks.match("entropyDrop", row["change"], entropy(w) - entropy(posterior))
                counts["rounds"] += 1
                w = posterior
            checks.match("posteriorEnd", r["weights"], w)
            gain = [information(models[k], w) for k in observed["bases"]]
            checks.match("posteriorInformation", r["gain"], gain)
            batch_gain = [round_information(tables[k], w, n, one)
                          for k, one in zip(observed["bases"], gain, strict=True)]
            checks.match("posteriorRoundInformation", r["batchGain"], batch_gain)
            assert r["correct"] == (r["pick"] == hidden)
            assert r["solved"] == (r["pick"] == hidden and w[hidden] >= .9)
            counts["paths"] += 1
        assert seen == set(range(count))
        counts["hypotheses"] += count
        counts["basisDistributions"] += count * len(models)
    return dict(counts)


def rejection_checks(batches, controls, result):
    """Challenge the verifier with realistic, intentionally wrong results in memory."""
    caught = []

    def reject(label, expected_field, run):
        try:
            run(Checks())
        except AssertionError as error:
            # Only a numerical mismatch at the expected comparison is a valid rejection.
            detail = error.args[0] if error.args else None
            if isinstance(detail, tuple) and len(detail) == 4 and detail[1] == expected_field:
                caught.append(label)
                return
            raise
        raise AssertionError("Verifier missed negative control " + label)

    def example(stage):
        batch, actual = next((b, v) for b, v in batches
                             if b["pair"] == [20, 26] and b["stage"] == stage)
        return batch, deepcopy(actual)

    def reject_batch(label, expected_field, batch, sample):
        reject(label, expected_field,
               lambda c: check_batch(c, batch, sample, controls, defaultdict(dict)))

    batch, sample = example("control")
    counts = sample["rows"][1]["freq"]
    counts[1], counts[2] = counts[2], counts[1]
    reject_batch("swap 01 and 10", "observedFrequency", batch, sample)

    batch, sample = example("pair")
    witness = sample["witness"][0]
    witness["lower"] = (witness["lower"] + witness["score"]) / 2
    reject_batch("halve witness margin", "witnessUnion", batch, sample)

    batch, sample = example("angles")
    sample["angles"]["S"] = sum(sample["angles"]["values"])
    reject_batch("drop last CHSH minus", "chshScore", batch, sample)

    batch, sample = example("fringe")
    fit = sample["sweep"]
    fit["center"] = sum(row["y"] for row in fit["points"]) / 13
    reject_batch("include 360 degrees in fit", "sweepTerms", batch, sample)

    batch, sample = example("pauli")
    sample["tomography"]["eigen"][0] = 0
    reject_batch("clip negative eigenvalue", "tomographyEigen", batch, sample)

    batch, sample = example("held")
    last = sample["adjusted"][-1]
    last["solution"] = last["target"]
    reject_batch("use target as corrected estimate", "heldSolution", batch, sample)

    bad = deepcopy(result["tasks"][6])
    bad["fidelity"] = 1
    reject("accept CNOT by truth table", "taskFidelity",
           lambda c: check_grade(c, 3, operator(bad["gates"]), len(bad["gates"]), bad))

    observed = {"bases": result["bases"], "challenges": deepcopy(result["challenges"])}
    model = observed["challenges"][0]
    entry = next(e for e in model["table"] if e["basis"] == "ZZ")
    entry["batchInformation"] = model["shots"] * entry["information"]
    reject("multiply single gain by shots", "priorRoundInformation",
           lambda c: check_blind(c, observed))
    return caught


def verify():
    """Print JSON to stdout. There are no writes, cloud sessions or training examples."""
    if not __debug__:
        raise RuntimeError("Assertions are required. Run without -O.")
    archive = json.loads((ROOT / "src/content/bench.json").read_bytes())
    canonical = json.dumps(archive, sort_keys=True, separators=(",", ":")).encode()
    assert hashlib.sha256(canonical).hexdigest() == PIN, "Archive changed. Recheck provenance first."
    assert version("cqlib") == "2.0.0"
    result = json.loads(subprocess.check_output(["node", "tools/bench_observables.mjs"], cwd=ROOT))
    checks = Checks()
    assert result["reference01"] == [0, 1, 0, 0]
    totals = {}
    controls = {}
    device = archive["device"]
    assert archive["version"] == "2.0"
    edges = {tuple(e) for e in device["edges"]}
    assert len(edges) == len(device["edges"]) == 94 and all(0 <= a < b < 66 for a, b in edges)
    assert len(device["gate"]) == len(device["read0"]) == 66
    assert all(0 <= p <= 1 for p in device["read0"])
    assert all(0 <= pct <= 100 for pct in device["gate"])
    cz = device["czPercent"]
    assert 0 <= cz["min"] <= cz["median"] <= cz["max"] <= 100
    collected = datetime.fromisoformat(device["collected"])
    for stamp in (cz["time"], device["gateAt"], device["readAt"]):
        assert datetime.fromisoformat(stamp) <= collected
    names = set()
    summary = defaultdict(dict)
    batches = list(zip(archive["batches"], result["batches"], strict=True))
    for b, values in batches:
        platform = b["backend"]
        pair = b["pair"]
        assert collected <= datetime.fromisoformat(b["submitted"]) <= datetime.fromisoformat(b["received"])
        assert b["calibration"] == "disabled"
        assert b["readout"] == ([[4, 12], [6, 16]] if platform == "tianyan_swn" else None)
        if platform == "tianyan176":
            assert tuple(pair) in edges
            name = "-".join(map(str, pair))
        else:
            assert platform in ("tianyan_sw", "tianyan_swn") and pair == [0, 1]
            name = platform
        assert values["source"] == name and (name, b["stage"]) not in names
        names.add((name, b["stage"]))
        if b["stage"] == "control":
            controls[name] = b
        entry = totals.setdefault(platform, {"batches": 0, "circuits": 0, "shots": 0})
        entry["batches"] += 1
        entry["circuits"] += len(b["entries"])
        entry["shots"] += len(b["entries"]) * b["shots"]
    for b, values in batches:
        check_batch(checks, b, values, controls, summary)
    failed = archive["failed"]
    assert len(failed) == 1 and failed[0]["pair"] == [21, 26] and len(failed[0]["keys"]) == 4
    assert failed[0]["stage"] == "pair" and failed[0]["backend"] == "tianyan176"
    assert "counts" not in failed[0] and "entries" not in failed[0]
    assert ("21-26", "pair") not in names
    assert totals == {
        "tianyan176": {"batches": 20, "circuits": 95, "shots": 45568},
        "tianyan_sw": {"batches": 8, "circuits": 51, "shots": 23552},
        "tianyan_swn": {"batches": 2, "circuits": 10, "shots": 5120},
    }
    generated = check_generated(checks, result)
    blind = check_blind(checks, result)
    metrics = {
        key: {"comparisons": checks.count[key], "maxAbsError": float(f"{checks.errors[key]:.4g}")}
        for key in sorted(checks.count)
    }
    report = {
        "format": "qits.bench.audit.2",
        "scope": "offline, archived counts and deterministic synthetic inputs only",
        "canonicalArchiveSha256": PIN,
        "localLibraries": {"numpy": version("numpy"), "cqlib": version("cqlib")},
        "tolerances": {"numeric": TOL, "simplex": FIT_TOL, "integerCounts": 0,
                       "sdkDumps": "2e-12 + 2.5e-11 per RZ gate"},
        "success": totals, "failedCircuitsWithoutCounts": 4,
        "generated": generated, "blind": blind,
        "negativeControlsRejected": rejection_checks(batches, controls, result),
        "statistics": summary, "comparisons": sum(checks.count.values()), "byQuantity": metrics,
    }
    print(json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2))


if __name__ == "__main__":
    verify()
