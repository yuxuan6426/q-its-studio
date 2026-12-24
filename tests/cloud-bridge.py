"""Offline exercises of the Python bridge. No SDK, service or account is used."""
from __future__ import annotations

import contextlib
import io
import json
import os
from pathlib import Path
from types import SimpleNamespace as NS
import runpy
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / "tools" / "tianyan_bridge.py"
CLOUD_KEY = "fixture-cloud-credential"
TASK = "fixture-private-task"
WIRE = "Y2P Q1\nY2P Q7\nCZ Q1 Q7\nY2M Q7\nM Q1\nM Q7"
INPUT = {"backend": "tianyan176", "shots": 128, "pair": [1, 7], "qcis": WIRE, "noise": [0, 0]}
SIM = dict(INPUT, backend="tianyan_sw", pair=[0, 1],
           qcis="Y2P Q0\nY2P Q1\nCZ Q0 Q1\nY2M Q1\nM Q0\nM Q1")


def bit(i):
    return NS(index=i)


def modules(sdk):
    return {
        "cqlib_tianyan": NS(TianyanPlatform=sdk, TianyanNoiseModel=sdk.new_noise,
                            ReadoutNoise=NS(single_qubit=lambda p, q: (p, q))),
        "cqlib": NS(),
        "cqlib.ir": NS(qcis=NS(loads=sdk.parse)),
    }


class FakeSDK:
    """Small in-memory implementation of the exact surface used by the bridge."""

    def __init__(self, req=INPUT):
        self.log = []
        self.reports = [NS(task_id=TASK, shots=req["shots"], status=NS(kind="completed"),
                           num_qubits=2, qubits=[bit(x) for x in req["pair"]],
                           backend=None, counts={"00": 58, "11": 70})]
        self.task_ids = [TASK]
        self.available = True
        self.toll = NS(value="free")
        self.edges = [(bit(1), bit(7))]
        self.invalid_qubits = []
        self.error = ""

    def step(self, event, *args):
        self.log.append((event, *args))
        if self.error == event:
            raise RuntimeError(f"remote {CLOUD_KEY} {TASK}")
        if event == "wait" and self.error == "execution":
            raise RuntimeError(f"Run failure: {TASK}")

    def parse(self, qcis):
        self.step("parse", qcis)

    def login(self, key, **options):
        self.step("login", key == CLOUD_KEY, options)
        return self

    def get_backend(self, name):
        self.step("device", name)
        return self

    def is_available(self):
        return self.available

    def device_config(self):
        return NS(topology=NS(undirected_edges=lambda: self.edges),
                  invalid_qubits=self.invalid_qubits)

    def new_noise(self):
        return NS(add_readout_noise=lambda values, q: self.step("noise", values, q))

    def run(self, sources, shots, calibration_mode, noise):
        self.step("submit", sources, shots, calibration_mode, noise is not None)
        return self

    def wait_raw(self, timeout, poll_interval):
        self.step("wait", timeout, poll_interval)
        return self.reports


