# Q-ITS · Interactive Product Site (`gh-pages`)

[简体中文](README.md) · [Live Pages](https://yuxuan6426.github.io/q-its-studio/?lang=en) · [Main Repository](https://github.com/yuxuan6426/q-its-studio/tree/main) · [Hosted Studio](https://qits.yuxuan.wiki/#play) · [llms.txt](llms.txt)

This orphan branch hosts the zero-dependency static product site for Q-ITS (Swiss Blueprint A2 design). It combines an interactive `H + CX + Z` two-qubit phase experiment, verifiable Tianyan-176 raw-count arithmetic, language- and theme-synced pure-vector Figure 1 architecture SVGs, and a 4-scenario AI-Native prompt bay with zero external CDNs, fonts, models, or cloud calls.

## Replay a circuit repair

Open [the replay](https://yuxuan6426.github.io/q-its-studio/#repair). Switch between the rejected draft, the locally synthesized correction and 2,048 Tianyan simulator shots. Compare ideal probabilities with counts and inspect the [source example](https://github.com/yuxuan6426/q-its-studio/blob/main/docs/examples/repair.json). All three views work offline without keys or API calls. The cross-branch check also compares the replay data.

## Preview Locally

Run with Node 24 at the root of the `gh-pages` checkout:

```bash
node preview.mjs
```

Open [English](http://127.0.0.1:43219/?lang=en), [简体中文](http://127.0.0.1:43219/), or [English Dark](http://127.0.0.1:43219/?lang=en&theme=dark). Pass a port argument such as `node preview.mjs 43229` if needed. The preview server also serves [`llms.txt`](llms.txt).

<details>
<summary>Read-only verification prompt for your coding assistant</summary>

> Check the permanent directories ~/Projects/q-its-studio and ~/Projects/q-its-studio-pages for the main and gh-pages branches of https://github.com/yuxuan6426/q-its-studio, preserving local edits. Run node verify.mjs ../q-its-studio inside the pages checkout to recompute all 728 ideal probabilities from 0° to 90° and confirm byte-level parity with the archived Tianyan-176 counts, all four flow SVGs, and LICENSE. Make no model or cloud calls.

</details>

## Verify Numbers & Cross-Branch Parity

- [`experiment.js`](experiment.js): analytical probabilities for simultaneous Z-to-X readout rotation plus bundled Tianyan archive counts.
- [`sign-study.json`](https://github.com/yuxuan6426/q-its-studio/blob/main/src/content/sign-study.json) & [`ry-study.json`](https://github.com/yuxuan6426/q-its-studio/blob/main/src/content/ry-study.json): canonical source datasets in `main`.
- Run `node verify.mjs` to independently project and verify all 728 outcomes across 0°–90°. Pass a checkout of `main` (`node verify.mjs <main-dir>`) to additionally verify archived counts, all four `flow*.svg` diagrams, and `LICENSE`.

[Apache-2.0 License](LICENSE) · [NOTICE](NOTICE)
