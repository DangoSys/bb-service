/**
 * `buckyball_ball_index` lists every ball under `examples/balls/` with its
 * artifact layout (the arch/configs/emu/compiler/workloads/verify directories
 * plus the workloads/ctests and workloads/mlir_tests subdirectories), the
 * BALL_CLASS constant extracted from `emu/src/lib.rs`, the numbered
 * `NN_<name>.rs` instruction files under `emu/src/`, and every core registry
 * (`examples/cores/<core>/configs/balldomains/*.toml`, top-level files only)
 * row that registers the ball joined with its ballISA rows.
 *
 * What counts as a ball: a directory under `examples/balls/` that ships an
 * `emu/src/lib.rs` (the build-time parameter derivation dies without it).
 * Directories without the bemu crate are skipped — neither reported as a ball
 * nor treated as damage.
 *
 * Registration matching: a registry row matches when its `ballClass` string is
 * exactly equal to the ball's BALL_CLASS. There is no name-based fallback.
 *
 * Strictly read-only. Artifact existence is data, not an error: a ball
 * without `verify/` or MLIR tests reports `false` fields. Structural damage
 * throws: a registry TOML that fails to parse, a TOML under
 * `configs/balldomains/` that is not a registry (both the ballIdMappings and
 * ballISA keys are required — a rule this plugin family set for itself, not an
 * upstream check; the reader is shared with `isa-occupancy`), a mappings row without
 * `ballId`/`ballName`/`ballClass`, a mappings row whose `config` path does not
 * resolve to an existing ball configs file, or a ballISA row without
 * `mnemonic`/`funct7` or referencing an unregistered ball id, or an
 * `emu/src/lib.rs` that declares no BALL_CLASS.
 * @module dsh-ball-designer/tools/ball-index
 */

import { dirname, join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, isSafeSegmentName, listDirectory, readTextFile, resolveInsideRepo } from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable } from './toml-mini.ts'

/** Plugin config slice this tool needs. */
interface BallIndexConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** One ballISA row as needed by the ball index tools (mnemonic/funct7). */
interface RegistryIsaRow {
  mnemonic: string
  funct7: number
}

/** One `ballIdMappings` row joined with its ballISA rows. */
export interface RegistryBall {
  ballId: number
  ballName: string
  ballClass: string
  inBW?: number
  outBW?: number
  /** ballISA rows whose `bid` matches this ball id, in declaration order. */
  isa: RegistryIsaRow[]
}

/** One parsed balldomain registry file (one core x variant pair). */
export interface BalldomainRegistry {
  /** Core directory name under `examples/cores/`. */
  core: string
  /** Registry TOML path relative to the repository root. */
  variant: string
  balls: RegistryBall[]
}

/** Artifact existence booleans for one ball (absence is data, not an error). */
interface BallArtifacts {
  arch: boolean
  configs: boolean
  emu: boolean
  compiler: boolean
  workloads: boolean
  verify: boolean
  /** `workloads/ctests/` exists. */
  ctests: boolean
  /** `workloads/mlir_tests/` exists. */
  mlirTests: boolean
}

/** One numbered emu instruction file (`emu/src/NN_<name>.rs`). */
interface EmuFunct7File {
  funct7: number
  /** File path relative to the repository root. */
  file: string
}

/** One core registry row that registers this ball, joined with its ISA rows. */
interface BallRegistration {
  core: string
  /** Registry TOML path relative to the repository root. */
  variant: string
  ballId: number
  inBW?: number
  outBW?: number
  /** All ballISA rows of this ball id, sorted by funct7 ascending. */
  isa: RegistryIsaRow[]
}

/** One ball entry of the index. */
interface BallSummary {
  name: string
  /** Ball directory relative to the repository root. */
  dir: string
  artifacts: BallArtifacts
  /**
   * BALL_CLASS constant from `emu/src/lib.rs` (e.g.
   * "examples.balls.relu.ReluBall"). Always present: a ball whose emu package
   * or constant is missing throws.
   */
  ballClass: string
  emuFunct7s: EmuFunct7File[]
  registrations: BallRegistration[]
}

