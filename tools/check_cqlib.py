"""Optional local cross-check against Cqlib, without a cloud client or credentials."""
from importlib.metadata import version
import json
from pathlib import Path
from math import radians
import subprocess

import numpy as np
from cqlib.ir import qcis
from cqlib.qis.state import Statevector

ROOT = Path(__file__).resolve().parents[1]


def state(ket, angle):
    copy = Statevector.from_state(2, ket.tolist())
    for bit in (0, 1):
        copy.apply_ry(bit, -radians(angle))
    return np.array(copy.probabilities())


def run():
    if not __debug__:
        raise RuntimeError("Run without -O. Assertions are required.")
    assert version("cqlib") == "2.0.0"
    records = json.loads((ROOT / "src/content/runs.json").read_bytes())
    angular = json.loads(subprocess.check_output(
        ["node", "tools/observables.mjs"], cwd=ROOT
    ))["rotations"]
    errors = []
    checks = []
    phases = {}
    for r in records:
        program = r["qcis"]
        circuit = qcis.loads(program)
        assert qcis.dumps(circuit).strip() == program
        lines = program.splitlines()
        labels = [f"Q{x.index}" for x in circuit.qubits]
        assert lines[-2:] == ["M " + q for q in labels]
        assert circuit.num_qubits == 2
        # The SDK uses active wire positions in the state vector, even for Q1/Q7.
        preparation = qcis.loads("\n".join(lines[:-2]))
        sv = Statevector.from_circuit(preparation)
        ket = np.array(sv.data)
        if r["program"] == "flip":
            wanted = np.array([0, 1, 0, 0])
            expected = "01"
        else:
            sign = 1 if r["backend"] == "tianyan_s" else -1
            wanted = np.array([1, 0, 0, sign]) / np.sqrt(2)
            expected = "Phi+" if sign == 1 else "Phi-"
            phases[r["backend"]] = ket
        # A global phase is irrelevant, so compare projectors.
        diff = np.max(np.abs(np.outer(ket, ket.conj()) - np.outer(wanted, wanted)))
        assert diff < 1e-12
        errors.append(float(diff))
        checks.append({"id": r["id"], "wires": labels, "ideal": expected})
    zero = np.array([1, 0, 0, 0], dtype=complex)
    both = np.array([0, 0, 0, 1], dtype=complex)
    for angle in range(91):
        results = {
            "A": state(phases["tianyan_sw"], angle),
            "B": state(phases["tianyan_s"], angle),
            "C": (state(zero, angle) + state(both, angle)) / 2,
        }
        for k, values in results.items():
            diff = np.max(np.abs(values - angular[k][angle]))
            assert diff < 1e-12
            errors.append(float(diff))
    print(json.dumps({
        "purpose": "offline, ideal amplitudes only; no remote jobs or noise replay",
        "cqlib": version("cqlib"), "numpy": version("numpy"),
        "roundTrips": len(checks), "targets": checks,
        "angularDistributions": 273, "maxAbsError": max(errors)
    }, indent=2))


if __name__ == "__main__":
    run()
