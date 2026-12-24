// The two wires are measured along the same axis in the XZ plane.
// The + Bell state has correlation 1. The − state has correlation cos(2θ).
;(() => {
  'use strict'
  function probabilities(degrees, flip) {
    if (!Number.isInteger(degrees) || degrees < 0 || degrees > 90) throw RangeError('angle')
    const odd = flip ? Math.sin((degrees * Math.PI) / 180) ** 2 : 0
    const a = (1 - odd) / 2,
      b = odd / 2
    return [a, b, b, a]
  }

  // Reduced slices from the primary XX pair (input 0+) and the X scan (120°, 240°).
  // The order within each row is 00,01,10,11 for the pair and 0,1 for the scan.
  const records = {
    sign: [
      [
        [255, 0, 0, 257],
        [0, 241, 271, 0],
      ],
      [
        [27, 275, 64, 146],
        [81, 263, 28, 140],
      ],
    ],
    rotation: [
      [
        [478, 34],
        [24, 488],
      ],
      [
        [475, 37],
        [52, 460],
      ],
    ],
  }
  function classify(key, rows) {
    const [a, b] = rows
    if (key === 'sign') return [a[0] + a[3], b[1] + b[2]]
    if (key === 'rotation') return [a[0], b[1]]
    throw RangeError('experiment')
  }
  const repair = {
    before: 'WIRES 3\nH Q2\nH Q0\nX Q1\nCX Q2 Q1\nCX Q0 Q1\nCP Q2 Q0 90\nREAD Q0 Z\nREAD Q1 Z\nREAD Q2 Z',
    after:
      'WIRES 3\nSTEPS 8\n@1 RY Q0 78.4630409671845°\n@2 CX Q0 Q1\n@3 CX Q1 Q2\n@4 X Q1\n@4 RZ Q2 90°\nREAD Q0 Z\nREAD Q1 Z\nREAD Q2 Z',
    target: {
      bits: ['010', '101'],
      probabilities: [0.6, 0.4],
      relativePhaseDegrees: 90,
    },
    measurement: 'ZZZ',
    backend: 'tianyan_sw',
    shots: 2048,
    counts: [0, 0, 1243, 0, 0, 805, 0, 0],
  }
  globalThis.QITS = Object.freeze({ probabilities, records, classify, repair })
})()
