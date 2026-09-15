# dsh-env-sidebar

[中文](README.zh.md) | English

Purpose: Environments page tab on the official right sidebar. Environments are created in Singularity; install actions send intent to the current agent session. Bilingual tab label and guide entry with icon.

Package: `@dangosys/dsh-env-sidebar`

Dependencies: none (empty server apply); client ui-primitives, ui-sidebar-right, client-locale; reads env-builder HTTP; prompts via sessions

config.yaml: none

### Tools

none

### Web APIs

none (calls `/integrations/env-builder/*` for list/select; install goes through the agent)

### Service state

none
