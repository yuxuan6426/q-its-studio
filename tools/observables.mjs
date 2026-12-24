// Feed the actual client calculations to the independent Python reference.
import {
  candidates,
  distribution,
  faultPredictions,
  hardwareStats,
  pair,
  reverse,
  gapTail,
} from '../src/domain/physics.ts'
console.log(
  JSON.stringify({
    rotations: Object.fromEntries(
      candidates.map((k) => [k, Array.from({ length: 91 }, (_, i) => distribution(k, i))]),
    ),
    probes: Object.fromEntries(['ZZ', 'ZX', 'XZ', 'XX'].map((b) => [b, faultPredictions(...b)])),
    hardware: hardwareStats(),
    swapped: hardwareStats(reverse(pair.counts)),
    sampling: Array.from({ length: 129 }, (_, i) => gapTail(i)),
  }),
)
