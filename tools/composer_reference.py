"""Independent, local matrix audit of the composer and all four compiler routes."""
from __future__ import annotations

import json
import math
import os
import subprocess
import sys
from collections import Counter, defaultdict
from importlib.metadata import version
from pathlib import Path

# Optional packages are installed into private project directories by the runner.
for key in ("QITS_COMPILER_LIB", "QITS_CLOUD_LIB"):
    if os.environ.get(key):
        sys.path.insert(0, os.environ[key])

import numpy as np
from cqlib.ir import qasm2 as cqasm, qcis
from qiskit import qasm2
from qiskit.quantum_info import Operator

ROOT = Path(__file__).resolve().parents[1]
GATES = "H X Y Z S SDG T TDG RX RY RZ SX SXDG CX CZ SWAP CP".split()
FAMILIES = ("direct", "cqlib", "enhanced", "qiskit")
PAIRS = {"CX", "CZ", "SWAP", "CP"}
NATIVE = {"X2P", "X2M", "Y2P", "Y2M", "RZ", "CZ"}
I = np.eye(2)
X = np.array([[0, 1], [1, 0]], complex)
Y = np.array([[0, -1j], [1j, 0]])
Z = np.diag([1, -1])
P = dict(X=X, Y=Y, Z=Z)
H = (X + Z) / math.sqrt(2)
SX = ((1 + 1j) * I + (1 - 1j) * X) / 2
FIXED = dict(
    H=H, SX=SX, SXDG=SX.conj().T, **P,
    S=np.diag([1, 1j]), SDG=np.diag([1, -1j]),
    T=np.diag([1, np.exp(1j * math.pi / 4)]), TDG=np.diag([1, np.exp(-1j * math.pi / 4)]),
    CX=np.eye(4)[:, [0, 1, 3, 2]], SWAP=np.eye(4)[:, [0, 2, 1, 3]], CZ=np.diag([1, 1, 1, -1]),
)
TOL = 2e-10
QCIS_TOL = 3e-8
LIMIT = 320


class Checks:
    def __init__(self):
        self.here = "start"
        self.count = Counter()
        self.error = defaultdict(float)

    def match(self, name, actual, expected, tol=TOL):
        a, b = np.asarray(actual), np.asarray(expected)
        assert a.shape == b.shape, (self.here, name, a.shape, b.shape)
        err = float(np.max(np.abs(a - b)))
        assert math.isfinite(err) and err <= tol, (self.here, name, err, tol)
        self.count[name] += 1
        self.error[name] = max(self.error[name], err)
        return err

    def unitary(self, name, actual, ref, tol=TOL):
        # One common phase for the whole matrix, independently of the first column.
        factor = np.exp(1j * np.angle(np.vdot(ref, actual)))
        return self.match(name, actual, factor * ref, tol)

    def summary(self):
        return {k: {"comparisons": self.count[k], "maxAbsError": float(f"{self.error[k]:.5g}")}
                for k in sorted(self.count)}


def matrix(op, theta):
    if op in FIXED:
        return FIXED[op]
    if op == "CP":
        return np.diag([1, 1, 1, np.exp(1j * theta)])
    assert op in ("RX", "RY", "RZ")
    return I * np.cos(theta / 2) - 1j * P[op[1]] * np.sin(theta / 2)


def act(u, m, wires, n):
    """Move the chosen axes to the front, left-multiply, restore tensor order."""
    front = [n - 1 - q for q in wires]
    order = front + [i for i in range(n + 1) if i not in front]
    tensor = u.reshape((2,) * n + (2**n,)).transpose(order)
    y = m @ tensor.reshape(len(m), -1)
    return y.reshape(tensor.shape).transpose(np.argsort(order)).reshape(u.shape)


