"""Optional offline cross-check. Run python tests/research_reference.py with NumPy
and Node 24 available. No network, SDK, model, user session or new shots needed.
"""

import json
import platform
import subprocess
from itertools import product
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SEED = 4719
PAULI = {
    "I": np.eye(2),
    "X": np.array([[0, 1], [1, 0]]),
    "Y": np.array([[0, -1j], [1j, 0]]),
    "Z": np.diag([1, -1]),
}
PHI = np.array([1, 0, 0, 1]) / np.sqrt(2)

# Only the system under test uses the TypeScript implementation. Reference inputs
# for the archive, including measurement settings, are independently read below.
NODE = """
import { readFileSync } from 'node:fs'
import {
  fullLine, sim, noisy, getBatch, tomography, spectrum, physicalProjection, pauliTerms,
} from './src/lab/evidence.ts'
import { angleSettings, corrections, conditionalOne } from './src/lab/observables.ts'

const {matrices, angles, weights} = JSON.parse(readFileSync(0, 'utf8'))
const project = rho => ({eigen: spectrum(rho), result: physicalProjection(rho)})
const states = [fullLine, sim].map(id => {
  const linear = tomography(getBatch(id, 'pauli'))
  const terms = linear.rho.map((row,i) => row.map((_,j) => pauliTerms(linear.ev,i,j)))
  return {linear, terms, ...project(linear.rho)}
})
const held = [fullLine, noisy].map(id => {
  const batches = ['control','held'].map(stage => getBatch(id,stage))
  return {
    rates: batches.map(b => [false,true].map(left => conditionalOne(b,left))),
    fits: weights.map(w => corrections(...batches, w).map(({row, ...fit}) => ({key: row.key,...fit}))),
  }
})
console.log(JSON.stringify({
  node: process.version, states, held,
  matrices: matrices.map(project), angles: angles.map(angleSettings),
}))
"""


def probes(rng):
    """Trace-one Hermitian samples, arbitrary scale, PSD ranks, cutoff ties."""
    for _ in range(64):
        z = rng.normal(size=(4, 4)) + 1j * rng.normal(size=(4, 4))
        h = (z + z.conj().T) / 2
        yield h
        yield h + (1 - h.trace()) * np.eye(4) / 4
    for rank in range(1, 5):
        for _ in range(16):
            z = rng.normal(size=(4, rank)) + 1j * rng.normal(size=(4, rank))
            gram = z @ z.conj().T
            yield gram / gram.trace()
    for delta in [0.0, 1e-15, 1e-14, 5e-13, 1e-12, 1e-11, 1e-9, 1e-6]:
        for levels in [
            [-delta, delta, 0.5 - delta, 0.5 + delta],
            [-0.25, 1 / 12 - delta, 1 / 12 + delta, 13 / 12],
            [0.25 - delta] * 2 + [0.25 + delta] * 2,
            [-2, -2, -2 + delta, -2 + delta],
        ]:
            for _ in range(4):
                u, _ = np.linalg.qr(rng.normal(size=(4, 4)) + 1j * rng.normal(size=(4, 4)))
                yield (u * levels) @ u.conj().T


def pairs(a):
    return np.stack([a.real, a.imag], axis=-1)


def project(h):
    """Enforce positivity and unit trace by bisection on the scalar multiplier."""
    levels, u = np.linalg.eigh(h)
    lo, hi = levels.min() - 1, levels.max()
    for _ in range(75):
        mid = (lo + hi) / 2
        if np.maximum(levels - mid, 0).sum() > 1:
            lo = mid
        else:
            hi = mid
    weights = np.maximum(levels - hi, 0)
    return levels, weights, (u * weights) @ u.conj().T


def measured_state(batch):
    """Fit 36 Born probabilities at once instead of averaging marginals."""
    equations, frequencies = [], []
    for entry in batch["entries"]:
        a, b = entry["key"].split(".")[-1]
        for s, t in product((1, -1), repeat=2):
            effect = np.kron(PAULI["I"] + s * PAULI[a], PAULI["I"] + t * PAULI[b]) / 4
            equations.append(effect.T.ravel())
        frequencies.extend(np.array(entry["counts"]) / batch["shots"])
    state, _, rank, _ = np.linalg.lstsq(equations, frequencies, rcond=None)
    if rank != 16 or len(equations) != 36:
        raise AssertionError("Incomplete tomography design")
    return state.reshape((4, 4))


