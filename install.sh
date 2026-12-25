#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
git submodule update --init --depth 1 -- harness/thirdparty/deepseek-harness

cd deploy
uv sync --locked

# The CUDA 13 wheel needs the forward compatibility libraries on our 575 drivers.
if ! command -v nvidia-smi >/dev/null; then
  exit 0
fi
driver="$(nvidia-smi --id=0 --query-gpu=driver_version --format=csv,noheader)"
if [[ "$driver" == 575.* ]]; then
  package="$(mktemp)"
  trap 'rm -- "$package"' EXIT
  curl -fsSL -o "$package" \
    https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2204/x86_64/cuda-compat-13-0_580.82.07-0ubuntu1_amd64.deb
  echo "35fd0108bc9a613d744b48ae260414ebc87e24de347b53ea2054ff04bfcc1332  $package" | sha256sum --check
  dpkg-deb --extract "$package" .venv
fi
