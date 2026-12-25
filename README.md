# berth

Local model deployment and OpenAI-compatible vLLM inference service for Bloom.

This repository is dedicated to deploying and serving our own Bloom model locally—it does not proxy external APIs or other third-party models. The checkpoint is downloaded from [DangoSys/bloom](https://huggingface.co/DangoSys/bloom) into `models/bloom` and served locally via vLLM.

## Layout

- `deploy/`: Model download (`download.py`), inference environment setup (`install.sh`, `pyproject.toml`, `uv.lock`), and vLLM server launcher (`main.py`).
- `harness/`: Minimal headless DSH runtime and session trace plugin used by Bloom's evaluation sandbox.

## Quick Start

1. Initialize the pinned DeepSeek Harness and install the inference environment from the repository root.

```bash
./install.sh
```

2. Download the Bloom model from Hugging Face into `models/bloom`

```bash
cd deploy
uv run python download.py
```

3. Start the local vLLM service from `deploy/`.

```bash
uv run python main.py
```

4. Test the service from another terminal

```bash
curl -fsS http://127.0.0.1:8000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"bloom","messages":[{"role":"user","content":"What is 51 times 39? Reply with only the integer."}],"chat_template_kwargs":{"enable_thinking":false},"temperature":0,"max_tokens":16}'
```

The response should contain `1989` in `choices[0].message.content`.