def logical(score, steps=None, preview=False):
    n = score["n"]
    u = np.eye(2**n, dtype=complex)
    for e in sorted(score["notes"], key=lambda op: op["at"]):
        if steps is not None and e["at"] >= steps:
            continue
        wires = [e["q"]]
        if e["op"] in PAIRS:
            if preview and e["to"] < 0:
                continue
            assert e["to"] >= 0
            wires.append(e["to"])
        u = act(u, matrix(e["op"], math.radians(e["deg"])), wires, n)
    return u


def kron_all(mats):
    result = np.ones((1, 1))
    for m in reversed(mats):
        result = np.kron(result, m)
    return result


def readout(axes):
    rotations = {"Z": I, "X": matrix("RY", -math.pi / 2), "Y": matrix("RX", math.pi / 2)}
    return kron_all([rotations[q] for q in axes])


def project(state, axes):
    # Each row is a measurement bra. Its phase is irrelevant for probabilities.
    bases = {"Z": I, "X": H, "Y": H @ FIXED["SDG"]}
    return abs(kron_all([bases[a] for a in axes]) @ state)**2


def bloch(v, n, q):
    t = np.moveaxis(v.reshape((2,) * n), n - 1 - q, 0).reshape(2, -1)
    rho = t @ t.conj().T
    return [np.trace(rho @ a).real for a in (X, Y, Z)]


def as_complex(x):
    a = np.asarray(x)
    return a[..., ::2] + 1j * a[..., 1::2]


def draw(probs, shots, seed):
    # Unsigned arithmetic and a CDF search, without calling the JS sampler.
    mask = 0xffffffff
    u = []
    for _ in range(shots):
        seed = (seed + 0x6D2B79F5) & mask
        z = ((seed ^ (seed >> 15)) * (seed | 1)) & mask
        z ^= (z + (z ^ (z >> 7)) * (z | 61)) & mask
        u.append(((z ^ (z >> 14)) & mask) / 2**32)
    indices = np.searchsorted(np.cumsum(probs)[:-1], u, side="right")
    return np.bincount(indices, minlength=len(probs))


def moments(ops, n):
    """Longest dependency path, ignoring blank beats and connector graphics."""
    free = [0] * n
    for wires in ops:
        end = 1 + max(free[q] for q in wires)
        for q in wires:
            free[q] = end
    return max(free)


def counts(s):
    ops = [[e["q"], e["to"]] if e["op"] in PAIRS else [e["q"]]
           for e in sorted(s["notes"], key=lambda t: t["at"])]
    return {"total": len(ops), "two": sum(len(t) == 2 for t in ops), "depth": moments(ops, s["n"]),
            "beats": max((e["at"] + 1 for e in s["notes"]), default=0)}