class BridgeTests(unittest.TestCase):
    def call(self, sdk, payload=INPUT, existing=False):
        # Run the real CLI entry point against injected in-memory modules.
        # Fixture data and task names cannot leave the test directory.
        with tempfile.TemporaryDirectory(prefix="qits-bridge-") as folder:
            path = Path(folder).resolve() / "task.receipt"
            if existing:
                path.write_text("{}", encoding="utf-8")
            stdout, stderr = io.StringIO(), io.StringIO()
            with (patch.dict(sys.modules, modules(sdk)),
                  patch.object(sys, "argv", [str(BRIDGE), str(path)]),
                  patch.object(sys, "stdin", io.StringIO(json.dumps(payload) + "\n")),
                  patch.object(os, "environ", {"QITS_CLOUD_KEY": CLOUD_KEY}),
                  contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr),
                  self.assertRaises(SystemExit) as status):
                runpy.run_path(str(BRIDGE), run_name="__main__")
            self.assertEqual(stderr.getvalue(), "")
            for private in [CLOUD_KEY, TASK]:
                self.assertNotIn(private, stdout.getvalue())
            events = [json.loads(x) for x in stdout.getvalue().splitlines()]
            self.assertEqual(status.exception.code, 0 if events[-1]["stage"] == "completed" else 1)
            receipt = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
            self.assertNotIn(CLOUD_KEY, json.dumps(receipt))
            self.assertLessEqual(sum(x[0] == "submit" for x in sdk.log), 1)
            return events, receipt

    def test_disabled_calibration_order_and_receipt(self):
        sdk = FakeSDK()
        events, receipt = self.call(sdk)
        self.assertEqual(events, [{"stage": "submitting"}, {"stage": "waiting"},
                                  {"stage": "completed", "counts": [58, 0, 0, 70]}])
        self.assertEqual(receipt["ids"], [TASK])
        self.assertEqual(set(receipt), {"ids", "time"})
        self.assertIn(("login", True, {"save_credentials": False, "auto_refresh": False}), sdk.log)
        self.assertIn(("submit", [WIRE], 128, "disabled", False), sdk.log)
        self.assertEqual([x[0] for x in sdk.log], ["parse", "login", "device", "submit", "wait"])

    def test_heterogeneous_profile_of_asymmetric_readout(self):
        payload = dict(SIM, backend="tianyan_swn", noise=[4, 12])
        sdk = FakeSDK(payload)
        sdk.reports[0].backend = "tianyan_swn"
        sdk.reports[0].counts = {"11": 5, "10": 6, "01": 7, "00": 110}
        events, _ = self.call(sdk, payload)
        self.assertEqual(events[-1], {"stage": "completed", "counts": [110, 7, 6, 5]})
        self.assertEqual([x for x in sdk.log if x[0] == "noise"], [
            ("noise", (.12, .04), [0]), ("noise", (.16, .06), [1])])
        self.assertIn(("submit", [SIM["qcis"]], 128, "disabled", True), sdk.log)

    def test_existing_receipt_or_bad_request_never_reaches_login(self):
        cases = [
            (INPUT, True), (None, False), (dict(INPUT, extra="unknown"), False),
            (dict(INPUT, backend="unknown"), False), (dict(INPUT, pair=[7, 1]), False),
            (dict(INPUT, pair=[True, 7]), False), (dict(INPUT, pair=[0, 66]), False),
            (dict(INPUT, noise=[1, 2]), False), (dict(INPUT, shots=True), False),
            (dict(INPUT, shots=123), False), (dict(INPUT, qcis=WIRE + "\n"), False),
            (dict(INPUT, qcis=WIRE.replace("M Q7", "M Q0")), False),
            (dict(INPUT, qcis=WIRE.replace("CZ Q1 Q7", "CZ Q1 Q9")), False),
            (dict(INPUT, qcis="RZ Q1 0.001\n" + WIRE), False),
            (dict(INPUT, qcis="X2M Q1\n" * 33 + WIRE), False),
            (dict(SIM, backend="tianyan_swn"), False),
            (dict(SIM, backend="tianyan_swn", noise=[31, 0]), False),
        ]
        for payload, existing in cases:
            with self.subTest(payload=payload, existing=existing):
                sdk = FakeSDK()
                events, receipt = self.call(sdk, payload, existing)
                self.assertEqual(events, [{"stage": "failed", "code": "input"}])
                self.assertEqual(sdk.log, [])
                self.assertEqual(receipt, {} if existing else None)

    def test_device_eligibility_before_dispatch(self):
        for field, value in [("toll", NS(value="paid")), ("available", False),
                             ("edges", [(bit(1), bit(8))]), ("invalid_qubits", [bit(7)])]:
            with self.subTest(field=field):
                sdk = FakeSDK()
                setattr(sdk, field, value)
                events, receipt = self.call(sdk)
                self.assertEqual(events, [{"stage": "failed", "code": "device"}])
                self.assertIsNone(receipt)
                self.assertNotIn("submit", [x[0] for x in sdk.log])

    def test_undirected_topology_does_not_reverse_the_measurement_order(self):
        sdk = FakeSDK()
        sdk.edges = [(bit(7), bit(1))]
        sdk.reports[0].backend = "tianyan176"
        sdk.reports[0].counts = {"01": 3, "10": 125}
        events, _ = self.call(sdk)
        self.assertIn(("submit", [WIRE], 128, "disabled", False), sdk.log)
        self.assertEqual(events[-1], {"stage": "completed", "counts": [0, 3, 125, 0]})

    def test_attempt_failures_are_bounded_and_sanitized(self):
        for event, code in [("parse", "sdk"), ("login", "login"), ("device", "device"),
                            ("submit", "uncertain"), ("wait", "uncertain"),
                            ("execution", "rejected")]:
            with self.subTest(event=event):
                sdk = FakeSDK()
                sdk.error = event
                events, receipt = self.call(sdk)
                self.assertEqual(events[-1], {"stage": "failed", "code": code})
                self.assertEqual(bool(receipt), event in ("wait", "execution"))

    def test_result_belongs_to_exact_request(self):
        for field, val in [
            ("task_id", "different"), ("shots", 256), ("status", NS(kind="failed")),
            ("num_qubits", 3), ("backend", "other"), ("qubits", [bit(7), bit(1)]),
            ("qubits", [bit(1), bit(8)]), ("counts", {"00": 127}), ("counts", {"000": 128}),
            ("counts", {"00": -2, "11": 130}), ("counts", {"00": True, "01": 127}),
            ("counts", {"01": 63.5, "10": 64.5}),
        ]:
            with self.subTest(field=field, value=val):
                sdk = FakeSDK()
                setattr(sdk.reports[0], field, val)
                events, receipt = self.call(sdk)
                self.assertEqual(events[-1], {"stage": "failed", "code": "readout"})
                self.assertEqual(receipt["ids"], [TASK])
        for reports in (0, 2):
            with self.subTest(reports=reports):
                sdk = FakeSDK()
                sdk.reports *= reports
                events, _ = self.call(sdk)
                self.assertEqual(events[-1], {"stage": "failed", "code": "readout"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
