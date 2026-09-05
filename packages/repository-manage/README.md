# @dangosys/dsh-repository-manage

Manages git checkouts under `$ROOT/workspace/<name>`. Provides `ctx.repos` and tools:

- `ensure_repo({ name })` — clone if missing
- `list_repos()` — configured names and status

Configured repos live in `cordis.patch.yml` (`repos: { name: url }`).
