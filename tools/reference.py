"""Independent matrix and sampling checks. Needs only Python 3.12 and Node 24."""
from __future__ import annotations
import hashlib
import json
import math
import subprocess
from pathlib import Path
from statistics import NormalDist

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "src/content/runs.json"
PIN = "20c2314439b63c4d7bde07f9e1ec495a4db0425993f0b717d603b7f0526b4da3"
s = math.sqrt(0.5)
I = [[1, 0], [0, 1]]
OPS = {
    "X": [[0, 1], [1, 0]],
    "H": [[s, s], [s, -s]],
    "Y2P": [[s, -s], [s, s]],
    "Y2M": [[s, s], [-s, s]],
    "CZ": [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, -1]],
    "CX": [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0]],
}
ZERO = [1, 0, 0, 0]
ONE = [0, 0, 0, 1]


def kron(a, b):
    return [[e * f for e in u for f in v] for u in a for v in b]


def apply(matrix, state):
    return [sum(a * b for a, b in zip(row, state, strict=True)) for row in matrix]


def prepare(qcis, omit=False):
    # Internal order is logical a,b. At readout a is on the right.
    lines = qcis.splitlines()
    a, b = [line.split()[1] for line in lines[-2:]]
    state = ZERO
    for line in lines[:-2]:
        gate, *args = line.split()
        if omit and gate == "CZ":
            continue
        if len(args) == 1:
            assert args[0] in (a, b)
            op = kron(OPS[gate], I) if args == [a] else kron(I, OPS[gate])
        else:
            assert args == [a, b]
            op = OPS[gate]
        state = apply(op, state)
    return state


def measure(ensemble, a, b):
    out = [0.0] * 4
    for weight, ket in ensemble:
        amplitudes = apply(kron(a, b), ket)
        for dest, src in enumerate([0, 2, 1, 3]):
            out[dest] += weight * abs(amplitudes[src]) ** 2
    return out


def reset_b(ket):
    # Kraus operators for a reset channel. Keep both unnormalized branches.
    return [(1, apply(kron(I, m), ket)) for m in ([[1, 0], [0, 0]], [[0, 1], [0, 0]])]


def run():
    if not __debug__:
        raise RuntimeError("Run without -O. Assertions are required.")
    assert hashlib.sha256(ARCHIVE.read_bytes()).hexdigest() == PIN
    records = json.loads(ARCHIVE.read_bytes())
    observed = json.loads(subprocess.check_output(["node", "tools/observables.mjs"], cwd=ROOT))
    errors = []

    def check(a, b):
        residual = max(abs(p - q) for p, q in zip(a, b, strict=True))
        assert residual < 1e-12, (a, b, residual)
        errors.append(residual)

    for r in records:
        assert sum(r["counts"]) == r["shots"] == 128
        psi = prepare(r["qcis"])
        if r["program"] == "flip":
            check(measure([(1, psi)], I, I), [0, 1, 0, 0])
        else:
            check(psi, [s, 0, 0, s if r["backend"] == "tianyan_s" else -s])
    pairs = {r["backend"]: r for r in records if r["program"] == "pair"}
    ensembles = {
        "A": [(1, prepare(pairs["tianyan_sw"]["qcis"]))],
        "B": [(1, prepare(pairs["tianyan_s"]["qcis"]))],
        "C": [(0.5, ZERO), (0.5, ONE)],
    }
    for angle in range(91):
        t = math.radians(angle) / 2
        rot = [[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]]
        for name, states in ensembles.items():
            check(measure(states, rot, rot), observed["rotations"][name][angle])
    h = OPS["H"]
    modes = {"Z": I, "X": h}
    raw = pairs["tianyan176"]["qcis"]
    for setting in ("ZZ", "ZX", "XZ", "XX"):
        b, a = (modes[c] for c in setting)
        check(measure([(1, prepare(raw, omit=True))], a, b), observed["probes"][setting]["omit"])
        check(measure(reset_b(prepare(raw)), a, b), observed["probes"][setting]["reset"])
    # Transfer item. The expected values are independent of counts in the archive.
    psi_plus = [(1, [0, s, s, 0])]
    classical = [(0.5, [0, 1, 0, 0]), (0.5, [0, 0, 1, 0])]
    for states in [psi_plus, classical]:
        check(measure(states, I, I), [0, 0.5, 0.5, 0])
    check(measure(psi_plus, h, h), [0.5, 0, 0, 0.5])
    check(measure(classical, h, h), [0.25] * 4)
    # Find the Wilson endpoints by inverting the score test, without its closed form.
    z = NormalDist().inv_cdf(0.975)
    counts = pairs["tianyan176"]["counts"]
    n, k = sum(counts), counts[0] + counts[3]
    assert counts == [48, 66, 8, 6] and (k, n) == (54, 128)
    ends = []
    for outside in [0.0, 1.0]:
        inside = k / n
        for _ in range(80):
            x = (outside + inside) / 2
            if (k - n * x) ** 2 > z * z * n * x * (1 - x):
                outside = x
            else:
                inside = x
        ends.append(inside)
    for key in ("hardware", "swapped"):
        item = observed[key]
        assert item["same"] == k and item["rate"] == k / n
        check(item["interval"], ends)
        check([item["margins"]["left"], item["margins"]["right"]],
              [14, 72] if key == "hardware" else [72, 14])
    # Distance as the largest probability gap over all possible events.
    for name, freq in [("tvTarget", [64, 0, 0, 64]), ("tvOmit", [64, 64, 0, 0]), ("tvReset", [64, 64, 0, 0])]:
        tv = max(abs(sum((counts[i] - freq[i]) for i in range(4) if mask & (1 << i))) for mask in range(16)) / n
        check([observed["hardware"][name]], [tv])
    # Directly enumerate the joint law, without folding the binomial in the UI.
    masses = [0] * 129
    for i in range(129):
        for j in range(129):
            masses[abs(i - j)] += math.comb(128, i) * math.comb(128, j)
    for d in range(129):
        exact = sum(masses[d:]) / (2 ** 256)
        assert math.isclose(observed["sampling"][d], exact, rel_tol=1e-12)
        check([observed["sampling"][d]], [exact])
    print(json.dumps(dict(archive=PIN, circuits=len(records), angleDistributions=273,
                          faultDistributions=8, transferDistributions=4, wilson=ends,
                          samplingThresholds=129, tailAt9=observed["sampling"][9],
                          comparisons=len(errors), maxAbsError=max(errors)), indent=2))


if __name__ == "__main__":
    run()
