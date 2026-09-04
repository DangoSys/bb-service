# dsh-plugin

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的 buckyball 插件组合包仓库。每个子目录是一个可安装的 npm 包；默认安装到 **`web` profile**（含 `dsh-web-app` 浏览器 UI 栈）。

[English](README.md) | 中文

## Quick Start

1. 安装 dsh

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness/
pnpm install
pnpm run build
```

2. 安装 buckyball 插件包

```sh
cd buckyball 
nix develop

git clone https://github.com/DangoSys/dsh-plugin.git
cd dsh-plugin/
# 填写.env文件
./tools/scripts/install-all.sh
```

3. 验证安装成功

```sh
cd deepseek-harness/
pnpm dsh web
```