def simplex_fit(matrix, observed):
    """Enumerate the 15 possible supports and solve equality-constrained LS."""
    candidates = []
    for mask in range(1, 16):
        support = [j for j in range(4) if mask & (1 << j)]
        a = matrix[:, support]
        ones = np.ones((len(support), 1))
        kkt = np.block([[a.T @ a, ones], [ones.T, np.zeros((1, 1))]])
        p = np.linalg.solve(kkt, np.r_[a.T @ observed, 1])[:-1]
        if min(p) >= -1e-13:
            fit = np.zeros(4)
            fit[support] = p
            candidates.append(fit)
    return min(candidates, key=lambda x: np.linalg.norm(matrix @ x - observed))


def chsh(angles):
    # Expectation against the two-qubit operator, independent of gate synthesis.
    axes = [np.sin(x) * PAULI["X"] + np.cos(x) * PAULI["Z"] for x in np.deg2rad(angles)]
    terms = np.array([PHI @ np.kron(a, b) @ PHI for a, b in product(axes[:2], axes[2:])])
    return terms, terms @ [1, 1, 1, -1]


errors = {}


def check(label, actual, expected, atol=1e-11):
    a, b = np.asarray(actual), np.asarray(expected)
    if a.shape != b.shape:
        raise AssertionError(f"{label} shape {a.shape} differs from {b.shape}")
    err = float(np.max(np.abs(a - b)))
    if not err <= atol:
        raise AssertionError(f"{label} max error {err} exceeds {atol}\n{a}\nexpected\n{b}")
    errors[label] = max(errors.get(label, 0.0), err)


def check_projection(h, row):
    levels, weights, rho = project(h)
    out = row["result"]
    check("spectrum", row["eigen"], levels)
    check("projected_matrix", out["rho"], pairs(rho))
    check("projected_spectrum", out["eigen"], weights)
    returned = np.array(out["rho"]) @ [1, 1j]
    check("projected_hermiticity", returned, returned.conj().T)
    check("projected_trace", np.trace(returned), 1)
    check("projected_matrix_spectrum", np.linalg.eigvalsh(returned), weights)
    check("frobenius", out["distance"], np.linalg.norm(h - rho))
    check("purity", out["purity"], np.trace(rho @ rho).real)
    check("overlap", out["overlap"], (PHI @ rho @ PHI).real)
    return {
        "raw_min": float(levels.min()),
        "spectrum": weights.tolist(),
        "distance": float(np.linalg.norm(h - rho)),
        "purity": float(np.trace(rho @ rho).real),
        "overlap": float((PHI @ rho @ PHI).real),
    }


def check_tomography(batch, row):
    h = measured_state(batch)
    check("linear_matrix", row["linear"]["rho"], pairs(h))
    operators = {a + b: np.kron(PAULI[a], PAULI[b]) for a, b in product(PAULI, repeat=2)}
    for i, j in product(range(4), repeat=2):
        terms = row["terms"][i][j]
        support = {key for key, op in operators.items() if op[i, j]}
        if len(terms) != 4 or {item["key"] for item in terms} != support:
            raise AssertionError(f"Incorrect support at ({i}, {j})")
        for item in terms:
            op = operators[item["key"]]
            value = np.trace(h @ op).real
            check("pauli_expectation", item["value"], value)
            check("pauli_factor", item["factor"], pairs(op[i, j]), 0)
            check("pauli_contribution", item["contribution"], pairs(op[i, j] * value / 4))
    return check_projection(h, row)


