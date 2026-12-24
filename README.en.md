# Q-ITS · Quantum Inquiry Tutoring Studio

[简体中文](README.md) · [Interactive Pages](https://yuxuan6426.github.io/q-its-studio/?lang=en) · [Hosted Studio](https://qits.yuxuan.wiki/#play) · [Quick Start](docs/quickstart.en.md) · [Agent Reuse](docs/agent-reuse.en.md) · [AGENTS.md](AGENTS.md) · [llms.txt](llms.txt)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner.en.dark.svg">
  <img alt="Q-ITS: H, CX and Z flip Bell-state phase so ideal XX readout peaks shift from 00/11 to 01/10." src="docs/images/banner.en.svg" width="100%">
</picture>

**Build quantum circuits beat by beat like a musical score — reveal hidden phase, verify every edit locally, and compare with real superconducting hardware records.**

A single Z-basis histogram hides relative phase: two physically distinct circuits can produce identical bar charts. **Q-ITS (Quantum Inquiry Tutoring Studio)** brings an offline-first, zero-key 1–6 qubit composer into the browser, uniting beat-by-beat state-vector evolution, arbitrary measurement-basis switching, locally verified AI edit diffs, and reproducible Tianyan-176 raw-count archives in one workspace.

- **Start in Seconds with Zero Keys** · [Open Hosted Studio](https://qits.yuxuan.wiki/#play) · [Try the Live Phase Lab](https://yuxuan6426.github.io/q-its-studio/?lang=en)  
  Compose circuits, omit gates, sample locally, solve gap puzzles, and inspect archived hardware runs entirely in the browser — no account, API key, or cloud credits required.
- **Physics-Verified Assistance** · [System Architecture](#architecture--data-boundaries) · [Offline Recomputation](docs/offline-checks.md)  
  Every natural-language edit proposed by the optional assistant is re-simulated locally and diffed beat by beat; models can never submit quantum cloud jobs on your behalf.
- **Built for AI Agents to Reuse** · [Agent Reuse Handbook](docs/agent-reuse.en.md) · [AGENTS.md](AGENTS.md) · [llms.txt](llms.txt)  
  Ships with standard agent discovery files, an offline verification CLI, the `qits.edit.2` JSON score schema, and single-file offline HTML builders so coding agents can launch, audit, or reuse the core cleanly.

> Language scope: the hosted interactive studio UI and most detailed lab notes are in Simplified Chinese; full English documentation covers the README, interactive GitHub Pages site, quick start, architecture boundaries, agent reuse handbook, and all 8 light/dark blueprint SVGs.

---

## Try Four Things in Three Minutes

1. **Change the basis to reveal phase** · [Open Truth-Table Blind Spot](https://qits.yuxuan.wiki/#research/truth)  
   Set the input to `0+`, measure `ZZ`, then switch to `XX`. Both circuits light up only `00` and `11` in `ZZ`; in `XX`, one stays at `00 / 11` while the other flips to `01 / 10`. Pure ideal math in your browser, no keys needed.
2. **Omit a gate and watch cancellation happen** · [Open 三轨合奏](https://qits.yuxuan.wiki/#play) · [How Omit-Gate Works](docs/omit.md)  
   In the default 3-wire score (`Q0` is the top wire and rightmost bit), mute `X` on beat 2 in 拆门试听 to watch peaks shift from `000 / 111` to `011 / 100`, then mute `X` on beat 4 as well to watch the original peaks return.
3. **Complete an unfinished circuit** · [Author a Gap Puzzle](docs/gap-puzzles.md)  
   Place an unconnected `CX` on `Q0` beat 7 and trigger 一键调优并试跑. Q-ITS proposes a target wire, cancels redundant gates, and runs equivalence checks from the completed circuit; every guess is reversible.
4. **Describe an outcome, verify beat by beat** · [How Assistant Checks Work](docs/assistant.md) · [Importable Phase Scores](docs/assets.md)  
   Request a 70/30 split on `001` and `110` (“只让 001 和 110 亮，概率 7 比 3”), then ask to shift the relative phase by 180° while keeping probabilities unchanged. Scrub 改动对照 to find the exact first beat where the two drafts diverge.

![Three-qubit composer, beat-by-beat probabilities, and diff view in the Simplified Chinese studio UI](docs/images/studio.png)

More visual walkthroughs: [24s Studio GIF](docs/images/roll.gif) · [70/30 Revision Diff](docs/images/duet.png) · [Guided First Lesson](https://qits.yuxuan.wiki/?lesson=1) · [Offline Gallery Guide](docs/assets.md)

---

## Follow a circuit repair, round by round

[Replay the example](https://yuxuan6426.github.io/q-its-studio/#repair) · [Open the studio](https://qits.yuxuan.wiki/#play) · [Inspect the two circuits and counts](docs/examples/repair.json)

Ask for `010` and `101` with a 60/40 split and a +90° relative phase. The first draft produced four equally likely outcomes. After receiving the mismatch, the model returned a corrected target. Q-ITS synthesized five gates locally and verified the state and compiled circuit. An independent Tianyan full-state simulation returned **1,243 and 805** counts in 2,048 shots. Phase is checked before measurement. Z-basis counts alone cannot establish it.

Open **改稿记录** to compare gates, readout axes and probabilities. Shared public and personal-key sessions require opt-in for a second model call. A failed draft can fall back to local synthesis. Cloud submission always requires a separate action.

## Real Hardware Archives: Simulator vs. Tianyan-176

Two archived experiments from the Tianyan quantum cloud are bundled directly in this repository (two inputs per study, 512 shots per input, 1,024 shots per backend). Each decision rule was fixed before execution, and every raw count can be inspected online or recomputed offline without consuming cloud quota.

- **Study A · The Phase a Truth Table Missed** · [Replay Study](https://qits.yuxuan.wiki/#research/truth) · [Design Notes](docs/input-checks.md) · [Raw Counts](src/content/sign-study.json)  
  For input `0+` measured in `XX`, equal bits classify circuit A and unequal bits classify circuit B: the full-state simulator scored **1,024 / 1,024**, while Tianyan-176 hardware scored **464 / 1,024**. Both the original rule and follow-up controls are preserved intact.
- **Study B · Same 75% in Z, Two Distinct Rotations** · [Replay Study](https://qits.yuxuan.wiki/#research/rotation) · [Method](docs/ry-study.md) · [Raw Counts](src/content/ry-study.json)  
  `RY(120°)` and `RY(240°)` both predict a 75% chance of measuring `1` in `Z`. Measuring in `X` under a pre-registered rule classified **966 / 1,024** simulator shots and **935 / 1,024** Tianyan-176 hardware shots correctly.

The two studies differ in state preparation, physical qubit mapping, and circuit depth, so accuracy rates apply strictly to their archived batches. Open the [Notebook](https://qits.yuxuan.wiki/#book/samples) to inspect native QCIS instructions, qubit paths, and counts side by side, or export a [standalone offline comparison HTML](docs/pocket.md).

---

## AI-Native Entry: Hand Tasks Straight to Your Coding Agent

Q-ITS ships a machine-readable discovery chain ([`AGENTS.md`](AGENTS.md) → [`llms.txt`](llms.txt) → [`docs/agent-reuse.en.md`](docs/agent-reuse.en.md)) designed for Google Antigravity, Codex, Claude Code, and Cursor. Copy any prompt below — every prompt targets a fixed permanent directory with zero-key defaults and explicit public repository paths.

<details open>
<summary><strong>Scenario 1 · Build and Launch Locally in an Isolated Environment (Zero Keys)</strong></summary>

> Check the permanent directory `~/Projects/q-its-studio` (using Git Bash home on Windows). If missing, clone the `main` branch of https://github.com/yuxuan6426/q-its-studio there; if present, verify the remote and preserve local changes. Do not use temporary or dated session folders. Read `AGENTS.md` and `docs/quickstart.en.md`, build the isolated project Conda environment with `bash scripts/isolated.sh build`, and launch on loopback (`127.0.0.1`) only via `bash scripts/isolated.sh start`. Leave all model and cloud keys unset and make no external model or quantum cloud calls. Verify `/api/health` matches `dist/build.json` and return the local composer and truth-table study links.

</details>

<details>
<summary><strong>Scenario 2 · Recompute Tianyan-176 Raw Counts Offline</strong></summary>

> Use the `main` branch of https://github.com/yuxuan6426/q-its-studio in the permanent directory `~/Projects/q-its-studio` (preserving existing local edits). Read `docs/agent-reuse.en.md`, `docs/input-checks.md`, and `src/content/sign-study.json`. Select only the `primary` batches with input `0+` and readout `XX`, count equal bits for circuit A and unequal bits for circuit B for both `tianyan_sw` and `tianyan176`, and run `bash scripts/isolated.sh recompute audit/example.json`. Report the four raw counts, exact arithmetic, and scope limitations without submitting any cloud job.

</details>

<details>
<summary><strong>Scenario 3 · Author a Custom Circuit JSON & Export Standalone Offline HTML</strong></summary>

> In the permanent directory `~/Projects/q-its-studio` (from https://github.com/yuxuan6426/q-its-studio), read `docs/agent-reuse.en.md` and `docs/examples/phase-a.json`. Create a valid `qits.edit.2` 3-qubit circuit JSON whose ZZZ distribution is symmetric while a single Z gate flips XXX parity, validate it with `node tools/check-report.mjs`, and run `bash scripts/isolated.sh samples` to build and verify the three standalone offline HTML files (including `hardware.html`). Return the paths to the JSON score and HTML files without contacting external models or quantum clouds.

</details>

<details>
<summary><strong>Scenario 4 · Reuse Q-ITS Physics & Verification Modules Under Apache-2.0</strong></summary>

> Read `AGENTS.md`, `docs/agent-reuse.en.md`, `NOTICE`, and `THIRD_PARTY_NOTICES.md` in https://github.com/yuxuan6426/q-its-studio, then inspect `src/composer/wave.ts`, `src/composer/observe.ts`, and `tools/replay.mjs`. Propose a minimal Apache-2.0 integration plan for bringing Q-ITS's state-vector evolution, arbitrary-basis projection, and offline JSON verifier into my current repository, including attribution files and local unit test commands.

</details>

---

## Agent Reuse & Integration Chains

- **Discovery & Protocol Chain** · [`AGENTS.md`](AGENTS.md) · [`llms.txt`](llms.txt) · [`docs/agent-reuse.en.md`](docs/agent-reuse.en.md)  
  Defines operational boundaries, workspace maps, local API constraints, JSON schemas, and prompt templates; GitHub Pages mirrors [`/llms.txt`](https://yuxuan6426.github.io/q-its-studio/llms.txt).
- **Offline Verification & Handout Chain** · [`tools/check-report.mjs`](tools/check-report.mjs) · [`scripts/pocket-samples.mjs`](scripts/pocket-samples.mjs) · [`docs/offline-checks.md`](docs/offline-checks.md)  
  Validates 18+ exported JSON and single-file HTML formats offline (exit `0`/`1`) and runs 13 independent Python numerical reference audits via `bash scripts/isolated.sh audits`.
- **Local API & Modular Core Chain** · [`server/app.mjs`](server/app.mjs) · [`docs/examples/phase-a.json`](docs/examples/phase-a.json) · [`src/composer/`](src/composer) · [`src/lab/`](src/lab)  
  Exposes loopback endpoints (`/api/health`, `/api/compile`, `/api/prepare`, `/api/arrange`), the `qits.edit.2` score format, and decoupled TypeScript physics engines ready for Apache-2.0 reuse.

---

## Architecture & Data Boundaries

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow.en.dark.svg">
  <img alt="Q-ITS three-layer architecture blueprint: zero-key browser core, AI-native and agent reuse layer, and explicit cloud/model boundaries." src="docs/images/flow.en.svg" width="100%">
</picture>

- **01 · Zero-Key Browser Core** · [Multi-Qubit Method](docs/composer-method.md) · [Readout Basis Lab](docs/readout-lab.md)  
  Handles 1–6 qubits, up to 64 beats and 64 logical gates, live phase evolution, local equivalence checks, ideal audio mapping, and offline caching right in the browser.
- **02 · AI-Native & Agent Reuse Layer** · [Agent Reuse Handbook](docs/agent-reuse.en.md) · [Offline Checks](docs/offline-checks.md)  
  Uses `scripts/isolated.sh` to keep Node 24 / Python 3.12 runtimes isolated in `../.runtime`, wiring together offline recomputation, 13 numerical audits, portable HTML packaging, and loopback APIs.
- **03 · Explicit External Boundaries (Opt-In)** · [Architecture & Data](docs/engineering.en.md) · [Public Hosting & Quotas](deploy/README.md) · [Receipt Recovery](docs/cloud-recovery.md)  
  The optional assistant supports local rules, a shared endpoint, or direct browser-worker BYOK — edits apply only after human approval. Tianyan cloud simulators and Tianyan-176 hardware run only upon explicit user confirmation with local quota caps; models cannot submit jobs.

---

## Run Locally & Reproduce Offline

Requires Git, Conda, and Bash (use Git Bash on Windows). The first build creates an isolated Node 24 + Python 3.12 prefix under `../.runtime` without modifying global environments.

```bash
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"
bash scripts/isolated.sh build
bash scripts/isolated.sh start
```

Open [http://127.0.0.1:43189/#play](http://127.0.0.1:43189/#play) to start composing ([ports, cache, and troubleshooting](docs/quickstart.en.md)).

Reproduce standalone experiments and independent physics checks without launching a browser:

```bash
# Build 3 standalone offline HTML demos and recompute the hardware comparison
bash scripts/isolated.sh samples
bash scripts/isolated.sh recompute test-results/pocket/hardware.html

# Run all 13 independent Python numerical reference audits (no cloud submissions)
bash scripts/isolated.sh audits
```

> Verification scope: automated checks cover application logic, synthetic inputs, and archived device records. No human participant studies were conducted and no classroom learning gains are claimed. Full browser regression requires a preinstalled matching Chromium runtime (see [Verification Notes](docs/verification.md)).

---

## Contribute & License

- [Contributing Guide](CONTRIBUTING.md) · [Security Policy](SECURITY.md) · [Archive Provenance](docs/archive.md)
- [Apache-2.0 License](LICENSE) · [NOTICE](NOTICE) · [EMLab & Third-Party Notices](THIRD_PARTY_NOTICES.md)
