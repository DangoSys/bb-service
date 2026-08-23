# dsh-plugin

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 buckyball 插件组合包仓库。每个子目录是一个可安装的 npm 包；默认安装到 **`web` profile**（含 `dsh-web-app` 浏览器 UI 栈）。

[English](README.md) | 中文

## 批量安装

在 `dsh-plugin/` 目录执行（未全局安装 `dsh` 时，脚本会自动用旁路 harness 的 `pnpm dsh`）：

```sh
cd dsh-plugin/
./scripts/install-all.sh
```

验证并启动：

```sh
cd deepseek-harness/
pnpm dsh web
```