def check_score(c, row, stats):
    s = row["s"]
    n, axes = s["n"], s["axes"]
    u = logical(s)
    v = readout(axes) @ u
    c.match("stateColumns", as_complex(row["states"]).T, u)
    c.match("readoutColumns", as_complex(row["readings"]).T, v)
    c.match("midpoint", as_complex(row["mid"]), logical(s, s["steps"] // 2)[:, 0])
    c.match("bloch", row["bloch"], [bloch(u[:, 0], n, i) for i in range(n)])
    probs = project(u[:, 0], axes)
    entries = row["entries"]
    assert [x["name"] for x in entries] == [f"{i:0{n}b}" for i in range(2**n)]
    c.match("born", [x["p"] for x in entries], probs)
    phasors = np.exp(1j * np.radians([x["phase"] for x in entries]))
    active = np.abs(v[:, 0]) > 1e-7
    c.match("componentPhase", phasors[active], np.exp(1j * np.angle(v[active, 0])), 2e-8)
    a, b = np.array(row["noise"]) / 100
    noisy = kron_all([np.array([[1 - a, b], [a, 1 - b]])] * n) @ probs
    c.match("independentReadout", row["noisy"], noisy)
    c.match("seededShots", row["bins"], draw(noisy, row["shots"], row["seed"]), 0)
    assert row["shots"] == sum(row["bins"]) == 512

    simplified = row["simplified"]
    assert s["n"] == simplified["n"] and axes == simplified["axes"]
    assert counts(s) == row["originalCounts"] and counts(simplified) == row["simplifiedCounts"]
    simpler = logical(simplified)
    c.unitary("simplified", simpler, u)
    c.match("processOverlap", row["simplifyOverlap"], abs(np.vdot(u, simpler) / len(u))**2)
    dropped = len(s["notes"]) - len(simplified["notes"])
    assert dropped >= 0
    stats["smallerScores"] += int(dropped > 0)
    stats["removedGates"] += dropped
    stats["inputColumns"] += 2**n
    stats["matrixEntries"] += 4**n
    assert row["textBack"] == s
    c.match("editorRoundTrip", logical(row["textBack"]), u)

    bare, measured = row["plain"], row["measured"]
    body = "\n".join(line.split("//")[0] for line in measured.splitlines()).strip()
    assert "measure" not in bare and body.endswith("measure q -> c;")
    assert f"creg c[{n}];" in measured
    assert cqasm.loads(measured).num_qubits == n
    q = qasm2.loads(measured)
    assert q.num_qubits == n and q.num_clbits == n
    measurements = [i for i in q.data if i.operation.name == "measure"]
    assert [(q.find_bit(i.qubits[0]).index, q.find_bit(i.clbits[0]).index)
            for i in measurements] == [(i, i) for i in range(n)]
    c.unitary("qasmCqlib", cqasm.loads(bare).to_matrix(list(range(n))), v)
    c.unitary("qasmQiskit", Operator(q.remove_final_measurements(inplace=False)).data, v)
    back = row["qasmBack"]
    assert back == s
    c.unitary("qasmEditor", readout(back["axes"]) @ logical(back), v, 2e-8)
    return v


def permutation(logical_to_position):
    # Make a raw lookup index from bit strings, independently of the product's masks.
    n = len(logical_to_position)
    out = []
    for i in range(2**n):
        logical_bits = f"{i:0{n}b}"[::-1]
        physical_bits = ["?"] * n
        for p, bit in zip(logical_to_position, logical_bits, strict=True):
            physical_bits[p] = bit
        out.append(int("".join(reversed(physical_bits)), 2))
    return out


def check_native(c, result, path, v, stats):
    engine = result["engine"]
    n = len(path)
    layout = result["layout"]
    wires = list(range(n))
    assert sorted(layout) == wires
    assert result["outputs"] == [path[i] for i in layout]
    output_order = [sorted(path).index(path[q]) for q in layout]
    c.match("physicalReadback", result["logical"], [3*i + 1 for i in permutation(output_order)], 0)
    full = result["qcis"]
    assert qcis.loads(full).num_qubits == n
    lines = full.splitlines()
    assert lines[-n:] == [f"M Q{q}" for q in sorted(path)]
    gates = result["gates"]
    assert len(gates) == result["size"] == len(lines) - n
    used = []
    for (op, index, x), line in zip(gates, lines[:-n], strict=True):
        assert op in NATIVE and 0 <= index < n
        terms = line.split()
        assert terms[:2] == [op, f"Q{path[index]}"]
        if op == "CZ":
            assert abs(index - x) == 1 and 0 <= x < n
            assert terms[2:] == [f"Q{path[x]}"]
            used.append([index, x])
        else:
            used.append([index])
            if op == "RZ":
                assert len(terms) == 3 and math.isfinite(x) and abs(x) <= math.tau + 1e-10
                assert abs(float(terms[2]) - x) <= 1e-15
            else:
                assert len(terms) == 2 and x == 0
    assert sorted({q for group in used for q in group}) == wires
    assert moments(used, n) == result["depth"]
    assert sum(len(g) == 2 for g in used) == result["cz"]
    assert 0 <= result["error"] <= QCIS_TOL
    # Load exactly the emitted decimal text. Remove only the terminal M rows.
    physical = qcis.loads("\n".join(lines[:-n])).to_matrix(path)
    recovered = physical[permutation(layout)]
    c.unitary("qcis_" + engine, recovered, v, QCIS_TOL)
    for key in ("size", "depth", "cz"):
        stats[key] += result[key]
    stats["programs"] += 1
    stats["nonIdentityLayouts"] += int(layout != wires)
    stats["aboveLimit"] += int(len(gates) > LIMIT)
    if layout != wires:
        wrong = np.exp(1j * np.angle(np.vdot(v, physical)))
        stats["wouldFailWithoutLayout"] += int(np.max(abs(physical - wrong * v)) > QCIS_TOL)


def check_drafts(c, inputs):
    expected = [[1], [2], [3, 3], [1], [1] * 64]
    total = 0
    for j, (row, targets) in enumerate(zip(inputs, expected, strict=True)):
        c.here = ("repair", j)
        old, new = row["source"], row["fixed"]
        assert old == row["parsed"] and row["legal"] is True
        assert new["n"] == max(2, old["n"])
        assert new["axes"] == old["axes"] + ["Z"] * (new["n"] - old["n"])
        assert row["changes"] == len(targets) + int(old["n"] == 1)
        original = Counter()
        it = iter(targets)
        for t in old["notes"]:
            dst = next(it) if t["op"] in PAIRS and t["to"] < 0 else t["to"]
            original[t["op"], t["q"], dst, t["deg"]] += 1
        assert next(it, None) is None
        assert original == Counter((t["op"], t["q"], t["to"], t["deg"]) for t in new["notes"])
        occupied = set()
        for note in new["notes"]:
            q, other, step = note["q"], note["to"], note["at"]
            assert 0 <= step < new["steps"] <= 64
            other = other if other >= 0 else q
            for i in range(min(q, other), max(q, other) + 1):
                assert (i, step) not in occupied
                occupied.add((i, step))
        c.match("draftPreview", as_complex(row["preview"]), logical(old, preview=True)[:, 0])
        c.match("draftRepaired", as_complex(row["repaired"]), logical(new)[:, 0])
        total += len(targets)
    return {"scores": len(inputs), "connectionsCompleted": total}


def check_phase(c, examples):
    decisions = []
    bits_match = []
    scores = []
    for j, record in enumerate(examples):
        c.here = ("counterexample", j)
        u, v = map(logical, [record["a"], record["b"]])
        overlap = abs(np.vdot(u, v) / len(u))**2
        c.match("counterexampleOverlap", record["overlap"], overlap)
        scores.append(round(float(overlap), 10))
        decisions.append(record["accepted"])
        bits_match.append(bool(np.allclose(abs(u)**2, abs(v)**2, atol=TOL)))
    assert bits_match == [True, True, False, True, True]
    assert decisions == [False, False, False, True, False]
    return {"candidate": ["Z", "wrong CX signs", "SWAP", "RZ(360)", "CP(90)"],
            "idealProbabilitiesMatch": bits_match, "processOverlap": scores, "accepted": decisions}


def check_long_exports(c, records):
    out = []
    cases = ["22 SWAP", "64 X then X readout", "64 SWAP then six readouts"]
    for r, label, size in zip(records, cases, [66, 65, 198], strict=True):
        c.here = label
        s = r["s"]
        assert r["textBack"] == s
        u = readout(s["axes"]) @ logical(s)
        assert cqasm.loads(r["measured"]).num_qubits == s["n"]
        q = qasm2.loads(r["measured"]).remove_final_measurements(inplace=False)
        assert len(q.data) == size
        c.unitary("longQasmQiskit", Operator(q).data, u)
        c.unitary("longQasmCqlib", cqasm.loads(r["plain"]).to_matrix(list(range(s["n"]))), u)
        back = r["back"]
        assert back == s
        c.unitary("longEditor", readout(back["axes"]) @ logical(back), u, 2e-8)
        out.append({"case": label, "exportedOperations": size,
                    "editorReimport": True, "scoreTextReimport": True})
    return out


def verify():
    if not __debug__:
        raise RuntimeError("Run without -O. Checks require assertions.")
    os.environ.setdefault("QITS_CLOUD_PYTHON", sys.executable)
    observed = json.loads(subprocess.check_output(
        ["node", "tools/composer_observables.mjs"], cwd=ROOT, timeout=240))
    c = Checks()
    archive = json.loads((ROOT / "src/content/bench.json").read_bytes())
    edges = {tuple(sorted(pair)) for pair in archive["device"]["edges"]}
    stats, by_engine, winners = Counter(), defaultdict(Counter), defaultdict(Counter)
    widths, gates = Counter(), Counter()
    examples = {}
    for row in observed["items"]:
        name, s = row["id"], row["s"]
        c.here = name
        widths[s["n"]] += 1
        gates.update(e["op"] for e in s["notes"])
        path = row["path"]
        assert len(path) == len(set(path)) == s["n"]
        assert all(tuple(sorted(edge)) in edges for edge in zip(path, path[1:]))
        v = check_score(c, row, stats)
        programs = row["programs"]
        assert sorted(r["engine"] for r in programs) == sorted(FAMILIES), name
        for r in programs:
            c.here = (name, r["engine"])
            check_native(c, r, path, v, by_engine[r["engine"]])
        for preference in ["cz", "gates", "depth"]:
            key = "size" if preference == "gates" else preference
            ranked = sorted(programs, key=lambda r: (
                r["size"] > LIMIT, r[key], r["cz"], r["depth"], r["size"], r["engine"]))
            assert row["order"][preference] == [r["engine"] for r in ranked]
            winners[preference][ranked[0]["engine"]] += 1
            if preference == "cz":
                assert programs == ranked
        if name in ("2/SWAP", "6/CX", "6/limit64"):
            examples[name] = {"path": path, "byEngine": {p["engine"]: {
                k: p[k] for k in ("size", "depth", "cz", "layout", "outputs")} for p in programs}}
    assert widths == {1: 19, 2: 29, 3: 29, 4: 29, 5: 29, 6: 30}
    assert sorted(gates) == sorted(GATES)
    assert all(v["nonIdentityLayouts"] > 0 for v in by_engine.values())
    assert all(v["nonIdentityLayouts"] == v["wouldFailWithoutLayout"] for v in by_engine.values())
    assert by_engine["direct"]["aboveLimit"] > 0
    return {
        "format": "qits.composer.physics.1",
        "scope": "offline synthetic scores with archived topology, no participants or device runs",
        "versions": {"node": observed["node"], "python": sys.version.split()[0],
                     "numpy": version("numpy"),
                     "cqlib": version("cqlib"), "qiskit": version("qiskit")},
        "absoluteTolerance": {"numeric": TOL, "qcis": QCIS_TOL, "counts": 0,
                              "qasmReimportAndNonzeroPhase": 2e-8},
        "scores": len(observed["items"]), "byWidth": widths,
        "symbols": dict(sorted(gates.items())), "statistics": stats,
        "drafts": check_drafts(c, observed["drafts"]),
        "phaseChecks": check_phase(c, observed["negative"]),
        "expandedExports": check_long_exports(c, observed["expanded"]),
        "nativePrograms": sum(v["programs"] for v in by_engine.values()),
        "byEngine": {e: dict(sorted(by_engine[e].items())) for e in FAMILIES},
        "firstRankByObjective": winners, "examples": examples,
        "comparisons": sum(c.count.values()), "byQuantity": c.summary(),
    }


if __name__ == "__main__":
    print(json.dumps(verify(), ensure_ascii=False, indent=2, allow_nan=False))
