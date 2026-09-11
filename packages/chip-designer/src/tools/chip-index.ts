/**
 * `buckyball_chip_index` lists every chip under `examples/chips/` that ships a
 * `configs/chip.toml`, with its resolved `[designs]` include chain — `[top]
 * nTiles`, per-tile files expanded through `[[cores]]` / `[coreTemplate]`,
 * include existence, and the unique set of core packages the chain points at —
 * plus the `[sims]` simulation config-class table. Strictly read-only.
 * Declared include targets surface existence as data; a missing or malformed
 * design chain throws because it is structural input to the config pipeline.
 *
 * The chain is walked by the shared `design-chain.ts` traversal — the same
 * code chip-audit.ts records problems from; this tool's policy wrapper
 * `summarizeDesign` throws on the first reported defect. Tile counting follows
 * the config-pipeline semantics exactly: `[[tiles]]` entries count one each; a
 * design-level `[tileTemplate] count = N` materializes N copies of one tile,
 * and the pipeline then hard-checks that count against `[top] nTiles`. Both
 * `nTiles` and the expanded count are surfaced so callers can compare.
 * @module dsh-chip-designer/tools/chip-index
 */

import { join, relative, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, listDirectory, readTextFile } from './fs-util.ts'
import { parseToml, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'
import { walkDesignChain, type ChainTile } from './design-chain.ts'
import { resolveRepoPath, type RepoPathConfig } from '../repo-path.ts'

/** Design-chain summary for one chip. */
interface DesignSummary {
  /** `include` value as written in `[designs]` of configs/chip.toml. */
  include: string
  /** Resolved design TOML path relative to the repository root. */
  path: string
  nTiles?: number
  /** Resolved tile files of the chain (see design-chain.ts `ChainTile`). */
  tiles: ChainTile[]
  /**
   * Number of tiles the pipeline materializes (`[[tiles]]` entries, or
   * `[tileTemplate] count`); the pipeline hard-checks `nTiles` against it.
   */
  expandedTileCount: number
  /** Unique core packages the chain points at, in first-appearance order. */
  cores: string[]
}

/** One chip entry of the index. */
interface ChipSummary {
  /** Chip directory name (the canonical chip identity upstream). */
  name: string
  /** Chip directory relative to the repository root. */
  dir: string
  designs: DesignSummary
  /** `[sims]` table of configs/chip.toml: sim name -> scala config class. */
  sims: TomlTable
}

/**
 * Parse the `[designs]` include chain of one chip into its summary. Policy
 * wrapper over the shared `walkDesignChain` (design-chain.ts): the traversal
 * reports every structural defect, this tool throws on the first one — a
 * malformed chain is structural input to the config pipeline and cannot be
 * summarized, while include existence and a missing `[top] nTiles` stay data
 * on the summary.
 */
async function summarizeDesign(repo: string, chipDir: string, include: string): Promise<DesignSummary> {
  const problems: string[] = []
  const walk = await walkDesignChain(repo, chipDir, include, problem => {
    problems.push(problem)
  })
  if (problems.length > 0) throw new Error(problems[0])
  // No problem was reported, so the design file resolved and parsed: the walk
  // carries its repo-relative path.
  const cores: string[] = []
  for (const tile of walk.tiles) {
    for (const core of tile.cores) {
      if (core.pkg !== undefined && !cores.includes(core.pkg)) cores.push(core.pkg)
    }
  }
  return {
    include,
    path: walk.path!,
    nTiles: walk.nTiles,
    tiles: walk.tiles,
    expandedTileCount: walk.expandedTileCount,
    cores,
  }
}

/** Collect the index entry for one chip directory. */
async function summarizeChip(repo: string, chipDirName: string): Promise<ChipSummary> {
  const chipDir = join(repo, 'examples/chips', chipDirName)
  const chipTomlPath = join(chipDir, 'configs/chip.toml')
  const text = await readTextFile(chipTomlPath)
  if (text === undefined) {
    // The execute loop skips chip dirs without configs/chip.toml, so this is
    // a listing-to-read race — unexpected.
    throw new Error(`examples/chips/${chipDirName}/configs/chip.toml disappeared between listing and read`)
  }
  const chipToml = parseToml(text)
  const designsInclude = tomlString(tomlTable(chipToml['designs'])?.['include'])
  if (designsInclude === undefined) {
    throw new Error(
      `examples/chips/${chipDirName}/configs/chip.toml: [designs] include is missing (the config pipeline hard-requires it)`,
    )
  }
  const sims = tomlTable(chipToml['sims'])
  if (sims === undefined) {
    throw new Error(
      `examples/chips/${chipDirName}/configs/chip.toml: [sims] is missing (the sim steps need scala config class names)`,
    )
  }
  return {
    name: chipDirName,
    dir: relative(repo, chipDir),
    designs: await summarizeDesign(repo, chipDir, designsInclude),
    sims,
  }
}

/** Build the `buckyball_chip_index` tool definition. */
export function defineChipIndexTool(ctx: Context, config: RepoPathConfig) {
  return defineTool({
    name: 'buckyball_chip_index',
    description:
      '列出本地 buckyball 仓库 examples/chips/ 下带 configs/chip.toml 的全部 chip：' +
      '[designs] include 设计链摘要（[top] nTiles、逐 tile 文件的 [[cores]]/coreTemplate 展开与' +
      ' include 存在性、指向的 core 包集合）与 [sims] 仿真配置类名表。用于新 chip 设计的' +
      '阶段 0 适配性论证与阶段 1 拓扑/命名参考。只读，无参数。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(resolveRepoPath(ctx, config))
      const chipsDir = join(repo, 'examples/chips')
      if (!(await isDirectory(chipsDir))) {
        throw new Error(
          `buckyball_chip_index: ${chipsDir} does not exist` +
            ` — the resolved buckyball checkout is "${repo}" (config.repoPath override or the env-builder selection)`,
        )
      }
      const chipNames = (await listDirectory(chipsDir))
        .filter(entry => entry.kind === 'directory')
        .map(entry => entry.name)
      const chips: ChipSummary[] = []
      for (const chipName of chipNames) {
        if (!(await isFile(join(chipsDir, chipName, 'configs/chip.toml')))) continue
        chips.push(await summarizeChip(repo, chipName))
      }
      exec.signal.throwIfAborted()
      return JSON.stringify({ repo: repo, chipCount: chips.length, chips: chips }, null, 2)
    },
  })
}
