"""One restricted, raw-count Tianyan run per process. Input and events are JSON lines.

The local server owns the credentials, circuit builder, deduplication and shot budget.
Never include a token, platform ID or upstream error in stdout.
"""
import json
import math
import os
from pathlib import Path
import re
import sys
from datetime import datetime, timezone


def emit(stage, **fields):
    print(json.dumps(dict(stage=stage, **fields), separators=(",", ":")), flush=True)


def ensure(ok):
    if not ok:
        raise ValueError("invalid request")


def validate_score(payload):
    """Validate server-generated native text without evaluating user expressions."""
    ensure(set(payload) == {"backend", "shots", "pair", "qcis", "noise", "format"})
    bank, pair, shots = payload["backend"], payload["pair"], payload["shots"]
    ensure(bank in ("tianyan176", "tianyan_sw", "tianyan_swn", "tianyan_tn", "tianyan_s"))
    ensure(type(shots) is int and shots in (64, 128, 256, 512, 1024, 2048))
    ensure(type(pair) is list and 1 <= len(pair) <= 6 and
           all(type(q) is int and 0 <= q < 66 for q in pair) and pair == sorted(set(pair)))
    ensure(bank == "tianyan176" or pair == list(range(len(pair))))
    noise = payload["noise"]
    ensure(type(noise) is list and len(noise) == 2 and
           all(type(x) is int and 0 <= x <= 30 for x in noise))
    ensure((bank == "tianyan_swn") == (sum(noise) > 0))
    text = payload["qcis"]
    ensure(type(text) is str and 4 <= len(text) <= 15000)
    tokens = {"Q" + str(q) for q in pair}
    lines = text.split("\n")
    ensure(len(pair) < len(lines) <= 320 + len(pair))
    ensure(lines[-len(pair):] == ["M Q" + str(q) for q in pair])
    active = set()
    for row in lines[:-len(pair)]:
        parts = row.split(" ")
        if bank == "tianyan_s":
            ensure(parts[0] in ("H", "S", "CZ"))
        ensure(len(parts) >= 2 and parts[1] in tokens)
        active.add(parts[1])
        if parts[0] == "CZ":
            ensure(len(parts) == 3 and parts[2] in tokens and parts[1] != parts[2])
            active.add(parts[2])
        elif parts[0] == "RZ":
            ensure(len(parts) == 3 and re.fullmatch(r"-?\d(\.\d{1,16})?", parts[2]))
            ensure(abs(float(parts[2])) <= math.tau + 1e-9)
        else:
            allowed = ("H", "S") if bank == "tianyan_s" else ("X2P", "X2M", "Y2P", "Y2M")
            ensure(len(parts) == 2 and parts[0] in allowed)
    ensure(active == tokens)
    return bank, pair, shots, text, noise


def validate(payload):
    if type(payload) is dict and payload.get("format") == "score-v1":
        return validate_score(payload)
    ensure(type(payload) is dict and set(payload) == {"backend", "shots", "pair", "qcis", "noise"})
    if payload["backend"] == "tianyan_s":
        ensure(payload["pair"] == [0, 1])
        return validate_score(dict(payload, format="score-v1"))
    bank, shots, pair = payload["backend"], payload["shots"], payload["pair"]
    ensure(bank in ("tianyan176", "tianyan_sw", "tianyan_swn", "tianyan_tn", "tianyan_s"))
    ensure(type(shots) is int and shots in (64, 128, 256, 512, 1024, 2048))
    ensure(type(pair) is list and len(pair) == 2 and
           all(type(v) is int and 0 <= v < 66 for v in pair) and pair[0] < pair[1])
    ensure(bank == "tianyan176" or pair == [0, 1])
    noise = payload["noise"]
    ensure(type(noise) is list and len(noise) == 2 and
           all(type(x) is int and 0 <= x <= 30 for x in noise))
    ensure((bank == "tianyan_swn") == (sum(noise) > 0))
    text = payload["qcis"]
    ensure(type(text) is str and len(text) <= 1800)
    lines = text.split("\n")
    a, b = ("Q" + str(x) for x in pair)
    ensure(3 <= len(lines) <= 34 and lines[-2:] == ["M " + a, "M " + b])
    for line in lines[:-2]:
        if line == "CZ " + a + " " + b:
            continue
        parts = line.split(" ")
        ensure(len(parts) >= 2 and parts[1] in (a, b))
        if parts[0] == "RZ":
            ensure(len(parts) == 3 and re.fullmatch(r"-?\d(\.\d{1,12})?", parts[2]))
            deg = math.degrees(float(parts[2]))
            ensure(-360 <= round(deg) <= 360 and abs(round(deg) - deg) < 1e-5)
        else:
            ensure(len(parts) == 2 and parts[0] in ("X2P", "X2M", "Y2P", "Y2M"))
    return bank, pair, shots, text, noise


