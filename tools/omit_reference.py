"""Offline full-matrix audit of gate omissions and pair reduction.

Requires NumPy, Qiskit and a Node runtime with native TypeScript support.
Run from the repository with: python tools/omit_reference.py > audit/omit.json
QITS_COMPILER_LIB may point to a directory containing the Python packages.

The reference deletes each candidate from the gate sequence itself. It never
pulls a gate back through the prefix or uses the application's state engine.
"""
from __future__ import annotations

import itertools
import json
import math
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path
from random import Random

if os.environ.get("QITS_COMPILER_LIB"):
    sys.path.insert(0, os.environ["QITS_COMPILER_LIB"])

import numpy as np
import qiskit
from qiskit import QuantumCircuit
from qiskit.quantum_info import Operator

ROOT = Path(__file__).resolve().parents[1]
SEED = 412601
PAIR = 1e-11
COMPARE = 1e-8
TOL = 4e-12
EXAMPLES = {"starter": (1, 3), "hiddenBellPhase": (2,), "zeroControl": (0,),
            "crossing": (0, 1, 2, 3), "nearPair0.98": (0, 1), "nearPair1.02": (0, 1)}
LINK = ("CX", "CZ", "CP", "SWAP")
TURN = ("RX", "RY", "RZ", "CP")
SINGLE = ("H", "X", "Y", "Z", "S", "SDG", "T", "TDG", "RX", "RY", "RZ", "SX", "SXDG")
BRAS = {
    "Z": np.eye(2),
    "X": np.array([[1, 1], [1, -1]]) / np.sqrt(2),
    "Y": np.array([[1, -1j], [1, 1j]]) / np.sqrt(2),
}

ADAPTER = r"""
import assert from 'node:assert/strict'
import {starter} from './src/composer/targets.ts'
import {replay} from './tools/replay.mjs'
import {validScore,beat,score} from './src/composer/score.ts'
import {cancelPairs,optimizePairs,omissionReport,without} from './src/composer/omit.ts'

function nearCutoff([mode,n,op,a,b]){
 const pre=n===2?[beat('H',0,0),beat('SX',1,1),beat('CP',0,2,1,35)]:
   Array.from({length:n},(_,i)=>beat('H',i,i))
 const m=pre.length,t=op==='CP'?1:-1
 const s=score(n,[...pre,beat(op,0,m,t,a),beat(op,0,m+1,t,b),beat('RX',0,m+2,-1,72)])
 const found=cancelPairs(s).some(([i,j])=>i===m&&j===m+1)
 const reports=[[m],[m+1],[m,m+1]].map(indices=>omissionReport(s,indices))
 const [x,y,z]=reports.map(r=>r.normalizedResidual)
 const expected=x>1e-11 && y>1e-11 && z<=1e-11
 assert.equal(found,expected,JSON.stringify({mode,n,op,a,b,x,y,z}))
 return [x,y,z]
}
function run(cases,boundaries){
 const initial=starter()
 assert.deepEqual(initial,cases[0])
 let rejected=0
 function rejects(fn){assert.throws(fn);rejected++}
 for(const skip of [[0,0],[-1],[1.5],[NaN],[Infinity],['0'],[5],Array(1),null,{}]){
   rejects(()=>without(initial,skip))
   rejects(()=>omissionReport(initial,skip))
 }
 const pending=score(2,[beat('CX',0,0)])
 const over=score(2,Array.from({length:65},(_,j)=>beat('X',j%2,j>>1)))
 for(const bad of [pending,over,{...initial,steps:65},{...initial,n:7},
   {...initial,axes:['Z','Z','?']},score(1,[beat('RY',0,0,-1,Infinity)])]){
   rejects(()=>cancelPairs(bad)); rejects(()=>optimizePairs(bad))
   rejects(()=>omissionReport(bad,[])); rejects(()=>without(bad,[]))
 }
 const sample=omissionReport(initial,[1,3])
 replay(JSON.parse(JSON.stringify(sample)))
 const changes=[x=>x.removed.reverse(),x=>x.modified.notes.pop(),x=>x.processOverlap=0,
   x=>x.verdict='readout',x=>x.output[1][0]=.2,x=>x.normalizedResidual=.1]
 for(const edit of changes){
   const changed=structuredClone(sample)
   edit(changed)
   rejects(()=>replay(changed))
 }
 // Tiny edits within generic float tolerance must still be rejected when
 // they move an equivalent/distinguishable decision across a threshold.
 const tiny=omissionReport(score(1,[beat('RY',0,0,-1,1.2e-9)]),[0])
 replay(tiny)
 rejects(()=>replay({...tiny,pairTolerance:0}))
 rejects(()=>replay({...tiny,compareTolerance:tiny.compareTolerance+1e-12}))
 rejects(()=>replay({...tiny,normalizedResidual:1e-12}))
 const edge=omissionReport(score(1,[beat('RY',0,0,-1,2*1.0002e-8*180/Math.PI)],['X']),[0])
 replay(edge)
 for(const key of ['tv','traceDistance','normalizedResidual'])
   rejects(()=>replay({...edge,[key]:.9998e-8}))
 const rows=cases.map(s=>{
   const before=JSON.stringify(s)
   const sorted=[...s.notes].sort((a,b)=>a.at-b.at||a.q-b.q||a.to-b.to)
   const count=sorted.length,pairs=cancelPairs(s),best=optimizePairs(s)
   assert.ok(validScore(best.score))
   assert.deepEqual(best.score.axes,s.axes)
   assert.equal(best.score.n,s.n)
   assert.ok(best.score.notes.length<=count)
   const omit=[[],...sorted.map((_,i)=>[i])]
   for(let i=0;i<count;i++)for(let j=i+1;j<count;j++)omit.push([i,j])
   if(count>=3)omit.push(sorted.map((_,i)=>i))
   if(count>=5)omit.push(sorted.map((_,i)=>i).filter(i=>i%2===0))
   if(count>=7)omit.push([1,3,count-2])
   const reports=omit.map(indices=>{
     const reverse=[...indices].reverse()
     const r=omissionReport(s,reverse)
     assert.deepEqual(r.original,s)
     assert.deepEqual(r.removed,indices)
     assert.deepEqual(reverse,[...indices].reverse())
     assert.deepEqual(r.modified,{...s,notes:sorted.filter((_,i)=>!indices.includes(i))})
     assert.deepEqual(without(s,reverse),r.modified)
     assert.equal(r.format,'qits.omission.1')
     assert.equal(r.axes,[...s.axes].reverse().join(''))
     assert.equal(r.input,'0'.repeat(s.n))
     assert.equal(r.pairTolerance,1e-11)
     assert.equal(r.compareTolerance,1e-8)
     return [r.removed,r.verdict,r.processOverlap,r.normalizedResidual,r.traceDistance,r.tv,r.output]
   })
   assert.equal(JSON.stringify(s),before)
   return {pairs,score:best.score,overlap:best.overlap,reports}
 })
 console.log(JSON.stringify({node:process.versions.node,rows,rejected,cutoffs:boundaries.map(nearCutoff)}))
}
"""


