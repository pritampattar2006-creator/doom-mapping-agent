# Usage: source ./env.sh   (keeps every download, cache and temp file inside the project)
ROOT="$(cygpath -m "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" 2>/dev/null || (cd "$(dirname "${BASH_SOURCE[0]}")" && pwd))"
D="$ROOT/.devforge"
export UV_CACHE_DIR="$D/cache/uv"
export UV_PYTHON_INSTALL_DIR="$D/python"
export UV_PYTHON_INSTALL_REGISTRY=0
export UV_PYTHON_INSTALL_BIN=0
export UV_PYTHON_PREFERENCE=only-managed
export PYTHONUTF8=1   # the validator prints symbols the default Windows console encoding cannot
export TORCH_HOME="$D/cache/torch"
export HF_HOME="$D/cache/huggingface"
export PIP_CACHE_DIR="$D/cache/pip"
export TMP="$D/tmp" TEMP="$D/tmp" TMPDIR="$D/tmp"
export PATH="$(cygpath -u "$D/uv" 2>/dev/null || echo "$D/uv"):$PATH"
