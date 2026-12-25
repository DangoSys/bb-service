"""Serve the local Bloom checkpoint via vLLM."""

import json
import os
from pathlib import Path


def main():
    model_dir = (Path(__file__).resolve().parents[1] / "models/bloom").resolve(
        strict=True
    )
    environment = Path(__file__).resolve().parent / ".venv"
    vllm = environment / "bin/vllm"
    command = [
        str(vllm),
        "serve",
        str(model_dir),
        "--served-model-name",
        model_dir.name,
        "--host",
        "0.0.0.0",
        "--port",
        "8000",
        "--tensor-parallel-size",
        "4",
        "--enable-expert-parallel",
        "--dtype",
        "bfloat16",
        "--trust-remote-code",
        "--language-model-only",
        "--max-model-len",
        "131072",
        "--gpu-memory-utilization",
        "0.85",
        "--max-num-seqs",
        "8",
        "--max-num-batched-tokens",
        "16384",
        "--disable-flashinfer-autotune",
        "--mamba-ssm-cache-dtype",
        "float32",
        "--engram-config",
        json.dumps({"cpu_offload": True, "dp_shared_memory": False}),
        "--enable-auto-tool-choice",
        "--tool-call-parser",
        "qwen4",
        "--reasoning-parser",
        "qwen4",
        "--compilation-config",
        json.dumps({"cudagraph_mode": "FULL_DECODE_ONLY"}),
    ]

    os.environ["PATH"] = f"{vllm.parent}{os.pathsep}{os.environ['PATH']}"
    os.environ["CUDA_VISIBLE_DEVICES"] = "0,1,2,3"
    os.environ["VLLM_WORKER_MULTIPROC_METHOD"] = "spawn"
    os.environ["HF_HUB_OFFLINE"] = "1"
    compat = environment / "usr/local/cuda-13.0/compat"
    if compat.is_dir():
        os.environ["LD_LIBRARY_PATH"] = os.pathsep.join(
            filter(None, (str(compat), os.environ.get("LD_LIBRARY_PATH")))
        )
    os.execv(vllm, command)


if __name__ == "__main__":
    main()
