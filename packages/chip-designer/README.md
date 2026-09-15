# dsh-chip-designer

[中文](README.zh.md) | English

Purpose: Receive Buckyball chip design requirements from the upstream agent, and fetch design references and design rules on demand through the `bb-knowledge` and `chip-design-guide` skills. Once a design stage completes, it automatically opens a repository PR and triggers the CI flow to get verification results for the required follow-up fixes, repeating until CI passes, then delivers the design result.

Package: `@dangosys/dsh-chip-designer`

Dependencies: tools, systemPrompt, envBuilder

config.yaml: none. Tools use the calling session's bound env-builder environment and its unique buckyball component.

### Tools

1. buckyball_chip_index: List every chip under `examples/chips/` that carries a `configs/chip.toml` config file, with a `[designs]` include-chain summary and the `[sims]` simulation config class names. No parameters.

2. buckyball_core_ball_index: List every core under `examples/cores/`, with the reference paths in `configs/default.toml`, the memdomain `[bank]` structure, the top-level `configs/balldomains/` registry, funct7 duplicates, and cross-balldomain reuse. No parameters.

3. buckyball_chip_audit: `{ chip, capacity? }`. The six structural contract static checks on `examples/chips/<chip>/`; when `capacity` is given, core-capacity-fit is appended; returns `ACCEPT` / `REQUIRES FIX`.
