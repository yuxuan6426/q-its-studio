// Adapted from EM Particle Virtual Lab (Apache-2.0). Q-ITS uses a distinct storage key. See NOTICE.
/** Versioned browser-local recovery data. Each key write is atomic; no data is deleted. */
export const LOCAL_SESSION_KEY = 'qits.experiment.1'
export const LOCAL_SESSION_BACKUP_KEY = `${LOCAL_SESSION_KEY}.backup`
export const MAX_LOCAL_SESSION_BYTES = 2 * 1024 * 1024

export type LocalSessionStorage = Pick<Storage, 'getItem' | 'setItem'>
export type LocalSessionStatus =
  | 'empty' | 'loaded' | 'recovered-backup' | 'saved'
  | 'unavailable' | 'corrupt' | 'unsupported-version' | 'too-large'
  | 'invalid-payload' | 'conflict' | 'write-failed'

export type LocalSessionLoadResult<T> = {
  payload: T | null
  status: LocalSessionStatus
  savedAt?: string
}
export type LocalSessionSaveResult = {
  status: LocalSessionStatus
  savedAt?: string
}

type Envelope<T> = { version: 1; savedAt: string; revision: string; payload: T }
type Decoded<T> =
  | { status: 'valid'; envelope: Envelope<T> }
  | { status: 'empty' | 'corrupt' | 'unsupported-version' | 'too-large' }

let revisionSequence = 0
const newRevision = () => `${Date.now().toString(36)}-${(++revisionSequence).toString(36)}-${Math.random().toString(36).slice(2)}`
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key)
const tooLarge = (raw: string) => raw.length > MAX_LOCAL_SESSION_BYTES
  || new TextEncoder().encode(raw).byteLength > MAX_LOCAL_SESSION_BYTES

/**
 * load() initializes this instance once and is then idempotent (including React
 * repeated initializers). save() compares both current keys with that baseline.
 * A conflict, an unrecognized version, or corruption without a valid backup
 * permanently stops this instance from writing. Reopen only after the user has
 * resolved the stored data; never silently replace an unreadable file.
 *
 * This is optimistic change detection, not a cross-tab transaction: localStorage
 * has no compare-and-swap primitive. Check again after the backup write and after
 * the primary write to detect intervening changes whenever observable.
 */
