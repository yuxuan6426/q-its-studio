"""Compile validated, server-generated operations. No provider or credentials here.

The compact indices are physical positions on a chain. Input positions are
fixed. The returned logical-to-physical output layout is part of the result.
"""
from __future__ import annotations

import json
import math
import sys

from cqlib import Device, Layout, compile_circuit
from cqlib.compile import CompileTarget
from cqlib.ir import qasm2

BASIS = ("X2P", "X2M", "Y2P", "Y2M", "RZ", "CZ")
GATES = ("H", "X", "Y", "Z", "S", "SDG", "T", "TDG", "SX", "SXDG", "RX", "RY",
         "RZ", "CX", "CZ", "SWAP", "CP")
PAIRS = ("CX", "CZ", "SWAP", "CP")
ANGLES = ("RX", "RY", "RZ", "CP")
SEED = 23


def ensure(ok):
    if not ok:
        raise ValueError("invalid compiler input")


def decode(job):
    ensure(type(job) is dict and set(job) == {"n", "actions"})
    n, actions = job["n"], job["actions"]
    ensure(type(n) is int and 1 <= n <= 6)
    ensure(type(actions) is list and len(actions) <= 64 + n)
    lines = ["OPENQASM 2.0;", 'include "qelib1.inc";', f"qreg q[{n}];"]
    for record in actions:
        ensure(type(record) is list and len(record) == 4)
        op, q, t, angle = record
        ensure(op in GATES and type(q) is int and 0 <= q < n and type(t) is int)
        ensure((0 <= t < n and t != q) if op in PAIRS else t == -1)
        ensure(type(angle) in (int, float) and math.isfinite(angle) and abs(angle) <= 720)
        ensure(op in ANGLES or angle == 0)
        gate = "cu1" if op == "CP" else op.lower()
        if op in ANGLES:
            gate += f"({math.radians(angle):.16f})"
        if op in ("SX", "SXDG"):
            gate = "rx(pi/2)" if op == "SX" else "rx(-pi/2)"
        lines.append(f"{gate} q[{q}]" + (f",q[{t}]" if t >= 0 else "") + ";")
    return n, actions, "\n".join(lines)


def complete(engine, n, gates, layout):
    ensure(sorted(layout) == list(range(n)))
    active = set()
    for op, q, x in gates:
        ensure(op in BASIS and 0 <= q < n)
        active.add(q)
        if op == "CZ":
            ensure(abs(x-q) == 1 and 0 <= x < n)
            active.add(x)
        if op == "RZ":
            ensure(math.isfinite(x) and abs(x) <= math.tau + 1e-10)
    # Some compilers remove whole idle lines or absorb SWAP into the final
    # permutation. Both still need a measured physical wire on Tianyan.
    for q in sorted(set(range(n))-active):
        gates.extend([["Y2P", q, 0], ["Y2M", q, 0]])
    return dict(engine=engine, gates=gates, layout=layout)


def cqlib_program(n, text, mode):
    qc = qasm2.loads(text)
    device = Device.bidirectional_line("path", n)
    placement = Layout.from_pairs([(i, i) for i in range(n)], n)
    target = CompileTarget.topology_basis(device, list(BASIS), initial_layout=placement, seed=SEED)
    result = compile_circuit(qc, target=target, mode=mode)
    md = result.device_metadata
    ensure(all(md.initial_layout.get_physical(i).index == i for i in range(n)))
    layout = [md.final_layout.get_physical(i).index for i in range(n)]
    gates = []
    for g in result.circuit.operations:
        op, q = g.name, g.qubits[0].index
        value = g.qubits[1].index if op == "CZ" else 0
        if op == "RZ":
            value = math.remainder(float(g.params[0]), math.tau)
        gates.append([op, q, value])
    return complete("enhanced" if mode == "enhanced" else "cqlib", n, gates, layout)


def qiskit_program(n, actions):
    from qiskit import QuantumCircuit, transpile
    from qiskit.transpiler import CouplingMap

    qc = QuantumCircuit(n)
    for op, q, t, angle in actions:
        params = ([math.radians(angle)] if op in ANGLES else []) + [q] + ([t] if op in PAIRS else [])
        getattr(qc, op.lower())(*params)
    order = list(range(n))
    result = transpile(qc, basis_gates=["rz", "sx", "x", "cz"], optimization_level=3,
                       coupling_map=CouplingMap.from_line(n) if n > 1 else None,
                       initial_layout=order if n > 1 else None, seed_transpiler=SEED,
                       num_processes=1)
    layout = result.layout.final_index_layout() if result.layout else order
    gates = []
    for item in result.data:
        name = item.operation.name
        wires = [result.find_bit(q).index for q in item.qubits]
        if name == "cz":
            gates.append(["CZ", *wires])
        elif name in ("sx", "x"):
            gates.extend([["X2P", wires[0], 0]] * (1 if name == "sx" else 2))
        elif name == "rz":
            gates.append(["RZ", wires[0], math.remainder(float(item.operation.params[0]), math.tau)])
        else:
            raise ValueError("unsupported native operation")
    return complete("qiskit", n, gates, layout)


def state_preparation(sketch):
    """Local alternative to the offline uniform rotation family."""
    from qiskit import QuantumCircuit, transpile
    from qiskit.circuit.library import StatePreparation
    import cmath

    ensure(type(sketch) is dict and set(sketch) == {"n", "weights", "phases"})
    n, weights, phases = sketch["n"], sketch["weights"], sketch["phases"]
    ensure(type(n) is int and 1 <= n <= 6)
    ensure(type(weights) is list and type(phases) is list and len(weights) == len(phases) == 2**n)
    ensure(all(type(w) in (float, int) and 0 <= w <= 1e6 for w in weights) and sum(weights) > 0)
    ensure(all(type(p) in (float, int) and abs(p) <= 360 for p in phases))
    total = sum(weights)
    vector = [cmath.rect(math.sqrt(w / total), math.radians(p))
              for w, p in zip(weights, phases)]
    circuit = QuantumCircuit(n)
    circuit.append(StatePreparation(vector), range(n))
    result = transpile(circuit, basis_gates=["ry", "rz", "cx", "x", "h", "z"],
                       optimization_level=2, seed_transpiler=SEED, num_processes=1)
    if len(result.data) > 64:
        return []
    ops = []
    for slot, item in enumerate(result.data):
        op = item.operation.name.upper()
        ensure(op in ("RY", "RZ", "CX", "H", "X", "Z"))
        ids = [result.find_bit(q).index for q in item.qubits]
        degrees = math.degrees(math.remainder(float(item.operation.params[0]), math.tau)) if op in ANGLES else 0
        ops.append(dict(op=op, q=ids[0], to=ids[1] if op == "CX" else -1, at=slot, deg=degrees))
    return [dict(n=n, notes=ops, steps=max(8, len(ops)), axes=["Z"]*n)]


def compile_job(job):
    if type(job) is dict and set(job) == {"sketch"}:
        return state_preparation(job["sketch"])
    n, actions, source = decode(job)
    programs = []
    for method in ("normal", "enhanced"):
        try:
            programs.append(cqlib_program(n, source, method))
        except Exception:
            continue
    try:
        programs.append(qiskit_program(n, actions))
    except Exception:
        pass
    return programs


if __name__ == "__main__":
    for line in sys.stdin:
        try:
            if len(line) > 12000:
                break
            print(json.dumps(compile_job(json.loads(line)), allow_nan=False, separators=(",", ":")), flush=True)
        except Exception:
            print("[]", flush=True)
