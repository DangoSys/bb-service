# dsh-pr-reviewer

[中文](README.zh.md) | English

Purpose: Review the code content of any Buckyball-related agent's PR before submission. When invoked, it takes a stage name (workload / chip / ball / verify) plus the git diff and runs the matching `review-<stage>` skill: read-only checks for syntax errors, schema errors, references to nonexistent files or symbols, file write-boundary violations, incomplete contracts, and obvious logic contradictions. It never edits code, never runs builds or simulations, and only outputs review suggestions.

Package: `@dangosys/dsh-pr-reviewer`

Dependencies: systemPrompt, tools, envBuilder

config.yaml: none. Read-only repository checks use the calling session's bound env-builder environment.

### Tools

None. The plugin only outputs a one-line verdict plus a findings list (each entry with `file:line` and a reason). All verification outside the diff is read-only, confined to the calling session's bound checkout (`git show` / `git ls-tree` / `grep` / `sed` / `find`).
