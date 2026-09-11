/**
 * Buckyball checkout path resolution. A non-empty `config.repoPath` wins
 * (explicit override for headless/CI profiles where env-builder is absent);
 * otherwise the path comes from the env-builder current selection's verified
 * buckyball component checkout. There is no silent default: a call with
 * neither source fails with selection guidance.
 * @module dsh-workload-integration/repo-path
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only import: pulls the `ctx.envBuilder` Context augmentation into the
// TS program without adding a runtime edge. env-builder stays an optional
// service read via `ctx.get()` (never injected), so profiles without it
// still load the plugin; only path resolution then relies on repoPath.
import type {} from '@dangosys/dsh-env-builder'

/** Plugin config slice the resolver needs. */
export interface RepoPathConfig {
  /** Explicit buckyball checkout path for headless/CI profiles; wins over the env-builder selection when non-empty. */
  repoPath?: string
}

/**
 * Resolve the buckyball checkout root without throwing.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 * @returns the absolute checkout path, or undefined when neither source yields one.
 */
export function tryResolveRepoPath(ctx: Context, config: RepoPathConfig): string | undefined {
  if (config.repoPath) return config.repoPath
  const envBuilder = ctx.get('envBuilder')
  if (!envBuilder) return undefined
  try {
    return envBuilder.store.ensureComponent('buckyball')
  } catch {
    // The store's errors name transient selection state (no environment or
    // repository selected, component not cloned); the caller falls back to
    // the symbolic token or to the guidance error.
    return undefined
  }
}

/**
 * Resolve the buckyball checkout root, throwing with selection guidance when
 * neither the config override nor the env-builder selection yields one.
 * @param ctx - plugin context.
 * @param config - validated plugin configuration.
 * @returns the absolute checkout path.
 */
export function resolveRepoPath(ctx: Context, config: RepoPathConfig): string {
  const path = tryResolveRepoPath(ctx, config)
  if (path) return path
  throw new Error(
    'no buckyball checkout available: select an environment and its buckyball repository ' +
      'with the env_select / env_select_repo tools first (env_ensure_component returns the ' +
      'checkout path); headless/CI profiles without env-builder must set config.repoPath',
  )
}