export function createLocalSessionStore<T>(
  validate: (value: unknown) => value is T,
  storageProvider: () => LocalSessionStorage = () => window.localStorage,
) {
  let initialized = false
  let expectedPrimary: string | null = null
  let expectedBackup: string | null = null
  let blocked: 'conflict' | 'unsupported-version' | 'too-large' | 'corrupt' | null = null
  let cached: LocalSessionLoadResult<T> = { payload: null, status: 'empty' }
  let cachedRaw: string | null = null

  const decode = (raw: string | null): Decoded<T> => {
    if (raw === null) return { status: 'empty' }
    try {
      if (tooLarge(raw)) return { status: 'too-large' }
      const value: unknown = JSON.parse(raw)
      if (!isRecord(value)) return { status: 'corrupt' }
      // Inspect the version before other fields: a future schema may have a
      // completely different envelope, and must not be replaced by v1 defaults.
      if (own(value, 'version') && value.version !== 1) return { status: 'unsupported-version' }
      if (value.version !== 1 || typeof value.savedAt !== 'string'
        || !Number.isFinite(Date.parse(value.savedAt))
        || typeof value.revision !== 'string' || value.revision.length === 0 || value.revision.length > 160
        || !own(value, 'payload') || !validate(value.payload)) return { status: 'corrupt' }
      return { status: 'valid', envelope: value as Envelope<T> }
    } catch {
      return { status: 'corrupt' }
    }
  }

  // Reparse the validated envelope to give callers an independent payload.
  // Avoid stringify here: valid, deeply nested JSON can exceed its call stack.
  const currentLoad = (): LocalSessionLoadResult<T> => {
    try {
      return {
        ...cached,
        ...(blocked ? { status: blocked } : {}),
        payload: cachedRaw === null ? null : (JSON.parse(cachedRaw) as Envelope<T>).payload,
      }
    } catch {
      return { payload: null, status: blocked ?? 'corrupt' }
    }
  }

  const load = (): LocalSessionLoadResult<T> => {
    if (initialized) return currentLoad()
    let primary: string | null
    let backup: string | null
    try {
      const storage = storageProvider()
      primary = storage.getItem(LOCAL_SESSION_KEY)
      backup = storage.getItem(LOCAL_SESSION_BACKUP_KEY)
    } catch {
      // A temporary access failure may be retried; never create a default file.
      return { payload: null, status: 'unavailable' }
    }
    expectedPrimary = primary
    expectedBackup = backup
    const main = decode(primary)
    const previous = decode(backup)
    initialized = true
    if (main.status === 'unsupported-version' || previous.status === 'unsupported-version') blocked = 'unsupported-version'
    else if (main.status === 'too-large' || previous.status === 'too-large') blocked = 'too-large'
    if (main.status === 'valid') {
      cached = { payload: main.envelope.payload, status: 'loaded', savedAt: main.envelope.savedAt }
      cachedRaw = primary
    } else if (previous.status === 'valid') {
      cached = { payload: previous.envelope.payload, status: 'recovered-backup', savedAt: previous.envelope.savedAt }
      cachedRaw = backup
    } else {
      cached = { payload: null, status: main.status === 'empty' && previous.status === 'empty' ? 'empty' : 'corrupt' }
      if (!blocked && cached.status === 'corrupt') blocked = 'corrupt'
    }
    return currentLoad()
  }

  const matchesBaseline = (storage: LocalSessionStorage) => (
    storage.getItem(LOCAL_SESSION_KEY) === expectedPrimary
    && storage.getItem(LOCAL_SESSION_BACKUP_KEY) === expectedBackup
  )
  const conflict = (): LocalSessionSaveResult => {
    blocked = 'conflict'
    return { status: 'conflict' }
  }

  const save = (payload: T): LocalSessionSaveResult => {
    if (!initialized && load().status === 'unavailable') return { status: 'unavailable' }
    if (blocked) return { status: blocked }
    let raw: string
    let decoded: Decoded<T>
    try {
      if (!validate(payload)) return { status: 'invalid-payload' }
      raw = JSON.stringify({ version: 1, savedAt: new Date().toISOString(), revision: newRevision(), payload })
      if (tooLarge(raw)) return { status: 'too-large' }
      // Validate the serialized representation too (toJSON, undefined, NaN,
      // circular inputs and unsupported values cannot silently change a record).
      decoded = decode(raw)
      if (decoded.status !== 'valid') return { status: 'invalid-payload' }
    } catch {
      return { status: 'invalid-payload' }
    }

    let storage: LocalSessionStorage
    try {
      storage = storageProvider()
      if (!matchesBaseline(storage)) return conflict()
    } catch {
      return { status: 'unavailable' }
    }

    const previousPrimary = decode(expectedPrimary)
    // Preserve the previous VALID primary before replacing it. A corrupt main
    // recovered from backup must never be copied over that valid backup.
    if (previousPrimary.status === 'valid' && expectedBackup !== expectedPrimary) {
      try {
        storage.setItem(LOCAL_SESSION_BACKUP_KEY, expectedPrimary!)
        expectedBackup = expectedPrimary
      } catch {
        return { status: 'write-failed' }
      }
    }
    try {
      if (!matchesBaseline(storage)) return conflict()
    } catch {
      return { status: 'unavailable' }
    }
    try {
      storage.setItem(LOCAL_SESSION_KEY, raw)
      expectedPrimary = raw
    } catch {
      // expectedBackup already records our successful backup write, so retrying
      // after a failed primary write does not mistake it for another tab's edit.
      return { status: 'write-failed' }
    }
    try {
      if (!matchesBaseline(storage)) return conflict()
    } catch {
      return { status: 'unavailable' }
    }
    cached = { payload: decoded.envelope.payload, status: 'loaded', savedAt: decoded.envelope.savedAt }
    cachedRaw = raw
    return { status: 'saved', savedAt: decoded.envelope.savedAt }
  }

  return { load, save }
}
