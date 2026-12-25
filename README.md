# bloom-service

Local model deployment and OpenAI-compatible vLLM inference service for Bloom.

This repository is dedicated to deploying and serving our own Bloom models locally—it does not proxy external APIs or other third-party models. By default, models are downloaded from [DangoSys/bloom](https://huggingface.co/DangoSys/bloom) and served locally via vLLM.

## Layout

- `deploy/`: Local model download (`download.py`), inference environment setup (`install.sh`, `pyproject.toml`, `uv.lock`), and vLLM server launcher (`main.py`).
- `harness/`: Minimal headless DSH runtime and session trace plugin used by Bloom's evaluation sandbox.

## Quick Start

1. Install the inference environment

```bash
./deploy/install.sh
```

2. Download the Bloom model from Hugging Face (optional—`deploy/main.py` also downloads it automatically when `--model-dir` is omitted)

```bash
deploy/.venv/bin/python deploy/download.py
```

3. Start the local vLLM service

```bash
deploy/.venv/bin/python deploy/main.py
```

When used as the `service/` submodule inside `bloom` with a local base checkpoint and LoRA adapter:

```bash
service/deploy/.venv/bin/python service/deploy/main.py \
  --model-dir models/Qwen4-35B-A3B \
  --adapter-dir models/Qwen4-35B-A3B-GRPO
```

4. Test the service from another terminal

```bash
curl -fsS http://127.0.0.1:8000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"bloom","messages":[{"role":"user","content":"What is 51 times 39? Reply with only the integer."}],"chat_template_kwargs":{"enable_thinking":false},"temperature":0,"max_tokens":16}'
```

The response should contain `1989` in `choices[0].message.content`.
