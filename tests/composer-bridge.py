"""Offline compiler and score-v1 bridge tests. No installed SDK or account needed."""

from __future__ import annotations

import math
import os
from pathlib import Path
import runpy
import sys
from types import SimpleNamespace as NS
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
TOOLS = HERE.parent / "tools"
BASE = runpy.run_path(str(HERE / "cloud-bridge.py"))
FakeSDK, bit = BASE["FakeSDK"], BASE["bit"]


def request(n, backend="tianyan_sw"):
    return {
        "format": "score-v1", "backend": backend, "pair": list(range(n)),
        "shots": 128, "noise": [4, 12] if backend == "tianyan_swn" else [0, 0],
        "qcis": "\n".join([f"Y2P Q{i}" for i in range(n)] + [f"M Q{i}" for i in range(n)]),
    }


def device(payload):
    sdk = FakeSDK(payload)
    width = len(payload["pair"])
    result = sdk.reports[0]
    result.backend = payload["backend"]
    result.num_qubits = width
    result.counts = {"0"*width: 3, "1"*width: payload["shots"]-3}
    return sdk


def child_device():
    """SDK for the HTTP → child process integration case, no process credentials."""
    if os.environ.get("QITS_CLOUD_KEY") != BASE["CLOUD_KEY"]:
        raise RuntimeError("Expected synthetic credential")
    if any(k.startswith("QITS_") and k != "QITS_CLOUD_KEY" for k in os.environ):
        raise RuntimeError("Unexpected application configuration")
    sdk = device(dict(request(3, "tianyan176"), pair=[13, 20, 26]))
    sdk.edges = [(bit(20), bit(13)), (bit(26), bit(20))]
    sdk.reports[0].counts = {"100": 128}

    def parse(text):
        # X on logical 0, virtual SWAP (0,1). Measurements stay in physical order.
        lines = text.splitlines()
        if lines[:2] != ["X2P Q26", "X2P Q26"] or lines[-3:] != ["M Q13", "M Q20", "M Q26"]:
            raise ValueError("Unexpected physical mapping")

    sdk.parse = parse
    return BASE["modules"](sdk)


def compiler_modules(trace=None):
    """The normal identity is valid for idle scores. Enhanced inserts a bad phase."""
    if trace is not None and any(k.startswith("QITS_") for k in os.environ):
        raise RuntimeError("Compiler inherited unrelated application settings")

    def compile_circuit(text, target, mode):
        if trace is not None:
            with Path(trace).open("a", encoding="utf-8") as stream:
                print(mode, file=stream)
        layout = NS(get_physical=bit)
        ops = [] if mode == "normal" else [NS(name="RZ", qubits=[bit(0)], params=[math.pi])]
        return NS(circuit=NS(operations=ops),
                  device_metadata=NS(initial_layout=layout, final_layout=layout))

    return {
        "cqlib": NS(Device=NS(bidirectional_line=lambda name, n: n),
                    Layout=NS(from_pairs=lambda pairs, n: pairs), compile_circuit=compile_circuit),
        "cqlib.ir": NS(qasm2=NS(loads=lambda source: source)),
        "cqlib.compile": NS(CompileTarget=NS(topology_basis=lambda *args, **kwargs: None)),
        "qiskit": NS(),
    }


class CompilerTests(unittest.TestCase):
    def setUp(self):
        with patch.dict(sys.modules, compiler_modules()):
            self.compiler = runpy.run_path(str(TOOLS / "compile_score.py"))

    def test_angles_and_compact_gate_encoding(self):
        actions = [["SX", 0, -1, 0], ["SXDG", 0, -1, 0],
                   ["CP", 0, 1, 90], ["RY", 1, -1, -720]]
        n, echoed, text = self.compiler["decode"]({"n": 2, "actions": actions})
        self.assertEqual((n, echoed), (2, actions))
        self.assertIn("rx(pi/2) q[0];", text)
        self.assertIn("rx(-pi/2) q[0];", text)
        self.assertIn(f"cu1({math.pi/2:.16f}) q[0],q[1];", text)
        self.assertIn(f"ry({-4*math.pi:.16f}) q[1];", text)
        self.assertNotIn("measure", text)
        self.compiler["decode"]({"n": 6, "actions": [["H", 2, -1, 0]]*70})

    def test_input_shape_and_bounds(self):
        for n in (True, 0, 7, 2.5, "2"):
            with self.assertRaises(ValueError):
                self.compiler["decode"]({"n": n, "actions": []})
        for action in [
            ["X", True, -1, 0], ["X", -1, -1, 0], ["X", 2, -1, 0],
            ["X", 0, 1, 0], ["X", 0, -1, 1], ["CX", 0, -1, 0],
            ["CZ", 0, 0, 0], ["CP", 0, 1, 720.01], ["Y", 1],
            ["RZ", 1, -1, math.inf], ["RZ", 1, -1, math.nan],
            ["H", 0, -1, False], ["other", 0, -1, 0],
        ]:
            with self.subTest(action=action), self.assertRaises(ValueError):
                self.compiler["decode"]({"n": 2, "actions": [action]})
        for job in (None, {}, {"n": 3, "actions": [], "text": "custom input"},
                    {"n": 6, "actions": [["H", 2, -1, 0]]*71}):
            with self.assertRaises(ValueError):
                self.compiler["decode"](job)

    def test_initial_and_final_layout_and_gate_constraints(self):
        finish = self.compiler["complete"]
        result = finish("cqlib", 3, [["CZ", 1, 0]], [2, 0, 1])
        self.assertEqual(result["layout"], [2, 0, 1])
        self.assertEqual(result["gates"][1:], [["Y2P", 2, 0], ["Y2M", 2, 0]])
        for gates, order in [
            ([], [0, 1, 1]), ([["CZ", 0, 2]], [0, 1, 2]),
            ([["RZ", 0, 7]], [0, 1, 2]), ([["X", 1, 0]], [0, 1, 2]),
        ]:
            with self.assertRaises(ValueError):
                finish("cqlib", 3, gates, order)