def require(ok, details):
    if not ok:
        raise AssertionError(details)


def gate(op, q=0, deg=0, to=-1):
    return dict(op=op, q=q, deg=deg, to=to)


def score(n, notes, axes=None, steps=None):
    rows = [dict(g, at=g.get("at", i)) for i, g in enumerate(notes)]
    return dict(n=n, notes=rows, axes=list(axes or "Z"*n), steps=steps or max(1, len(rows)))


def fixtures():
    g = gate
    start = [g("H"), g("X", 2), g("CX", to=1), g("X", 2), dict(g("CX", 1, to=2), at=5)]
    yield "starter", score(3, start, steps=8)
    yield "empty", score(1, [])
    yield "hiddenBellPhase", score(2, [g("H"), g("CX", to=1), g("Z", 1)])
    yield "zeroControl", score(2, [g("CX", to=1)])
    yield "global", score(1, [g("X"), g("Z"), g("X")], "X")
    yield "sharedTarget", score(2, [g("X", 1), g("CX", to=1), g("X", 1)], "XY")
    yield "sharedControl", score(2, [g("X"), g("CX", to=1), g("X")], "XZ")
    yield "conjugate", score(1, [g("X"), g("H"), g("Z")], "Y")
    yield "rotatedAxis", score(1, [g("RX", deg=72.37), g("H"), g("RZ", deg=-72.37)], "X")
    yield "crossing", score(1, [g("RZ", deg=90), g("RY", deg=90),
                                 g("RX", deg=-90), g("RZ", deg=90)], "Y")
    yield "swapTransport", score(3, [g("S", 2), g("SWAP", 2, to=0), g("SDG")], "XXY")
    yield "controlled", score(3, [g("CP", 0, 143, 2), g("SWAP", 2, to=0),
                                   g("CP", 2, -143, 0)], "YZY")
    yield "nested", score(2, [g("H"), g("X"), g("Z"), g("X"), g("H")])
    yield "nearIdentity", score(1, [g("RZ", deg=.7e-9), g("RZ", deg=-1.2e-9)])
    yield "wholeTurns", score(2, [g("RY", deg=360), g("RX", 1, -720),
                                  g("CP", 1, 360, 0), g("RZ", 1, -360)], "YZ")
    yield "fullTiny", score(1, [g("RX", deg=9e-10)] * 64)
    yield "fullInvolutions", score(1, [g("H")] * 64)
    # Near the residual shortcut's branch point, the normalized overlap
    # expression loses precision if thousands of terms are accumulated first.
    dense = [g("H", q) for q in range(6)] + [g("RZ", deg=.114858)]
    yield "nearBranch", score(6, dense, "XYZXYZ")
    yield "tinyReadout", score(1, [g("RY", deg=5e-7)], "X")
    yield "tinyProcess", score(1, [g("RZ", deg=5e-7)])
    # Transport every opcode through a SWAP. The inverse must move to the
    # new wire while the common prefix and the original SWAP are kept.
    inverse = {"T": "TDG", "S": "SDG", "SX": "SXDG"}
    inverse.update({v: k for k, v in inverse.items()})
    for op in SINGLE+LINK:
        angle = -103.271 if op in TURN else 0
        to = 1 if op in LINK else -1
        notes = [g("SXDG", 1), g("CP", 2, 74.16, 1), g("RY", deg=19.85),
                 g(op, 0, angle, to), g("SWAP", 0, to=2),
                 g(inverse.get(op, op), 2, -angle, to), g("TDG"), g("Y", 2)]
        yield f"transport_{op}", score(3, notes, "XYZ")
    # Paired offsets straddle the removal tolerance. Single offsets distinguish
    # a changed state from a changed measurement or a changed unitary only.
    for factor in (.98, 1.02):
        delta = math.degrees(2*factor*PAIR)
        yield f"nearPair{factor}", score(1, [g("RX", deg=52), g("RX", deg=-52+delta)])
        angle = math.degrees(2*factor*COMPARE)
        for op, axis in [("RY", "X"), ("RY", "Z"), ("RZ", "Y")]:
            yield f"near{op}{axis}{factor}", score(1, [g(op, deg=angle)], axis)
    rng = Random(SEED)
    for n in range(1, 7):
        for length in (9, 17, 64):
            axes = rng.choices("XYZ", k=n)
            notes = []
            for at in range(length):
                q = rng.randrange(n)
                op = rng.choice(SINGLE + (LINK*2 if n > 1 else ()))
                to = rng.choice([i for i in range(n) if i != q]) if op in LINK else -1
                deg = rng.uniform(-720, 720) if op in TURN else 0
                notes.append(dict(g(op, q, deg, to), at=at))
            if length == 64:
                # Deliberately embed a removable pair around an operation
                # that acts on the same wire; neither endpoint is the inverse
                # of the other in isolation.
                for at, op in enumerate(("X", "H", "Z"), start=31):
                    notes[at] = dict(g(op, n-1), at=at)
                if n > 1:
                    # Equal-beat events sorted by wire, then shuffle storage.
                    notes[1] = dict(g("Y", n-1), at=0)
                    notes[0] = dict(g("SXDG"), at=0)
            rng.shuffle(notes)
            yield f"random{n}x{length}", score(n, notes, axes)