/** BALL_CLASS extraction: the first quoted string after the constant name. */
export const BALL_CLASS_PATTERN = /BALL_CLASS[^"']*["']([^"']+)["']/

/** Numbered instruction file layout: `50_relu.rs`, `80_gemmini_loop_ws.rs`. */
export const EMU_FUNCT7_FILE_PATTERN = /^(\d+)_[A-Za-z0-9_-]+\.rs$/

/**
 * Read and parse one balldomain registry, joining ballISA rows by ball id.
 * Throws on structural damage (parse failure, a TOML missing either the
 * ballIdMappings or the ballISA array, a mappings row without `ballId`,
 * `ballName` or `ballClass`, a mappings row whose `config=` path does not
 * resolve, a ballISA row without `mnemonic`/`funct7`, a dangling ballISA
 * `bid`) — never silently skips. The both-arrays key-presence rule is this
 * plugin family's own convention, not an upstream check.
 */
async function readBalldomainRegistry(repo: string, coreName: string, filePath: string): Promise<BalldomainRegistry> {
  const variant = relative(repo, filePath)
  const text = await readTextFile(filePath)
  if (text === undefined) {
    // The file was listed moments earlier, so a missing read is a race.
    throw new Error(`balldomain registry ${variant} disappeared between listing and read`)
  }
  const registry = parseToml(text)
  const mappings = tomlArray(registry['ballIdMappings'])
  const isa = tomlArray(registry['ballISA'])
  if (mappings === undefined || isa === undefined) {
    throw new Error(
      `balldomain registry ${variant}: missing ballIdMappings/ballISA arrays` +
        ' (both keys are required; a TOML without them is not a registry)',
    )
  }
  const balls = new Map<number, RegistryBall>()
  for (const row of mappings) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${variant}: ballIdMappings entry is not a table`)
    const ballId = tomlNumber(table['ballId'])
    const ballName = tomlString(table['ballName'])
    const ballClass = tomlString(table['ballClass'])
    if (ballId === undefined || ballName === undefined || ballClass === undefined) {
      throw new Error(
        `balldomain registry ${variant}: ballIdMappings entry is missing one of` +
          ` ballId/ballName/ballClass (got ballId ${ballId ?? '<missing>'}, ballName ${ballName ?? '<missing>'}, ballClass ${ballClass ?? '<missing>'})`,
      )
    }
    // A mappings row may vendor its ball config: `config=` is resolved
    // relative to the registry directory and must point at an existing ball
    // configs TOML (the arch config loader reads exactly this file).
    const configValue = tomlString(table['config'])
    if (configValue !== undefined) {
      const configPath = resolveInsideRepo(repo, dirname(filePath), configValue, 'ballIdMappings config')
      if (!(await isFile(configPath))) {
        throw new Error(
          `balldomain registry ${variant}: ballId ${ballId} config "${configValue}"` +
            ` -> ${relative(repo, configPath)} does not exist`,
        )
      }
    }
    balls.set(ballId, {
      ballId,
      ballName,
      ballClass,
      inBW: tomlNumber(table['inBW']),
      outBW: tomlNumber(table['outBW']),
      isa: [],
    })
  }
  for (const row of isa) {
    const table = tomlTable(row)
    if (table === undefined) throw new Error(`balldomain registry ${variant}: ballISA entry is not a table`)
    const mnemonic = tomlString(table['mnemonic'])
    const funct7 = tomlNumber(table['funct7'])
    const bid = tomlNumber(table['bid'])
    if (mnemonic === undefined || funct7 === undefined) {
      throw new Error(
        `balldomain registry ${variant}: ballISA row (bid ${bid ?? '<missing>'}) is missing` +
          ` mnemonic/funct7 (got mnemonic ${mnemonic ?? '<missing>'}, funct7 ${funct7 ?? '<missing>'})`,
      )
    }
    const owner = bid === undefined ? undefined : balls.get(bid)
    if (owner === undefined) {
      // Repository data inconsistency, not missing-surface data: every ISA
      // row must attach to a registered ball of this balldomain.
      throw new Error(
        `balldomain registry ${variant}: ballISA row (mnemonic ${mnemonic})` +
          ` references bid ${bid ?? '<missing>'}, which is not a registered ballId`,
      )
    }
    owner.isa.push({ mnemonic, funct7 })
  }
  return { core: coreName, variant: variant, balls: [...balls.values()] }
}

/**
 * List every balldomain registry across all cores
 * (`examples/cores/<core>/configs/balldomains/*.toml`, top-level files only —
 * vendored subdirectories such as `toy/.../balldomains/balls/` are per-ball
 * config overrides, not registries). Callers must ensure `examples/cores/`
 * exists.
 */
export async function listBalldomainRegistries(repo: string): Promise<BalldomainRegistry[]> {
  const coresDir = join(repo, 'examples/cores')
  const registries: BalldomainRegistry[] = []
  for (const coreEntry of await listDirectory(coresDir)) {
    if (coreEntry.kind !== 'directory') continue
    if (!isSafeSegmentName(coreEntry.name)) {
      throw new Error(`invalid core directory name: ${coreEntry.name}`)
    }
    const balldomainDir = join(coresDir, coreEntry.name, 'configs/balldomains')
    if (!(await isDirectory(balldomainDir))) continue
    for (const fileEntry of await listDirectory(balldomainDir)) {
      if (fileEntry.kind !== 'file' || !fileEntry.name.endsWith('.toml')) continue
      const filePath = resolveInsideRepo(repo, balldomainDir, fileEntry.name, 'balldomain registry')
      registries.push(await readBalldomainRegistry(repo, coreEntry.name, filePath))
    }
  }
  return registries
}

/**
 * Extract the BALL_CLASS constant from a ball's `emu/src/lib.rs`. The caller has
 * established the file exists (its absence means the directory is not a ball),
 * so an unreadable file is a race; a file without the constant is structural
 * damage and throws.
 */
async function extractBallClass(repo: string, ballName: string): Promise<string> {
  const libRsPath = join(repo, 'examples/balls', ballName, 'emu/src/lib.rs')
  const text = await readTextFile(libRsPath)
  if (text === undefined) {
    throw new Error(`ball "${ballName}": ${relative(repo, libRsPath)} disappeared between listing and read`)
  }
  const match = BALL_CLASS_PATTERN.exec(text)
  if (match === null) {
    throw new Error(`ball "${ballName}": ${relative(repo, libRsPath)} declares no BALL_CLASS constant`)
  }
  return match[1]
}

/** List the numbered instruction files (`emu/src/NN_<name>.rs`) of one ball. */
async function listEmuFunct7Files(repo: string, ballDir: string): Promise<EmuFunct7File[]> {
  const emuSrcDir = join(ballDir, 'emu/src')
  const files: EmuFunct7File[] = []
  for (const entry of await listDirectory(emuSrcDir)) {
    if (entry.kind !== 'file') continue
    const match = EMU_FUNCT7_FILE_PATTERN.exec(entry.name)
    if (match === null) continue
    files.push({ funct7: Number(match[1]), file: relative(repo, join(emuSrcDir, entry.name)) })
  }
  return files.sort((a, b) => a.funct7 - b.funct7)
}

/**
 * Collect every registry row that registers one ball: exact `ballClass`
 * equality with the ball's BALL_CLASS (both are required strings — the reader
 * throws on rows without `ballClass` and the index throws on balls without
 * BALL_CLASS). Registrations from all cores and variants are returned in
 * listing order; each entry's ISA rows are sorted by funct7 ascending.
 */
function collectRegistrations(ballClass: string, registries: BalldomainRegistry[]): BallRegistration[] {
  const registrations: BallRegistration[] = []
  for (const registry of registries) {
    for (const ball of registry.balls) {
      if (ball.ballClass !== ballClass) continue
      registrations.push({
        core: registry.core,
        variant: registry.variant,
        ballId: ball.ballId,
        inBW: ball.inBW,
        outBW: ball.outBW,
        isa: [...ball.isa].sort((a, b) => a.funct7 - b.funct7),
      })
    }
  }
  return registrations
}

/** Collect the index entry for one ball directory. */
async function summarizeBall(repo: string, registries: BalldomainRegistry[], ballName: string): Promise<BallSummary> {
  const ballDir = join(repo, 'examples/balls', ballName)
  const workloadsDir = join(ballDir, 'workloads')
  const summary: BallSummary = {
    name: ballName,
    dir: relative(repo, ballDir),
    artifacts: {
      arch: await isDirectory(join(ballDir, 'arch')),
      configs: await isDirectory(join(ballDir, 'configs')),
      emu: await isDirectory(join(ballDir, 'emu')),
      compiler: await isDirectory(join(ballDir, 'compiler')),
      workloads: await isDirectory(workloadsDir),
      verify: await isDirectory(join(ballDir, 'verify')),
      ctests: await isDirectory(join(workloadsDir, 'ctests')),
      mlirTests: await isDirectory(join(workloadsDir, 'mlir_tests')),
    },
    ballClass: await extractBallClass(repo, ballName),
    emuFunct7s: [],
    registrations: [],
  }
  summary.emuFunct7s = await listEmuFunct7Files(repo, ballDir)
  summary.registrations = collectRegistrations(summary.ballClass, registries)
  return summary
}

/** Build the `buckyball_ball_index` tool definition. */
export function defineBallIndexTool(config: BallIndexConfig) {
  return defineTool({
    name: 'buckyball_ball_index',
    description:
      '列出本地 buckyball 仓库 examples/balls/ 下全部 ball：arch/configs/emu/compiler/' +
      'workloads/verify 目录与 workloads/ctests、workloads/mlir_tests 子目录存在性，' +
      'emu/src/lib.rs 的 BALL_CLASS 常量（只有带 emu/src/lib.rs 的目录才算 ball，' +
      '文件在但未声明 BALL_CLASS 直接抛错）、emu/src/ 下 NN_<name>.rs 指令文件（funct7' +
      ' 升序），以及各 core balldomain 注册表（configs/balldomains/*.toml 顶层文件）中' +
      ' 按 ballClass 精确相等注册该 ball 的行及其 ballISA 行；映射行 config= 指向的 ball' +
      ' configs 文件必须存在，缺失即抛错。用于新 ball 设计的阶段 0 工件盘点与注册关系参考。' +
      ' 无参数。只读。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(config.repoPath)
      const ballsDir = join(repo, 'examples/balls')
      if (!(await isDirectory(ballsDir))) {
        throw new Error(
          `buckyball_ball_index: ${ballsDir} does not exist` +
            ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const coresDir = join(repo, 'examples/cores')
      if (!(await isDirectory(coresDir))) {
        throw new Error(
          `buckyball_ball_index: ${coresDir} does not exist` +
            ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const registries = await listBalldomainRegistries(repo)
      const ballNames = (await listDirectory(ballsDir))
        .filter(entry => entry.kind === 'directory')
        .map(entry => entry.name)
      const balls: BallSummary[] = []
      for (const ballName of ballNames) {
        if (!isSafeSegmentName(ballName)) throw new Error(`invalid ball directory name: ${ballName}`)
        // No bemu crate means the directory is not a ball, so it is skipped.
        if (!(await isFile(join(ballsDir, ballName, 'emu/src/lib.rs')))) continue
        balls.push(await summarizeBall(repo, registries, ballName))
      }
      exec.signal.throwIfAborted()
      return JSON.stringify({ repo: repo, ballCount: balls.length, balls: balls }, null, 2)
    },
  })
}