# Offsets in percentage points. The complete per-wire profile is shown
# before submission. The first two channels reproduce the archived preset.
PROFILE = ((0, 0), (2, 4), (1, 2), (4, 6), (3, 3), (5, 5))


def channel_model(model, rule, wire_ids, noise):
    for wire, (dx, dy) in zip(wire_ids, PROFILE):
        model.add_readout_noise(
            rule.single_qubit((noise[1]+dy)/100, (noise[0]+dx)/100), [wire]
        )


def check_ideal(text, pair, ideal):
    """Use the installed Cqlib simulator on the exact serialized pre-measurement gates."""
    from cqlib import Statevector
    from cqlib.ir import qcis
    ensure(type(ideal) is list and len(ideal) == 1 << len(pair))
    ensure(pair == list(range(len(pair))))
    ensure(all(type(x) in (int, float) and math.isfinite(x) and 0 <= x <= 1 + 1e-9 for x in ideal))
    gates = chr(10).join(text.splitlines()[:-len(pair)])
    state = Statevector(len(pair))
    state.apply_circuit(qcis.loads(gates))
    actual = state.probabilities()
    ensure(len(actual) == len(ideal))
    ensure(sum(abs(a - b) for a, b in zip(actual, ideal)) < 1e-6)


def main():
    phase = "input"
    try:
        payload = json.loads(sys.stdin.readline(30001))
        ideal = payload.pop("ideal", None)
        bank, pair, shots, text, noise = validate(payload)
        if ideal is not None:
            ensure(payload.get("format") == "score-v1" and bank != "tianyan176")
        receipt = Path(sys.argv[1])
        ensure(receipt.is_absolute() and not receipt.exists())
        phase = "sdk"
        from cqlib_tianyan import TianyanPlatform, TianyanNoiseModel, ReadoutNoise
        from cqlib.ir import qcis
        qcis.loads(text)
        if ideal is not None:
            phase = "input"
            check_ideal(text, pair, ideal)
        phase = "login"
        client = TianyanPlatform.login(os.environ["QITS_CLOUD_KEY"],
                                      save_credentials=False, auto_refresh=False)
        phase = "device"
        dev = client.get_backend(bank)
        ensure(dev.is_available() and dev.toll.value == "free")
        if bank == "tianyan176":
            config = dev.device_config()
            links = [tuple(sorted((a.index, b.index))) for a, b in config.topology.undirected_edges()]
            if "format" not in payload:
                ensure(tuple(pair) in links)
            ensure(not set(pair).intersection(q.index for q in config.invalid_qubits))
            for op in text.splitlines():
                if op.startswith("CZ "):
                    edge = tuple(sorted(int(tok[1:]) for tok in op.split()[1:]))
                    ensure(edge in links)
        model = None
        if bank == "tianyan_swn":
            model = TianyanNoiseModel()
            channel_model(model, ReadoutNoise, pair, noise)
        phase = "submitting"
        emit("submitting")
        handle = dev.run([text], shots=shots, calibration_mode="disabled", noise=model)
        with receipt.open("x", encoding="utf-8") as file:
            local = {"ids": handle.task_ids, "time": datetime.now(timezone.utc).isoformat()}
            if sys.argv[2:] == ["--handoff"]:
                local.update(job=receipt.stem, backend=bank, pair=pair, shots=shots)
            json.dump(local, file)
        phase = "waiting"
        emit("waiting")
        # The web service reads only this receipt and can release Python now.
        # Standalone SDK callers may still wait on the original handle.
        if sys.argv[2:] == ["--handoff"]:
            return 0
        physical = bank == "tianyan176"
        results = handle.wait_raw(timeout=10800 if physical else 1800, poll_interval=12 if physical else 6)
        phase = "readout"
        ensure(len(results) == len(handle.task_ids) == 1)
        record = results[0]
        ensure(record.task_id == handle.task_ids[0] and record.shots == shots
               and record.status.kind == "completed" and record.num_qubits == len(pair))
        ensure([q.index for q in record.qubits] == pair)
        ensure(record.backend is None or record.backend == bank)
        labels = [format(k, "0" + str(len(pair)) + "b") for k in range(2 ** len(pair))]
        ensure(set(record.counts).issubset(labels))
        counts = [record.counts.get(k, 0) for k in labels]
        ensure(all(type(x) is int and x >= 0 for x in counts) and sum(counts) == shots)
        emit("completed", counts=counts)
    except Exception as error:
        # A timeout is not evidence of a failed run. Never submit another task here.
        if phase in ("submitting", "waiting"):
            if "运行失败" in str(error) or "Run failure" in str(error):
                phase = "rejected"
            else:
                phase = "uncertain"
        emit("failed", code=phase)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