def boundary_fixtures():
    # Perturb one rotation or the sum of a pair at sub-picoradian scale.
    # Distinct probes may round to the same machine-representable angle.
    for mode, n, op in itertools.product(("single", "pair"), (2, 6), TURN):
        angles = (45,) if n == 6 or mode == "single" else (1, 5, 23, 45, 52, 67, 89, 90, 135, 180, 197, 341)
        for angle in angles:
            for f in (.9999, .99999, .999999, 1, 1.000001, 1.00001, 1.0001):
                delta = f*PAIR*180/math.pi*(4/math.sqrt(3) if op == "CP" else 2)
                a, b = (delta, -delta) if mode == "single" else (angle, -angle+delta)
                yield mode, n, op, a, b


def spectral_residual(op, degrees):
    # These two gates share an axis and are adjacent. Common pre- and
    # post-unitaries cancel from the residual, so only the spectrum matters.
    t = math.radians(degrees)
    eig = np.exp(1j*np.asarray([0., 0., 0., t] if op == "CP" else [-t/2, t/2]))
    center = eig.sum()
    return np.linalg.norm(eig-center/abs(center))/math.sqrt(len(eig))


def matrices(s):
    out = []
    for g in sorted(s["notes"], key=lambda item: (item["at"], item["q"], item["to"])):
        circuit = QuantumCircuit(s["n"])
        op = g["op"]
        args = [math.radians(g["deg"])] if op in TURN else []
        args.append(g["q"])
        if op in LINK:
            args.append(g["to"])
        getattr(circuit, op.lower())(*args)
        out.append(Operator(circuit).data)
    return out


