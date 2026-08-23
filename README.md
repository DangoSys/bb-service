# dsh-plugin

Buckyball plugin bundles for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Each subdirectory is one installable npm package; the default target is the **`web` profile** (`dsh-web-app` browser UI stack included).

English | [中文](README.zh.md)

## Batch install

From `dsh-plugin/` (uses `pnpm dsh` from the sibling harness checkout when `dsh` is not on PATH):

```sh
cd dsh-plugin/
./scripts/install-all.sh
```

Verify and start:

```sh
cd deepseek-harness/
pnpm dsh web
```
