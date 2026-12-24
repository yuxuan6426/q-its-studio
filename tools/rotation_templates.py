"""Precompute offline uniformly controlled rotation templates with Qiskit.

Run with the optional compiler dependencies. No account, service, or cloud
connection is needed. Only the outputs of public decomposition APIs are used.
"""
import argparse
import json
import math
from pathlib import Path

from qiskit import QuantumCircuit, __version__
from qiskit.circuit.library import UCRYGate, UCRZGate


def extract(controls, axis):
    # Evaluate the linear transformation on unit vectors. One nonzero angle
    # yields nonzero coefficients in all elementary rotations.
    length = 2 ** controls
    links, signs = [], []
    for column in range(length):
        angles = [float(i == column) for i in range(length)]
        qc = QuantumCircuit(controls + 1)
        qc.append(axis(angles), range(controls + 1))
        circuit = qc.decompose(reps=2)
        assert len(circuit.data) == 2 * length
        for i in range(length):
            turn, link = circuit.data[2*i:2*i + 2]
            assert turn.operation.name == ("ry" if axis == UCRYGate else "rz")
            assert circuit.find_bit(turn.qubits[0]).index == 0
            assert link.operation.name == "cx"
            control, target = [circuit.find_bit(q).index for q in link.qubits]
            assert target == 0 and 1 <= control <= controls
            weight = float(turn.operation.params[0]) * length
            assert math.isclose(abs(weight), 1.0)
            if column == 0:
                links.append(control)
                signs.append("")
            else:
                assert links[i] == control
            signs[i] += "+" if weight > 0 else "-"
    return {"control": links, "sign": signs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--write", action="store_true")
    opts = parser.parse_args()
    templates = []
    for n in range(1, 6):
        template = extract(n, UCRYGate)
        assert template == extract(n, UCRZGate)
        templates.append(template)
    result = {"qiskit": __version__, "templates": templates}
    path = Path(__file__).resolve().parents[1] / "src/content/rotations.json"
    if opts.write:
        path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8", newline="\n")
    assert json.loads(path.read_text(encoding="utf-8")) == result
    print("Qiskit", __version__, "verified control counts 1..5, both axes")


if __name__ == "__main__":
    main()
