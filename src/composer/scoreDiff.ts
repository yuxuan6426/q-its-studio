import { label, ordered, rotary, showGate, type Basis, type Note, type Score } from './score.ts'

export type DiffChip = {
  kind: 'add' | 'mod' | 'del' | 'axis'
  text: string
}

export type ScoreDiff = {
  sameGrid: boolean
  added: Note[]
  removed: Note[]
  modified: Array<{ from: Note; to: Note }>
  unchanged: Note[]
  axisChanges: Array<{ q: number; from: Basis; to: Basis }>
  chips: DiffChip[]
}

function sameNote(a: Note, b: Note): boolean {
  return (
    a.at === b.at &&
    a.q === b.q &&
    a.to === b.to &&
    a.op === b.op &&
    (!rotary(a.op) || Math.abs(a.deg - b.deg) < 1e-4)
  )
}

function noteTag(g: Note): string {
  if (g.to >= 0) return `${showGate(g.op)} Q${g.q}→Q${g.to}`
  if (rotary(g.op)) return `${showGate(g.op)} ${Number(g.deg.toFixed(1))}° Q${g.q}`
  return `${showGate(g.op)} Q${g.q}`
}

/**
 * Presentation-layer diff between two quantum scores for canvas overlay and compact turn cards.
 */
export function diffScores(before: Score, after: Score): ScoreDiff {
  const oldNotes = ordered(before.notes)
  const newNotes = ordered(after.notes)
  const usedOld = new Set<number>()
  const usedNew = new Set<number>()
  const unchanged: Note[] = []
  const modified: Array<{ from: Note; to: Note }> = []

  // Pass 1: exact matches
  for (let j = 0; j < newNotes.length; j++) {
    const b = newNotes[j]
    const i = oldNotes.findIndex((a, idx) => !usedOld.has(idx) && sameNote(a, b))
    if (i >= 0) {
      usedOld.add(i)
      usedNew.add(j)
      unchanged.push(b)
    }
  }

  // Pass 2: same beat & starting wire (modified op, angle, or target)
  for (let j = 0; j < newNotes.length; j++) {
    if (usedNew.has(j)) continue
    const b = newNotes[j]
    const i = oldNotes.findIndex(
      (a, idx) => !usedOld.has(idx) && a.at === b.at && a.q === b.q,
    )
    if (i >= 0) {
      usedOld.add(i)
      usedNew.add(j)
      modified.push({ from: oldNotes[i], to: b })
    }
  }

  const removed = oldNotes.filter((_, i) => !usedOld.has(i))
  const added = newNotes.filter((_, j) => !usedNew.has(j))

  const axisChanges: Array<{ q: number; from: Basis; to: Basis }> = []
  if (before.n === after.n) {
    for (let q = 0; q < before.n; q++) {
      if (before.axes[q] !== after.axes[q]) {
        axisChanges.push({ q, from: before.axes[q], to: after.axes[q] })
      }
    }
  }

  const chips: DiffChip[] = [
    ...added.map((g) => ({ kind: 'add' as const, text: `+ ${noteTag(g)}` })),
    ...modified.map(({ from, to }) => ({
      kind: 'mod' as const,
      text:
        from.op === to.op && rotary(to.op)
          ? `~ ${showGate(to.op)} Q${to.q} ${Number(from.deg.toFixed(1))}°→${Number(to.deg.toFixed(1))}°`
          : `~ ${label(from)}→${noteTag(to)}`,
    })),
    ...removed.map((g) => ({ kind: 'del' as const, text: `− ${noteTag(g)}` })),
    ...axisChanges.map((c) => ({
      kind: 'axis' as const,
      text: `Q${c.q} ${c.from}→${c.to}`,
    })),
  ]

  return {
    sameGrid: before.n === after.n,
    added,
    removed,
    modified,
    unchanged,
    axisChanges,
    chips,
  }
}
