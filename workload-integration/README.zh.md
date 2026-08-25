# dsh-workload-integration

[English](README.md) | 中文

DeepSeek Harness 插件：给定 HuggingFace 模型链接，在本地 Buckyball 的 ModelTest e2e `models/models/<X>` 下搭一个初始模型适配 workload（playbook + 三个 grounding 工具，由 agent 执行）。

交付物是该模型目录与三处注册、能在本地 CPU（单次推理 >10s 则 GPU）跑通并对齐参考的结果、`HANDOFF.md`、audit `ACCEPT`，以及 Buckyball 仓库上的 PR。
