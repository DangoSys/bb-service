"""Serve a local Bloom checkpoint with optional LoRA adapters via vLLM."""

import argparse
import json
import os
import shlex
from pathlib import Path

from download import DEFAULT_MODEL_DIR, download_model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model-dir",
        default=None,
        help=(
            "Local base model directory. Defaults to models/bloom and downloads "
            "DangoSys/bloom from Hugging Face if not present."
        ),
    )
    parser.add_argument(
        "--adapter-dir",
        action="append",
        default=[],
        help="LoRA directory, repeat for each adapter",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the vLLM command without starting the server",
    )
    args = parser.parse_args()
    if any(not path.strip() for path in args.adapter_dir):
        parser.error("Adapter paths must be nonempty")
    if args.model_dir is not None:
        if not args.model_dir.strip():
            parser.error("Model path must be nonempty")
        base_model = Path(args.model_dir).resolve(strict=True)
    else:
        if not args.dry_run and not (DEFAULT_MODEL_DIR / "config.json").is_file():
            download_model(DEFAULT_MODEL_DIR)
        base_model = DEFAULT_MODEL_DIR.resolve()
    adapters = [Path(path).resolve(strict=True) for path in args.adapter_dir]
    if len({path.name for path in [base_model, *adapters]}) != len(adapters) + 1:
        parser.error("Each served model must have a distinct directory name")

    environment = Path(__file__).resolve().parent / ".venv"
    vllm = environment / "bin/vllm"
    command = [
        str(vllm),
        "serve",
        str(base_model),
        "--served-model-name",
        base_model.name,
    ]
    if adapters:
        for adapter in adapters:
            config = json.loads(
                (adapter / "adapter_config.json").read_text(encoding="utf-8")
            )
            if Path(config["base_model_name_or_path"]).name != base_model.name:
                parser.error(
                    f"Adapter {adapter} was trained against a different base model"
                )
        command.extend(
            [
                "--enable-lora",
                "--max-lora-rank",
                "64",
                "--max-loras",
                str(len(adapters)),
                "--lora-modules",
                *(f"{path.name}={path}" for path in adapters),
            ]
        )
    command.extend(
        [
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
    )
    if args.dry_run:
        print(shlex.join(command))
        return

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
