/**
 * Shared read-only filesystem helpers for the ball-designer and chip-designer
 * tools.
 *
 * Every tool confines all paths it touches inside the configured repository
 * root; `resolveWithin` copies the containment idiom of the
 * workload-integration plugin's audit tool.
 *
 * This file is kept byte-identical between ball-designer and chip-designer
 * (src/tools/fs-util.ts on both sides); any change must be mirrored on both
 * sides.
 * @module dsh-ball-designer/tools/fs-util
 * @module dsh-chip-designer/tools/fs-util
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

/** True for directory names that cannot escape their parent. */
export function isSafeSegmentName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !value.includes('..')
}

function isWithin(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path !== '' && !path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path)
}

/**
 * Resolve `value` against `parent` and refuse results outside `parent`.
 * Use for every path derived from repository file contents or tool args.
 */
export function resolveWithin(parent: string, value: string, label: string): string {
  const path = resolve(parent, value)
  if (!isWithin(parent, path)) throw new Error(`${label} must be inside ${parent}`)
  return path
}

/** Resolve and contain a repository-relative (or base-relative) path. */
export function resolveInsideRepo(repoPath: string, base: string, value: string, label: string): string {
  return resolveWithin(repoPath, resolve(base, value), label)
}

/** Kind of a filesystem entry, with `missing` for ENOENT. */
type PathKind = 'file' | 'directory' | 'missing' | 'other'

async function pathKind(path: string): Promise<PathKind> {
  try {
    const info = await stat(path)
    if (info.isFile()) return 'file'
    if (info.isDirectory()) return 'directory'
    return 'other'
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing'
    throw error
  }
}

export async function isFile(path: string): Promise<boolean> {
  return (await pathKind(path)) === 'file'
}

export async function isDirectory(path: string): Promise<boolean> {
  return (await pathKind(path)) === 'directory'
}

/** Read a UTF-8 file; `undefined` when it does not exist (or is a directory). */
export async function readTextFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'EISDIR') return undefined
    throw error
  }
}

interface DirectoryEntry {
  name: string
  kind: 'file' | 'directory' | 'other'
}

/** List a directory's entries. Throws on ENOENT — callers that tolerate a
 * missing directory check `isDirectory` explicitly first. */
export async function listDirectory(path: string): Promise<DirectoryEntry[]> {
  return (await readdir(path, { withFileTypes: true }))
    .map((entry): DirectoryEntry => ({
      name: entry.name,
      kind: entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'other',
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
