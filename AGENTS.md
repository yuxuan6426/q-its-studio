# AGENTS.md — Q-ITS Agent Operating Guide

> **Q-ITS (Quantum Inquiry Tutoring Studio)** is an offline-first quantum circuit composer, phase/basis inquiry lab, and reproducible hardware-archive workbench (`Apache-2.0`).
> Public repository: `https://github.com/yuxuan6426/q-its-studio`
> Interactive Pages: `https://yuxuan6426.github.io/q-its-studio/`
> Hosted App: `https://qits.yuxuan.wiki/`

Use this guide whenever an AI coding agent (Google Antigravity, Codex, Claude Code, Cursor, or automated script) clones, runs, audits, extends, or reuses Q-ITS.

## 1. Non-Negotiable Operational Boundaries

1. **Zero-key local default**: All core capabilities — circuit composition (1–6 qubits, up to 64 beats), beat-by-beat phase/probability inspection, audio mapping, seeded local sampling, gap puzzles, standalone offline HTML export, and Tianyan archive recomputation — work without API keys, accounts, or cloud credits. Never invent secrets or read credential files from outside explicit user-provided environment variables.
2. **No unauthorized cloud or model calls**: Never submit Tianyan quantum cloud jobs (`/api/jobs`, `/api/perform`) or invoke paid external LLM endpoints unless the user explicitly asks and supplies credentials. Model outputs cannot submit cloud jobs.
3. **Permanent workspace path**: Clone this repository into a fixed permanent directory (for example `~/Projects/q-its-studio` on macOS/Linux/Git Bash or `D:\Projects\q-its-studio` on Windows). Do not clone long-lived checkouts into temporary folders or dated session directories. Always check for an existing checkout and preserve local changes before acting.
4. **Loopback binding by default**: Run local preview services on `127.0.0.1` only (`QITS_PORT`, default `43189`). Public internet exposure requires the dedicated hardened configuration in [`deploy/README.md`](deploy/README.md).
5. **Preserve physical and provenance distinctions**: Keep ideal state-vector predictions, local seeded sampling, cloud simulations, and archived Tianyan-176 hardware measurements strictly separate. Never backfill missing hardware runs with simulated counts.

## 2. Repository Map

- `src/composer/` — Core TypeScript circuit score engine (`qits.edit.2`), state-vector & phase evolution, omit-gate analysis, basis projection, score diffing, sound mapping, gap puzzles, and local copilot rules.
- `src/lab/` — Two-qubit and multi-qubit native-gate simulation, readout-noise modeling, Wilson confidence intervals, study archives (`signStudy.ts`, `ryStudy.ts`, `stability.ts`), and notebook comparison logic.
- `src/pocket/` — Self-contained single-file offline HTML packager (`embedPocket`) for portable interactive demos, puzzles, and hardware comparisons.
- `src/studio/` & `src/components/` — Interactive React 19 UI (Simplified Chinese primary interface) and guided inquiry lesson.
- `src/content/` — Archived Tianyan simulator & Tianyan-176 raw-count datasets (`sign-study.json`, `ry-study.json`, `runs.json`, `phase-study.json`, `stability.json`, `premieres.json`, `bench.json`, `rotations.json`).
- `server/` — Zero-dependency Node 24 loopback HTTP server (`app.mjs`), local compiler pool (`compiler.mjs`), optional LLM adapters (`copilot.mjs`, `guide.mjs`, `model.mjs`), and Tianyan receipt ledger (`cloud.mjs`, `receipts.mjs`).
- `scripts/` — Isolated environment runner (`isolated.sh`), Windows preview helper (`preview.ps1`), offline demo/gallery builders (`pocket-samples.mjs`, `gallery.mjs`), and deterministic blueprint SVG generator (`diagram.mjs`).
- `tools/` — Zero-key offline report & HTML verifier (`check-report.mjs`, `replay.mjs`) plus 13 independent Python numerical reference scripts (`reference.py`, `*_reference.py`).
- `docs/` — Bilingual quickstart, engineering boundaries, Agent reuse handbook (`agent-reuse.md` / `agent-reuse.en.md`), study notes, and sample score JSONs (`docs/examples/phase-a.json`, `phase-b.json`).

## 3. Standard Deterministic Commands

Run from the repository root in Git Bash (Windows) or Bash (macOS/Linux) with Git and Conda available:

```bash
# Build & start local studio in isolated Conda runtime (Node 24 + Python 3.12 in ../.runtime)
bash scripts/isolated.sh build
bash scripts/isolated.sh start          # binds http://127.0.0.1:43189 (override with QITS_PORT)

# Offline recomputation (zero network, zero keys; exit 0 = verified, exit 1 = mismatch)
node tools/check-report.mjs audit/example.json
bash scripts/isolated.sh recompute test-results/pocket/hardware.html

# Export portable single-file offline HTML experiments & full gallery
bash scripts/isolated.sh samples        # writes test-results/pocket/{piano,challenge,hardware}.html
bash scripts/isolated.sh gallery        # writes test-results/gallery/index.html

# Tests & independent numerical audits
npm test                                # build + Node unit tests (within project Node 24 env)
npm run audit:physics                   # Python reference verification
bash scripts/isolated.sh audits         # runs all 13 independent numerical audits -> test-results/references/
bash scripts/isolated.sh verify         # full regression (requires preinstalled Playwright Chromium runtime)

# Regenerate all 8 bilingual light/dark Swiss Blueprint SVGs in docs/images/
npm run diagrams
```

## 4. Fast Task Routing for Agents

| User Goal | Start Here | Primary Command / Entry |
| :--- | :--- | :--- |
| Clone, build, and launch locally | [`docs/quickstart.md`](docs/quickstart.md) / [`docs/quickstart.en.md`](docs/quickstart.en.md) | `bash scripts/isolated.sh build && bash scripts/isolated.sh start` → verify `GET /api/health` |
| Reuse CLI, local HTTP API, JSON schemas, or TS core | [`docs/agent-reuse.md`](docs/agent-reuse.md) / [`docs/agent-reuse.en.md`](docs/agent-reuse.en.md) | Inspect `server/app.mjs`, `docs/examples/phase-a.json`, `src/composer/` |
| Verify exported JSON / pocket HTML / Tianyan counts | [`docs/offline-checks.md`](docs/offline-checks.md) | `node tools/check-report.mjs <file>` or `bash scripts/isolated.sh audits` |
| Generate shareable offline HTML lessons or demos | [`docs/assets.md`](docs/assets.md) & [`docs/pocket.md`](docs/pocket.md) | `bash scripts/isolated.sh samples` or `bash scripts/isolated.sh gallery` |
| Inspect security, cloud quotas, or deployment boundaries | [`docs/engineering.md`](docs/engineering.md) & [`deploy/README.md`](deploy/README.md) | Review `config/local.env.example` and `server/app.mjs` |
| Contribute code, tests, or archived study updates | [`CONTRIBUTING.md`](CONTRIBUTING.md) | Add a minimal reproduction test; never commit secrets, receipts, or `test-results/` |
