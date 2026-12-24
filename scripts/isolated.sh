#!/usr/bin/env bash
# Run in Git Bash on Windows, or in an existing Conda-capable Bash shell.
# This script is executed, not sourced. All settings die with the child process.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$root"
work=${QITS_RUNTIME_HOME:-"$(dirname -- "$root")/.runtime"}
action=${1:-start}
case "$action" in
  build|verify|audits|samples|gallery|start|dev|check|recompute|sdk|bench|compiler|composer|interference|moves|decision|gaps|sweep|ry|probes|omit|stability|research|cloud) ;;
  *) printf '%s\n' 'Usage: bash scripts/isolated.sh [build|verify|audits|samples|gallery|start|dev|check|sdk|bench|compiler|composer|interference|moves|decision|gaps|sweep|ry|probes|omit|stability|research|cloud|recompute REPORT.json|DEMO.html]' >&2; exit 2 ;;
esac
if command -v cygpath >/dev/null 2>&1; then work=$(cygpath -u "$work"); fi
mkdir -p "$work"/{cache/npm,cache/pip,conda-envs,pkgs,tmp}
work=$(cd -- "$work" && pwd -P)
host_dir() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi
}
runtime=$(host_dir "$work")
export CONDA_PKGS_DIRS="$runtime/pkgs" CONDA_ENVS_PATH="$runtime/conda-envs"
export CONDA_REGISTER_ENVS=false CONDA_SHORTCUTS=false CONDA_NOTIFY_OUTDATED_CONDA=false
export CONDA_AUTO_UPDATE_CONDA=false CONDA_REPORT_ERRORS=false
export TMP="$runtime/tmp" TEMP="$runtime/tmp" TMPDIR="$runtime/tmp"
export PYTHONNOUSERSITE=1 PYTHONUTF8=1 PYTHONDONTWRITEBYTECODE=1 PIP_CACHE_DIR="$runtime/cache/pip"
export npm_config_cache="$runtime/cache/npm" npm_config_update_notifier=false npm_config_fund=false
export NODE_OPTIONS=--use-system-ca PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
prefix="$work/conda"
if [[ ! -f "$prefix/conda-meta/history" ]]; then
  command -v conda >/dev/null || { echo 'Conda is required to create the project prefix.' >&2; exit 1; }
  conda env create --yes --no-default-packages --prefix "$runtime/conda" --file environment.yml
fi
if [[ -f "$prefix/node.exe" && -f "$prefix/python.exe" ]]; then
  export PATH="$prefix:$prefix/Library/mingw-w64/bin:$prefix/Library/usr/bin:$prefix/Library/bin:$prefix/Scripts:$prefix/bin:$PATH"
elif [[ -x "$prefix/bin/node" && -x "$prefix/bin/python" ]]; then
  export PATH="$prefix/bin:$PATH"
else
  echo 'The selected Conda prefix is incomplete. Choose a fresh QITS_RUNTIME_HOME.' >&2
  exit 1
fi
hash -r
export QITS_EXPECT_PREFIX="$runtime/conda"
python - <<'PY'
import os, sys
from pathlib import Path
prefix = Path(os.environ['QITS_EXPECT_PREFIX']).resolve()
if sys.version_info[:2] != (3, 12) or not Path(sys.executable).resolve().is_relative_to(prefix):
    raise SystemExit('Expected Python 3.12 from the project prefix.')
PY
node --input-type=module - <<'JS'
import path from 'node:path'
const rel=path.relative(process.env.QITS_EXPECT_PREFIX,process.execPath)
if(process.versions.node.split('.')[0]!=='24'||rel.startsWith('..')||path.isAbsolute(rel))throw Error('Expected Node 24 from the project prefix.')
JS
export QITS_COMPILER_LIB="$runtime/compiler/lib"
export QITS_CLOUD_LIB="$runtime/cloud/lib" QITS_CLOUD_HOME="$runtime/cloud/ledger"
export QITS_CLOUD_PYTHON=$(python -c 'import sys; print(sys.executable)' | tr -d '\r')
case "$action" in
  audits)
    export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 RAYON_NUM_THREADS=2 QISKIT_PARALLEL=FALSE
    out=test-results/references
    mkdir -p "$out"
    for item in sdk bench composer research interference moves decision gaps sweep ry probes omit stability; do
      name=$item
      if [[ "$item" == composer ]]; then name=composer-physics; fi
      printf 'Checking %s ... ' "$item"
      if ! bash scripts/isolated.sh "$item" >"$out/$name.json"; then
        echo "failed, see $out/$name.json" >&2
        exit 1
      fi
      python - "$out/$name.json" "audit/$name.json" <<'PY'
