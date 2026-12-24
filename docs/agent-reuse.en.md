# Agent Reuse & Integration Chains

[简体中文](agent-reuse.md) · [Home](../README.en.md) · [AGENTS.md](../AGENTS.md) · [llms.txt](../llms.txt) · [Hosted Studio](https://qits.yuxuan.wiki/#play) · [Interactive Pages](https://yuxuan6426.github.io/q-its-studio/)

Q-ITS is both a human-friendly quantum circuit studio and a **zero-key, contract-first, offline-verifiable** engineering library. Any coding agent (Google Antigravity, Codex, Claude Code, Cursor) or automation script can bootstrap, verify, drive, or reuse Q-ITS components under Apache-2.0 through four explicit chains.

## Standard Discovery Entrypoints

Read these files in order to acquire full operational context with minimal tokens:

1. **[`AGENTS.md`](../AGENTS.md)** — Hard operational boundaries, workspace map, deterministic commands, and task routing.
2. **[`llms.txt`](../llms.txt)** (also mirrored on GitHub Pages at [`https://yuxuan6426.github.io/q-its-studio/llms.txt`](https://yuxuan6426.github.io/q-its-studio/llms.txt)) — Machine-readable index of canonical public URLs.
3. **This guide (`docs/agent-reuse.en.md`)** — Four executable chains, local HTTP/JSON schemas, and copyable prompts.

---

## Chain 1 · Isolated Local Bootstrap & Health Check

Spin up a reproducible local instance bound to `127.0.0.1` only, without mutating global Node/Python environments or setting any API keys.

```bash
# 1. Clone into a fixed permanent directory (never inside temp or dated session folders)
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"

# 2. Create the isolated Conda prefix (Node 24 + Python 3.12 in ../.runtime) and build
bash scripts/isolated.sh build

# 3. Start the loopback server (default 127.0.0.1:43189; override via QITS_PORT)
bash scripts/isolated.sh start
```

**Verification checkpoint**: Call `GET http://127.0.0.1:43189/api/health` and confirm HTTP `200` plus an exact match between `content` and the digest recorded in `dist/build.json`:

```json
{
  "application": "q-its",
  "version": "2.0.0",
  "revision": "...",
  "content": "<sha256-digest>",
  "model": "local"
}
```

Use `GET http://127.0.0.1:43189/api/capabilities` to inspect whether optional local compilers (Cqlib / Qiskit) or cloud adapters are configured.

---

## Chain 2 · Offline Physics Replay & Standalone HTML Export

This entire chain runs with zero browser UI, zero model endpoints, and zero cloud jobs — ideal for scientific reproducibility, classroom handout generation, and CI checks.

### 1. Recompute Exported JSON & Standalone Pocket HTML

[`tools/check-report.mjs`](../tools/check-report.mjs) uses only repository code and Node 24 built-ins to verify 18+ export formats (full list in [`docs/offline-checks.md`](offline-checks.md)). Exit `0` confirms verification; exit `1` flags any mismatch or malformed payload.

```bash
# Run directly with the project's Node 24 binary
node tools/check-report.mjs audit/example.json

# Or invoke through the isolated environment wrapper
bash scripts/isolated.sh recompute test-results/pocket/hardware.html
```

### 2. Build Portable Single-File HTML Demos & Full Offline Gallery

```bash
# Generate 3 standalone HTML files (composer, gap challenge, hardware comparison) and verify them
bash scripts/isolated.sh samples
# Output: test-results/pocket/{piano,challenge,hardware}.html

# Generate the complete portable offline gallery with interactive comparisons and CSV/JSON exports
bash scripts/isolated.sh gallery
# Entrypoint: test-results/gallery/index.html
```

### 3. Run All 13 Independent Python Numerical Audits

```bash
bash scripts/isolated.sh audits
```

Runs `sdk`, `bench`, `composer`, `research`, `interference`, `moves`, `decision`, `gaps`, `sweep`, `ry`, `probes`, `omit`, and `stability` sequentially, writes outputs to `test-results/references/*.json`, and compares them against the checked-in baselines in [`audit/`](../audit) without submitting any cloud task.

---

## Chain 3 · Local HTTP API & JSON Data Contracts

### 1. Loopback Server Contract ([`server/app.mjs`](../server/app.mjs))

The server binds exclusively to `127.0.0.1` and enforces strict same-origin and payload-size checks:
- `Host` must match `127.0.0.1:<port>`.
- Every `POST` request requires `Origin: http://127.0.0.1:<port>` and `Content-Type: application/json`.
- When model credentials are unset, assistant routes degrade cleanly to deterministic local fallbacks.

| Endpoint | Method / Limit | Purpose & Boundary |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Application version, revision, static content digest, and model mode (`local` / `configured`) |
| `/api/capabilities` | `GET` | Availability flags for optional local model, Cqlib / Qiskit compilers, and cloud adapter |
| `/api/resources` | `GET` | On-demand status of 6 Tianyan backends (cached 5 min; never submits jobs) |
| `/api/compile` | `POST` ≤ 12 KB | Compiles a `score` via optional local Cqlib / Qiskit and checks matrix equivalence (no cloud key) |
| `/api/prepare` | `POST` ≤ 6.8 KB | Synthesizes a local state-preparation score from a probability/phase sketch (no cloud key) |
| `/api/arrange` | `POST` ≤ 12 KB | Assistant edit proposals; every edit is locally re-verified; returns `{ "idea": null }` when offline |
| `/api/guide` | `POST` ≤ 6.8 KB | Lab & archive inquiry coaching; returns deterministic local guidance when offline |
| `/api/jobs` · `/api/perform` | `POST` ≤ 2 KB / 30 KB | Cloud submission only after explicit human confirmation and configured local quotas; agents must not auto-invoke |

### 2. Score Interchange Format (`qits.edit.2`)

Agents can generate or edit valid `qits.edit.2` JSON files that users can import directly via the studio's Save/Load dialog or verify with [`tools/check-report.mjs`](../tools/check-report.mjs). Reference examples: [`docs/examples/phase-a.json`](examples/phase-a.json) (70/30 in-phase) and [`docs/examples/phase-b.json`](examples/phase-b.json) (70/30 with 180° relative phase).

```json
{
  "format": "qits.edit.2",
  "score": {
    "n": 3,
    "steps": 8,
    "axes": ["Z", "Z", "Z"],
    "notes": [
      { "op": "RY", "q": 0, "at": 0, "to": -1, "deg": 66.42182152179817 },
      { "op": "Z",  "q": 0, "at": 1, "to": -1, "deg": 0 },
      { "op": "CX", "q": 0, "at": 2, "to": 1,  "deg": 0 }
    ]
  },
  "settings": { "bpm": 104, "mix": "blend", "objective": null }
}
```

Field rules: `n` is the qubit count (`1–6`; `Q0` is the top track and the rightmost bit in measurement strings); `steps` ≤ `64`; `axes` sets each wire's readout basis (`Z`, `X`, or `Y`); `notes` holds up to `64` gates (`to = -1` for single-qubit gates, target wire index for controlled gates, `deg` used by rotation gates).

### 3. Archived Tianyan Hardware Datasets

Raw simulator and hardware measurement batches are checked into `src/content/` for offline statistical verification:

- **[`src/content/sign-study.json`](../src/content/sign-study.json)** — Truth-table blind-spot study: `batches[]` keyed by `type`, `backend` (`tianyan_sw` / `tianyan176`), `shots: 512`, and `rows[]` (`input`, `axis`, `side: "A"|"B"`, `qcis`, `counts: [c00, c01, c10, c11]`).
- **[`src/content/ry-study.json`](../src/content/ry-study.json)** — Single-qubit RY rotation study: `batches[]` keyed by `stage: "scan"`, `backend`, `basis: "Z"|"X"`, `shots: 512`, and `rows[]` (`deg`, `counts: [c0, c1]`, `qcis`).
- **[`src/content/runs.json`](../src/content/runs.json)** — 10 guided-lesson ZZ runs across 5 Tianyan backends with SHA-256 provenance (see [`docs/data.md`](data.md)).

---

## Chain 4 · Reusing TypeScript Core Modules (Apache-2.0)

External teaching apps, physics web labs, or agent toolchains can extract and adapt the decoupled TypeScript core while retaining [`LICENSE`](../LICENSE), [`NOTICE`](../NOTICE), and [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md):

- **Circuit & State-Vector Core ([`src/composer/`](../src/composer))**
  - `score.ts`, `wave.ts`, `distribution.ts`: score validation, beat-by-beat complex amplitude evolution, and ideal probabilities.
  - `observe.ts`, `distinguish.ts`, `omit.ts`: per-wire basis projection, trace distance, and omit-gate comparison.
  - `scoreDiff.ts`, `copilot.ts`, `compiler.ts`: beat-level edit diffs, target verification, and local gate decomposition checks.
  - `music.ts`: deterministic audio mapping of ideal quantum states.
- **Experiment Analytics & Hardware Archive Core ([`src/lab/`](../src/lab))**
  - `engine.ts`, `simulators.ts`: native-gate simulation, Clifford stabilizer rewrites, and readout-noise modeling.
  - `signStudy.ts`, `ryStudy.ts`, `stability.ts`, `notebook.ts`: fixed-rule classifiers, Wilson intervals, and side-by-side run inspection.
- **Standalone Offline Packager ([`src/pocket/`](../src/pocket))**
  - Embeds scores, gap challenges, or paired experiment records into self-contained single-file HTML handouts.

---

## Ready-to-Copy AI-Native Prompts

Paste any prompt below into Google Antigravity, Codex, Claude Code, or Cursor:

### Scenario 1 · Isolated Local Build & Launch

> Check the permanent directory `~/Projects/q-its-studio` (using Git Bash home on Windows). If missing, clone the `main` branch from https://github.com/yuxuan6426/q-its-studio there; if present, verify the remote and preserve local changes. Do not use temporary or dated session folders. Read `AGENTS.md` and `docs/quickstart.en.md`, run `bash scripts/isolated.sh build` and `bash scripts/isolated.sh start` on loopback (`127.0.0.1`) only, leave all keys unset, and make no model or cloud calls. Confirm `/api/health` matches `dist/build.json` and return the local links to the composer and truth-table study.

### Scenario 2 · Zero-Key Tianyan-176 Archive Recomputation

> Use the `main` branch of https://github.com/yuxuan6426/q-its-studio in the permanent directory `~/Projects/q-its-studio` (preserving existing local edits). Read `docs/agent-reuse.en.md`, `docs/input-checks.md`, and `src/content/sign-study.json`. Select only the `primary` batches with input `0+` and readout `XX`, count equal bits for circuit A and unequal bits for circuit B for both `tianyan_sw` and `tianyan176`, and also run `bash scripts/isolated.sh recompute audit/example.json`. Report the four raw counts, exact arithmetic, and scope limitations without submitting any cloud job.

### Scenario 3 · Author a Custom Circuit & Export Offline HTML Kits

> In the permanent directory `~/Projects/q-its-studio` (cloned from https://github.com/yuxuan6426/q-its-studio), read `docs/agent-reuse.en.md` and `docs/examples/phase-a.json`. Author a valid `qits.edit.2` 3-qubit circuit JSON whose ZZZ distribution stays symmetric while a single Z gate flips parity in XXX, validate it with `node tools/check-report.mjs`, and run `bash scripts/isolated.sh samples` to build and verify the three standalone offline HTML experiments. Return the paths to the JSON score and all three HTML files without contacting external models or quantum clouds.

### Scenario 4 · Integrate Q-ITS Physics Modules into Another Project

> Read `AGENTS.md`, `docs/agent-reuse.en.md`, `NOTICE`, and `THIRD_PARTY_NOTICES.md` in https://github.com/yuxuan6426/q-its-studio, then inspect `src/composer/wave.ts`, `src/composer/observe.ts`, and `tools/replay.mjs`. Propose a minimal Apache-2.0 integration plan to reuse Q-ITS's state-vector evolution, basis projection, and offline JSON replay verifier inside my current project, including required attribution files and local unit tests.