def readout(axes):
    out = 1
    for label in reversed(axes):
        out = np.kron(out, BRAS[label])
    return out


def product(gates, ident, removed=()):
    current = ident
    for i, matrix in enumerate(gates):
        if i not in removed:
            current = matrix @ current
    return current


def deleted_products(gates, ident):
    """Enumerate every deletion by multiplying only the gates that remain.

    At fixed i, accumulate the prefix with gate i absent. For each j>i,
    skip j as well and multiply the untouched suffix onto that prefix.
    """
    n = len(gates)
    suffix = [ident] * (n+1)
    for i in reversed(range(n)):
        suffix[i] = suffix[i+1] @ gates[i]
    yield (), suffix[0]
    prefix = ident
    for i, gate_i in enumerate(gates):
        yield (i,), suffix[i+1] @ prefix
        keep = prefix
        for j in range(i+1, n):
            yield (i, j), suffix[j+1] @ keep
            keep = gates[j] @ keep
        prefix = gate_i @ prefix
    if n >= 3:
        yield tuple(range(n)), ident
    if n >= 5:
        even = tuple(range(0, n, 2))
        yield even, product(gates, ident, even)
    if n >= 7:
        triple = (1, 3, n-2)
        yield triple, product(gates, ident, triple)


def alignment(a, b):
    overlap = np.vdot(a, b)
    common = overlap / abs(overlap) if overlap != 0 else 1
    residual = np.linalg.norm(common*a-b) / np.sqrt(len(a))
    return (abs(overlap)/len(a))**2, residual


def state_distance(x, y):
    # Stable near coincidence: remove the component parallel to x.
    return np.linalg.norm(y-x*(np.vdot(x, y)/np.vdot(x, x))) / np.linalg.norm(y)


def verdict(removed, residual, trace, tv):
    if not removed:
        return "original"
    if residual <= PAIR:
        return "equivalent"
    if tv >= COMPARE:
        return "readout"
    if trace >= COMPARE:
        return "state"
    if residual >= COMPARE:
        return "process"
    return "small"