class ScoreBridgeTests(unittest.TestCase):
    # Execute the same process entry point and redaction assertions as the bench.
    call = BASE["BridgeTests"].call

    def test_ideal_readout_preflight(self):
        check = runpy.run_path(str(TOOLS / 'tianyan_bridge.py'))['check_ideal']
        class State:
            def __init__(self, n):
                assert n == 2
            def apply_circuit(self, text):
                assert text.splitlines() == ['X2P Q0', 'X2P Q0', 'RZ Q1 0']
            def probabilities(self):
                return [0, 1, 0, 0]
        modules = {'cqlib': NS(Statevector=State), 'cqlib.ir': NS(qcis=NS(loads=lambda v: v))}
        with patch.dict(sys.modules, modules):
            text = chr(10).join(['X2P Q0', 'X2P Q0', 'RZ Q1 0', 'M Q0', 'M Q1'])
            check(text, [0,1], [0,1,0,0])
            for wrong in [[0,0,1,0], [1,0], [0, math.nan,0,0], [0,True,0,0]]:
                with self.assertRaises(ValueError):
                    check(text, [0,1], wrong)

    def test_widths_and_sparse_binary_labels(self):
        for n in range(1, 7):
            with self.subTest(n=n):
                payload = request(n)
                sdk = device(payload)
                events, _ = self.call(sdk, payload)
                expected = [3] + [0]*((1 << n)-2) + [125]
                self.assertEqual(events[-1], {"stage": "completed", "counts": expected})
                self.assertIn(("submit", [payload["qcis"]], 128, "disabled", False), sdk.log)

    def test_noise_profile_is_in_physical_order(self):
        payload = request(6, "tianyan_swn")
        sdk = device(payload)
        events, _ = self.call(sdk, payload)
        self.assertEqual(events[-1]["stage"], "completed")
        profile = [(.12, .04), (.16, .06), (.14, .05), (.18, .08), (.15, .07), (.17, .09)]
        self.assertEqual([x for x in sdk.log if x[0] == "noise"],
                         [("noise", rates, [i]) for i, rates in enumerate(profile)])

    def test_current_chip_topology_must_support_every_physical_cz(self):
        payload = dict(request(3, "tianyan176"), pair=[13, 20, 26],
                       qcis="CZ Q26 Q20\nCZ Q20 Q13\nM Q13\nM Q20\nM Q26")
        links = [(bit(20), bit(26)), (bit(13), bit(20))]
        for edges, invalid, outcome in [(links, [], "completed"), (links[:1], [], "device"),
                                        (links[1:], [], "device"), (links, [bit(20)], "device")]:
            sdk = device(payload)
            sdk.edges, sdk.invalid_qubits = edges, invalid
            events, _ = self.call(sdk, payload)
            last = events[-1]
            self.assertEqual(last.get("code", last["stage"]), outcome)
            self.assertEqual("submit" in [row[0] for row in sdk.log], outcome == "completed")

    def test_score_grammar_and_limits(self):
        payload = request(3)
        readout = "\nM Q0\nM Q1\nM Q2"
        full = dict(payload, qcis="RZ Q0 -6.2831853071795862\n"*319 + "CZ Q1 Q2" + readout)
        events, _ = self.call(device(full), full)
        self.assertEqual(events[-1]["stage"], "completed")
        cases = [
            {"format": "unknown"}, {"pair": [1, 0, 2]}, {"pair": [0, 1, 1]},
            {"pair": [0, 2, 3]}, {"pair": [0, True, 2]}, {"pair": []}, {"pair": list(range(7))},
            {"noise": [2, 3]}, {"backend": "tianyan_swn"}, {"backend": "local"},
            {"shots": 127}, {"shots": True}, {"extra": 0},
            {"qcis": "CZ Q1 Q2" + readout}, {"qcis": "RZ Q0 0\n" + full["qcis"]},
            {"qcis": payload["qcis"].replace("M Q0\nM Q1", "M Q1\nM Q0")},
            *[{"qcis": invalid + "\n" + payload["qcis"]} for invalid in [
                "CZ Q0 Q0", "CZ Q0 Q3", "M Q0", "H Q1", "RZ Q0 7",
                "RZ Q1 0.12345678901234567", "RZ Q1 NaN",
            ]],
        ]
        for change in cases:
            sdk = device(payload)
            with self.subTest(change=change):
                events, receipt = self.call(sdk, dict(payload, **change))
                self.assertEqual(events, [{"stage": "failed", "code": "input"}])
                self.assertIsNone(receipt)
                self.assertEqual(sdk.log, [])

    def test_bad_readout_width_or_permutation_never_publishes_counts(self):
        payload = request(6)
        for field, value in [("num_qubits", 5), ("qubits", [bit(i) for i in reversed(range(6))]),
                             ("counts", {"001": 128}), ("counts", {"000001": 127}),
                             ("counts", {"100000": 129, "000000": -1})]:
            sdk = device(payload)
            setattr(sdk.reports[0], field, value)
            events, _ = self.call(sdk, payload)
            self.assertEqual(events[-1], {"stage": "failed", "code": "readout"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