def check_conditional(batch, rates):
    # Prepared and read words are displayed q1 q0. Exclude both Bell probes.
    for bit, item in zip(range(2), rates, strict=True):
        mask = 1 << bit
        rows = [
            e["counts"]
            for e in batch["entries"]
            if e["key"].startswith("ctrl") and int(e["key"][4:6], 2) & mask
        ]
        if len(rows) != 2:
            raise AssertionError("Expected two preparations per wire")
        total = sum(map(sum, rows))
        n = sum(count for counts in rows for j, count in enumerate(counts) if (j & mask) == 0)
        check("rate_counts", [item["n"], item["total"]], [n, total], 0)
        check("rate", item["probability"], n / total, 0)


def check_held(control, held, row, weights):
    for batch, rates in zip([control, held], row["rates"], strict=True):
        check_conditional(batch, rates)
    matrix = np.array([e["counts"] for e in control["entries"]]).T / control["shots"]
    targets = {f"ctrl{i:02b}.ZZ": np.eye(4)[i] for i in range(4)}
    targets["bell.180.ZZ"] = targets["bell.0.XX"] = np.array([0.5, 0, 0, 0.5])
    fits = {}
    for entry, key in zip(held["entries"], targets, strict=True):
        if entry["key"] != key:
            raise AssertionError("Unexpected held circuit order")
        p = np.array(entry["counts"]) / held["shots"]
        fits[key] = p, simplex_fit(matrix, p)
    for w, rows in zip(weights, row["fits"], strict=True):
        for result, key in zip(rows, targets, strict=True):
            if key != result["key"] or not result["converged"]:
                raise AssertionError(f"Unexpected result for {key}")
            p, fit = fits[key]
            mix = p + w * (fit - p)
            target = targets[key]
            # For normalized probability vectors TV is the excess mass.
            tv = [np.maximum(x - target, 0).sum() for x in (p, fit, mix)]
            check("held_target", result["target"], target)
            check("held_raw", result["raw"], p)
            check("held_fit", result["solution"], fit, 2e-9)
            check("held_mix", result["estimate"], mix, 2e-9)
            check("held_tv", [result[k] for k in ("before", "after", "error")], tv, 2e-9)
    return {key: float(np.linalg.norm(x - targets[key], 1) / 2) for key, (_, x) in fits.items()}


def main():
    rng = np.random.default_rng(SEED)
    matrices = list(probes(rng))
    angles = [[45, -45, 0, 90], [-135, 135, 180, -90]] + rng.integers(
        -180, 181, size=(1024, 4)
    ).tolist()
    weights = np.linspace(0, 1, 101).tolist()
    request = {"matrices": pairs(np.array(matrices)).tolist(), "angles": angles, "weights": weights}
    process = subprocess.run(
        ["node", "--input-type=module", "-e", NODE],
        input=json.dumps(request),
        cwd=ROOT,
        encoding="utf-8",
        stdout=subprocess.PIPE,
        check=True,
        timeout=30,
    )
    actual = json.loads(process.stdout)
    for h, row in zip(matrices, actual["matrices"], strict=True):
        check_projection(h, row)
    for settings, row in zip(angles, actual["angles"], strict=True):
        terms, total = chsh(settings)
        check("angle_terms", row["es"], terms)
        check("CHSH", row["sum"], total)

    archive = json.loads((ROOT / "src/content/bench.json").read_text(encoding="utf-8"))
    entries = {
        (b["backend"], b["stage"]): b
        for b in archive["batches"]
        if b["pair"] == [20, 26] or b["backend"] != "tianyan176"
    }
    states = {
        name: check_tomography(entries[name, "pauli"], row)
        for name, row in zip(("tianyan176", "tianyan_sw"), actual["states"], strict=True)
    }
    held = {
        name: check_held(entries[name, "control"], entries[name, "held"], row, weights)
        for name, row in zip(("tianyan176", "tianyan_swn"), actual["held"], strict=True)
    }

    report = {
        "versions": {
            "node": actual["node"],
            "numpy": np.__version__,
            "python": platform.python_version(),
        },
        "seed": SEED,
        "synthetic_hermitian": len(matrices),
        "angle_tuples": len(angles),
        "weighted_distributions": sum(map(len, held.values())) * len(weights),
        "archive_projections": states,
        "archive_full_correction_tv": held,
        "max_abs_error": errors,
    }
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