class Audit:
    def __init__(self):
        self.counts = Counter()
        self.labels = Counter()
        self.errors = {}
        self.worst_optimization = 0
        self.symbols = set()
        self.examples = {}

    def close(self, label, value, target, context):
        delta = float(np.max(np.abs(np.asarray(value)-target)))
        require(delta < TOL, (context, label, delta))
        self.errors[label] = max(self.errors.get(label, 0), delta)

    def check_case(self, name, original, app):
        gates = matrices(original)
        self.symbols.update(g["op"] for g in original["notes"])
        size = len(gates)
        ident = np.eye(1 << original["n"], dtype=complex)
        complete = product(gates, ident)
        reader = readout(original["axes"])
        start = complete[:, 0]
        left = np.abs(reader @ start)**2
        rows = {tuple(x[0]): x[1:] for x in app["reports"]}
        require(len(rows) == len(app["reports"]), "duplicate reports")
        single, equivalent_pairs = {}, set()
        for removed, modified in deleted_products(gates, ident):
            context = (name, removed)
            label, process, residual, trace, tv, outputs = rows.pop(removed)
            fidelity, diff = alignment(complete, modified)
            end = modified[:, 0]
            apart = state_distance(start, end)
            right = np.abs(reader @ end)**2
            delta = np.abs(left-right).sum()/2
            self.close("processOverlap", process, fidelity, context)
            self.close("normalizedResidual", residual, diff, context)
            self.close("traceDistance", trace, apart, context)
            self.close("tv", tv, delta, context)
            self.close("output", outputs, np.stack([left, right]), context)
            require(label == verdict(removed, diff, apart, delta),
                    (context, "classification", label, diff, apart, delta))
            require(delta <= apart + TOL, (context, "readout exceeded trace distance"))
            if removed == EXAMPLES.get(name):
                self.examples[name] = {"removed": list(removed), "pairs": app["pairs"], "verdict": label,
                                       "residual": float(f"{diff:.5g}"),
                                       "stateDistance": float(f"{apart:.5g}"), "tv": float(f"{delta:.5g}")}
            if name == "nearBranch" and removed == (6,):
                self.close("nearBranchResidual", residual, 2*math.sin(math.radians(.114858)/4), context)
            self.labels[label] += 1
            self.counts["reports"] += 1
            if len(removed) == 1:
                single[removed[0]] = diff
                self.counts["singles"] += 1
            if len(removed) == 2:
                self.counts["pairsChecked"] += 1
                if diff <= PAIR:
                    equivalent_pairs.add(removed)
        require(not rows, "unexpected reports")
        # A useful pair must change the transformation when either gate is
        # omitted alone. The picker deliberately skips individually trivial gates.
        expected = {(i, j) for i, j in equivalent_pairs if min(single[i], single[j]) > PAIR}
        found = [tuple(pair) for pair in app["pairs"]]
        require(set(found) == expected and len(found) == len(expected),
                (name, "pair mismatch", sorted(expected-set(found))[:10], sorted(set(found)-expected)[:10]))
        require(found == sorted(found, key=lambda pair: (pair[1], -pair[0])), "pair order")
        self.counts["pairsFound"] += len(found)
        self.counts["excludedTrivialPairs"] += len(equivalent_pairs)-len(found)
        self.counts["separatedPairs"] += sum(j-i > 1 for i, j in found)
        candidate = app["score"]
        reduced = product(matrices(candidate), ident)
        overlap, residual = alignment(complete, reduced)
        require(residual <= PAIR, (name, "changed optimized matrix", residual))
        self.close("optimizationOverlap", app["overlap"], overlap, name)
        self.worst_optimization = max(self.worst_optimization, float(residual))
        self.counts["cases"] += 1
        self.counts["fullScores"] += int(size == 64)
        self.counts["reducedScores"] += int(size > len(candidate["notes"]))
        self.counts["gatesBefore"] += size
        self.counts["gatesAfter"] += len(candidate["notes"])
        if name in ("sharedTarget", "conjugate", "rotatedAxis", "swapTransport", "controlled"):
            require(found == [(0, 2)] and len(candidate["notes"]) == 1, name)
        if name.startswith("transport_"):
            require((3, 5) in found, name)
            self.counts["transportedGateTypes"] += 1
        if name == "starter":
            require(found == [(1, 3)] and len(candidate["notes"]) == 3, name)
        if name == "sharedControl":
            require(not found, name)
        if name == "crossing":
            require(found == [(0, 2), (1, 3)] and len(candidate["notes"]) == 2, name)
            self.close("crossingJointResidual", alignment(complete, ident)[1], 1, name)



def main(root=ROOT):
    cases = list(fixtures())
    data = [s for _, s in cases]
    boundaries = list(boundary_fixtures())
    proc = subprocess.run(["node", "--input-type=module"], cwd=root, check=True,
                          input=ADAPTER + "\nrun(" + json.dumps(data) + "," + json.dumps(boundaries) + ")\n",
                          stdout=subprocess.PIPE, encoding="utf-8", timeout=240)
    app = json.loads(proc.stdout)
    audit = Audit()
    for (name, s), result in zip(cases, app["rows"], strict=True):
        audit.check_case(name, s, result)
    require(audit.symbols == set(SINGLE+LINK), "gate coverage")
    require(set(audit.examples) == set(EXAMPLES), "example coverage")
    require(set(audit.labels) == {"original", "equivalent", "readout", "state", "process", "small"},
            "verdict coverage")
    # At the last bit of the threshold the multiplication orders can
    # disagree about which side to take. Check the continuous quantity
    # independently and require exact picker/report agreement in Node.
    for spec, got in zip(boundaries, app["cutoffs"], strict=True):
        mode, n, op, a, b = spec
        expected = np.array([spectral_residual(op, t) for t in (a, b, a+b)])
        audit.close("cutoffResidual", got, expected, spec)
        audit.counts[mode+"CutoffTrials"] += 1
    require(len(boundaries) == 420, "cutoff coverage")
    audit.counts["negativeControlsRejected"] = app["rejected"]
    print(json.dumps({
        "format": "qits.omit.audit.1", "seed": SEED, "widths": [1, 2, 3, 4, 5, 6],
        "versions": {"qiskit": qiskit.__version__, "numpy": np.__version__,
                     "python": sys.version.split()[0], "node": app["node"]},
        "thresholds": {"pair": PAIR, "compare": COMPARE, "metricTolerance": TOL},
        "coverage": dict(audit.counts), "verdicts": dict(audit.labels),
        "maximumAbsoluteError": {k: float(f"{v:.5g}") for k, v in audit.errors.items()},
        "maximumOptimizedResidual": float(f"{audit.worst_optimization:.5g}"),
        "examples": audit.examples,
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