import json, sys
from pathlib import Path
result, reference = map(Path, sys.argv[1:])
actual = json.loads(result.read_bytes())
if not actual:
    raise SystemExit("Empty reference result")
if reference.is_file() and json.loads(reference.read_bytes()) == actual:
    print("passed, identical JSON")
else:
    print(f"passed, compare environment and values in {result} and {reference}")
PY
    done
    exit ;;
  interference|moves|decision|gaps|sweep|ry|probes|omit)
    if [[ ! -d "$work/compiler/lib/qiskit" ]]; then
      python -m pip install --only-binary=:all: --no-compile --disable-pip-version-check --target "$runtime/compiler/lib" -r tools/requirements-compiler.txt >&2
    fi
    PYTHONPATH="$runtime/compiler/lib" python "tools/${action}_reference.py"
    exit ;;
  cloud|compiler|composer)
    if [[ ! -d "$work/cloud/lib/cqlib_tianyan" ]]; then
      python -m pip install --only-binary=:all: --no-compile --disable-pip-version-check --target "$runtime/cloud/lib" -r tools/requirements-cloud.txt >&2
    fi
    PYTHONPATH="$runtime/cloud/lib" python -c 'import cqlib,cqlib_tianyan;print("Tianyan bridge ready", cqlib_tianyan.__version__)' >&2
    if [[ "$action" != cloud && ! -d "$work/compiler/lib/qiskit" ]]; then
      python -m pip install --only-binary=:all: --no-compile --disable-pip-version-check --target "$runtime/compiler/lib" -r tools/requirements-compiler.txt >&2
    fi
    if [[ "$action" != cloud ]]; then
      sep=:
      if command -v cygpath >/dev/null 2>&1; then sep=';'; fi
      export PYTHONPATH="$runtime/cloud/lib$sep$runtime/compiler/lib"
      python -c 'import cqlib,qiskit;print("Compilers ready",cqlib.__version__,qiskit.__version__)' >&2
      if [[ "$action" == composer ]]; then python tools/composer_reference.py; fi
    fi
    exit ;;
  sdk|bench|stability|research)
    if [[ ! -d "$work/qa/sdk/cqlib" ]]; then
      python -m pip install --only-binary=:all: --no-compile --disable-pip-version-check --target "$runtime/qa/sdk" -r tools/requirements-sdk.txt >&2
    fi
    if [[ "$action" == research ]]; then
      PYTHONPATH="$runtime/qa/sdk" python tests/research_reference.py
    elif [[ "$action" == stability ]]; then
      PYTHONPATH="$runtime/qa/sdk" python tools/stability_reference.py
    elif [[ "$action" == bench ]]; then
      PYTHONPATH="$runtime/qa/sdk" python tools/bench_reference.py
    else
      PYTHONPATH="$runtime/qa/sdk" python tools/check_cqlib.py
    fi
    exit ;;
  recompute) node tools/check-report.mjs "${2:?Provide a JSON report or a standalone HTML experiment}"; exit ;;
  start) if [[ -f dist/build.json ]]; then exec node server/start.mjs; fi ;;
esac
npm ci --no-audit
case "$action" in
  build) npm run build ;;
  verify) npm run verify ;;
  samples|gallery)
    npm run build
    npm run "$action"
    ;;
  check) npm run check ;;
  dev) npm run dev ;;
  start) npm run build; exec node server/start.mjs ;;
esac
