# Run your first circuit locally

[简体中文](quickstart.md) · [Home](../README.en.md) · [Agent Reuse](agent-reuse.en.md) · [Architecture](engineering.en.md) · [Hosted studio](https://qits.yuxuan.wiki/#play)

## Choose a permanent directory

Use a Bash shell where `git --version` and `conda --version` work. On Windows use Git Bash. The first installation needs access to conda-forge and npm. Clone into a fixed permanent directory and check for an existing checkout before running these commands so local edits are preserved.

```bash
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"
bash scripts/isolated.sh build
bash scripts/isolated.sh start
```

The script puts Node 24, Python 3.12 and package caches in `../.runtime`. It generates `node_modules`, `dist` and test output inside the checkout. Keep all of them out of version control. If other projects share the parent directory, set `export QITS_RUNTIME_HOME="$PWD/.runtime"` before your first build and keep that setting for later starts.

## Three checks

1. Open [health](http://127.0.0.1:43189/api/health). The `content` digest should match the one in `dist/build.json`.
2. Open the [composer](http://127.0.0.1:43189/#play). The initial 三轨合奏 score predicts 50% each for `000` and `111`. Click 本地运行 to see sampling variation.
3. In the [truth-table experiment](http://127.0.0.1:43189/#research/truth), compare ZZ and XX with input `0+`. Or select two archived runs in the [notebook](http://127.0.0.1:43189/#book/samples). Both activities work without credentials.

On first load, stay connected until 运行状态 shows the offline files are ready. The browser may evict cached files. Export drafts before clearing site data.

## Troubleshooting

- **Port in use.** Use `QITS_PORT=43199 bash scripts/isolated.sh start` and use 43199 in the links. Browser storage is separate for each port.
- **Old interface after pulling changes.** Stop your development server with Ctrl+C. Rebuild and restart, save drafts, then recheck the cache and version in 运行状态.
- **Cannot list models.** A personal endpoint needs HTTPS and browser CORS support. Entering a model ID manually can bypass an unavailable list. If chat also disallows CORS, choose local mode.
- **Portable demo.** Run `bash scripts/isolated.sh gallery`, then open `test-results/gallery/index.html` from a copy of the entire folder.
- **Development.** Read [Contributing](../CONTRIBUTING.md). The app runs without Playwright. Automated UI tests have extra prerequisites.

Leave model and cloud credentials empty until you have reviewed [what is sent](engineering.en.md). Public hosting requires a [separate deployment](../deploy/README.md).
