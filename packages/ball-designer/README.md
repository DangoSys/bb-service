# dsh-ball-designer

[中文](README.zh.md) | English

Purpose: Receive Buckyball ball design requirements from the upstream agent, and fetch design references and design rules on demand through the `bb-knowledge` and `ball-design-guide` skills. Once a design stage completes, it automatically opens a repository PR and triggers the CI flow to get verification results for the required follow-up fixes, repeating until CI passes, then delivers the design result.

Package: `@dangosys/dsh-ball-designer`

Dependencies: tools, systemPrompt, envBuilder

config.yaml: none. Tools use the calling session's bound env-builder environment and its unique buckyball component.

### Tools

1. buckyball_ball_index: List every ball, its artifact layout, and its registrations. No parameters.

2. buckyball_isa_occupancy: The funct7 occupancy map (to obtain available `BB_FUNC7` values). No parameters.

3. buckyball_ball_audit: `{ ball, core, chip? }`. Returns `ACCEPT` / `REQUIRES FIX`.
