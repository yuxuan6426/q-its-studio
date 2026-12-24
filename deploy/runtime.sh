#!/usr/bin/env bash
# Prepare an isolated Linux prefix as the installation user, outside the release tree.
set -euo pipefail
cd "$(dirname "$0")/.."
work=${QITS_RUNTIME_HOME:-/srv/qits/runtime}
[[ "$work" = /* && "$work" != / ]] || exit 2
umask 022
mkdir -p "$work"/{pkgs,envs,tmp,pip}
export CONDA_PKGS_DIRS="$work/pkgs" CONDA_ENVS_PATH="$work/envs"
export CONDA_REGISTER_ENVS=false CONDA_SHORTCUTS=false CONDA_AUTO_UPDATE_CONDA=false
export PIP_CACHE_DIR="$work/pip" TMPDIR="$work/tmp" PYTHONDONTWRITEBYTECODE=1 PYTHONNOUSERSITE=1
prefix="$work/conda"
if ! [[ -x "$prefix/bin/node" && -x "$prefix/bin/python" ]]; then
  conda env create --yes --no-default-packages --prefix "$prefix" --file environment.yml
fi
export PATH="$prefix/bin:$PATH"
"$prefix/bin/node" -e "if(process.versions.node.split('.')[0]!=='24'||!require('node:sqlite').DatabaseSync)process.exit(1)"
"$prefix/bin/python" -c "import sys;assert sys.version_info[:2]==(3,12)"
for name in cloud compiler;do
  dir="$work/$name"
  if ! [[ -e "$dir/.qits-ready" ]];then
    "$prefix/bin/python" -m pip install --only-binary=:all: --no-compile --disable-pip-version-check --target "$dir" -r "tools/requirements-$name.txt"
    touch "$dir/.qits-ready"
  fi
done
PYTHONPATH="$work/cloud:$work/compiler" "$prefix/bin/python" -c "import cqlib,cqlib_tianyan,qiskit; print('Q-ITS SDKs ready')"
