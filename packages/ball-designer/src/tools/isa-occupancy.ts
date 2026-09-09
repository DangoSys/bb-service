/**
 * `buckyball_isa_occupancy` maps the 7-bit CUSTOM_3 funct7 space (0..127):
 * which funct7 values are claimed, by which isa macro file, and by which core
 * registry row (ballISA mnemonics joined with their ball names), plus the free
 * ranges.
 *
 * Claim sources come from two isa macro trees, merged:
 * - `bb-tests/workloads/lib/bbhw/isa/NN_<name>.c` (base mem/frontend macros;
 *   funct7 from the `NN_` filename prefix, isa.h `#include` state reported);
 * - `examples/balls/<ball>/workloads/isa/*.h` (ball-specific macros, cf. the
 *   isa.h comment "Ball-specific ISA macros live under
 *   examples/balls/<ball>/workloads/isa/"). Ball headers carry no numeric
 *   prefix: their claims are the `BB_FUNC7(<MNEMONIC>)` references inside,
 *   resolved to funct7 values through the balldomain registries' ballISA rows.
 *
 * One file may claim several funct7 values (e.g. gemmini_loop_ws.h covers the
 * GEMMINI_LOOP_WS family, funct7 80-87, via eight BB_FUNC7 mnemonics), so a
 * registry funct7 without a same-numbered isa file is not a conflict, and a
 * file stem that differs in spelling from the registry mnemonic is a naming
 * convention (trace's bdb_counter.h vs BDB_COUNTER, vector's vecmat16.h vs
 * VECMAT16), not a conflict either.
 *
 * An unresolvable `BB_FUNC7(<MNEMONIC>)` reference is data, not damage: a ball
 * header can name a mnemonic that no balldomain registry registers yet (upstream
 * examples/balls/relu/workloads/isa/relu.h references RELU, and relu is
 * registered in no core), so the reference is listed in `unresolved[]` with its
 * file and mnemonic instead of throwing. The funct7 simply stays unclaimed by
 * that file.
 *
 * `freeRanges[]` lists the funct7 slots no source claims — **unclaimed only**.
 * It does not subtract framework-reserved values that have no file and no
 * registry row (the BALL_INIT funct7 and the analysis-side ISA name with no
 * `NN_*.c` file): those are derived from three live fact sources and are
 * checked before picking a code, via the recipe in the `bb-knowledge` skill
 * (grep the base `NN_*.c` prefixes, `BallISA.scala`'s InitFunct and the ISA
 * table of `bemu_analysis.py`). The base mem/frontend macros themselves are
 * claimed files, so they appear as occupied here.
 *
 * Conflicts (each reported once per funct7 with a `detail`):
 * - `duplicate-isa-file`: more than one base isa .c file claims the same
 *   funct7 prefix;
 * - `mnemonic-collision`: registry rows assign the same funct7 to more than
 *   one distinct mnemonic (across all cores combined);
 * - `orphan-isa-file`: a base isa .c file exists but is not `#include`d by
 *   isa.h (its macros never become part of the ISA header).
 *
 * funct7 decoding follows the isa.h comment: [6:4]=enable ([000]=none,
 * [001]=1rd, [010]=1wr, [011]=1rd+1wr, [100]=2rd+1wr, [101..111]=reserved
 * extended opcode space), [3:0]=opcode.
 *
 * Strictly read-only. Structural damage throws: a missing isa.h, an isa file
 * or registry row whose funct7 falls outside 0..127, or registry damage (thrown
 * by the registry reader shared with `ball-index`).
 * @module dsh-ball-designer/tools/isa-occupancy
 */

import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, listDirectory, readTextFile } from './fs-util.ts'
import { listBalldomainRegistries } from './ball-index.ts'

/** Plugin config slice this tool needs. */
interface IsaOccupancyConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/**
 * One isa macro file: a base `.c` under `bb-tests/workloads/lib/bbhw/isa/` or
 * a ball `.h` under `examples/balls/<ball>/workloads/isa/`.
 */
interface IsaFile {
  /** Stem (base: after the `NN_` prefix; ball: filename without `.h`). */
  name: string
  /** File path relative to the repository root. */
  file: string
  /** `'base'` = bb-tests `NN_*.c`; `'ball'` = ball workload isa header. */
  source: 'base' | 'ball'
  /** Base files only: `true` when isa.h `#include`s this file. */
  includedInIsaH?: boolean
  /** Every funct7 this file claims (base: the `NN_` prefix; ball: resolved BB_FUNC7 mnemonics). */
  funct7s: number[]
}

/** One registry claim of a funct7 (ballISA row joined with its ball). */
interface RegistryClaim {
  core: string
  /** Registry TOML path relative to the repository root. */
  variant: string
  mnemonic: string
  /** ballName of the owning ball, from the same registry's ballIdMappings. */
  ballName: string
}

/** One occupied funct7 slot of the 0..127 space. */
interface Funct7Occupancy {
  funct7: number
  /** [6:4] enable field as a 3-character binary string, e.g. "011". */
  enableBits: string
  /** Human-readable meaning of the enable field (isa.h legend). */
  enableLabel: string
  /** [3:0] opcode field. */
  opcode: number
  isaFiles: { name: string; file: string; source: 'base' | 'ball'; includedInIsaH?: boolean }[]
  registries: RegistryClaim[]
  status: 'occupied' | 'conflict'
}

/** One conflict found in the funct7 space. */
interface Funct7Conflict {
  funct7: number
  type: 'duplicate-isa-file' | 'mnemonic-collision' | 'orphan-isa-file'
  detail: string
}

/** One `BB_FUNC7(<MNEMONIC>)` reference that no balldomain registry resolves. */
interface UnresolvedMacro {
  /** Ball isa header, relative to the repository root. */
  file: string
  /** The mnemonic inside `BB_FUNC7(...)`. */
  mnemonic: string
}

/** Inclusive funct7 range not claimed by any source. */
interface FreeRange {
  start: number
  end: number
}

/** Base isa .c file layout: `33_mvin.c` (isa.c/isa.h excluded). */
export const ISA_FILE_PATTERN = /^(\d+)_([A-Za-z0-9_]+)\.c$/

/** The `#include "NN_name.c"` lines isa.h uses to assemble the ISA header. */
const ISA_INCLUDE_PATTERN = /#include\s+"(\d+_[A-Za-z0-9_]+\.c)"/g

/**
 * `BB_FUNC7(RELU)` references inside ball isa headers — resolved to funct7
 * values through the registries' ballISA mnemonics.
 * DUAL: ball-audit.ts `auditIsaMacros()` re-uses this exact pattern. Same
 * regex, never a re-typed copy.
 */
export const BALL_ISA_MACRO_PATTERN = /\bBB_FUNC7\(([A-Za-z0-9_]+)\)/g

/**
 * funct7 is a 7-bit field of the CUSTOM_3 encoding.
 */
const FUNCT7_MAX = 127

/**
 * isa.h enable-field decode: funct7[6:4] → the 3-bit string and its legend
 * label (000=none, 001=1rd, 010=1wr, 011=1rd+1wr, 100=2rd+1wr, 101..111 =
 * reserved extended opcode space, treated as none). Canonical single
 * implementation of the legend — ball-audit.ts consumes it through this
 * export instead of re-typing the decode.
 */
export function decodeEnableBits(funct7: number): { bits: string; label: string } {
  if (!Number.isInteger(funct7) || funct7 < 0 || funct7 > FUNCT7_MAX) {
    throw new Error(`funct7 ${funct7} is outside the 7-bit CUSTOM_3 range 0..${FUNCT7_MAX}`)
  }
  const bits = ((funct7 >> 4) & 7).toString(2).padStart(3, '0')
  switch (bits) {
    case '001':
      return { bits, label: '1rd' }
    case '010':
      return { bits, label: '1wr' }
    case '011':
      return { bits, label: '1rd+1wr' }
    case '100':
      return { bits, label: '2rd+1wr' }
    case '000':
      return { bits, label: 'none' }
    default:
      return { bits, label: 'reserved (extended opcode space, treated as none)' }
  }
}

/**
 * List the base isa .c files with their isa.h inclusion state (funct7
 * ascending). Ball-specific macros live elsewhere (see `listBallIsaFiles`).
 */
async function listBaseIsaFiles(repo: string, isaDir: string): Promise<IsaFile[]> {
  const isaHeaderText = await readTextFile(join(isaDir, 'isa.h'))
  if (isaHeaderText === undefined) {
    throw new Error(
      `${relative(repo, join(isaDir, 'isa.h'))} is missing — the include list that assembles the ISA header cannot be read`,
    )
  }
  const included = new Set<string>()
  for (const match of isaHeaderText.matchAll(ISA_INCLUDE_PATTERN)) included.add(match[1])
  const files: IsaFile[] = []
  for (const entry of await listDirectory(isaDir)) {
    if (entry.kind !== 'file') continue
    const match = ISA_FILE_PATTERN.exec(entry.name)
    if (match === null) continue
    const funct7 = Number(match[1])
    if (funct7 > FUNCT7_MAX) {
      throw new Error(`isa file ${entry.name}: funct7 ${funct7} is outside the 7-bit CUSTOM_3 range 0..${FUNCT7_MAX}`)
    }
    files.push({
      name: match[2],
      file: relative(repo, join(isaDir, entry.name)),
      source: 'base',
      includedInIsaH: included.has(entry.name),
      funct7s: [funct7],
    })
  }
  return files.sort((a, b) => a.funct7s[0] - b.funct7s[0] || a.name.localeCompare(b.name))
}

/** One ball isa header with the registry funct7s its BB_FUNC7 mnemonics resolve to. */
async function listBallIsaFiles(
  repo: string,
  ballsDir: string,
  mnemonicFunct7s: Map<string, Set<number>>,
): Promise<{ files: IsaFile[]; dirs: string[]; unresolved: UnresolvedMacro[] }> {
  const files: IsaFile[] = []
  const dirs: string[] = []
  const unresolved: UnresolvedMacro[] = []
  for (const ballEntry of await listDirectory(ballsDir)) {
    if (ballEntry.kind !== 'directory') continue
    const isaDir = join(ballsDir, ballEntry.name, 'workloads/isa')
    if (!(await isDirectory(isaDir))) continue
    dirs.push(relative(repo, isaDir))
    for (const entry of await listDirectory(isaDir)) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.h')) continue
      const filePath = join(isaDir, entry.name)
      const text = await readTextFile(filePath)
      if (text === undefined) {
        throw new Error(`${relative(repo, filePath)} disappeared between listing and read`)
      }
      const funct7s = new Set<number>()
      for (const match of text.matchAll(BALL_ISA_MACRO_PATTERN)) {
        const funct7sForMnemonic = mnemonicFunct7s.get(match[1])
        if (funct7sForMnemonic === undefined) {
          // A ball header may name a mnemonic no registry registers (yet):
          // upstream relu.h references RELU while relu is registered in no core.
          // Report it as data — the generated ballISA.h would not define that
          // macro, so whoever owns the ball has to register it first.
          unresolved.push({ file: relative(repo, filePath), mnemonic: match[1] })
          continue
        }
        for (const funct7 of funct7sForMnemonic) {
          if (funct7 > FUNCT7_MAX) {
            throw new Error(
              `balldomain registry claim (mnemonic ${match[1]}): funct7 ${funct7}` +
                ` is outside the 7-bit CUSTOM_3 range 0..${FUNCT7_MAX}`,
            )
          }
          funct7s.add(funct7)
        }
      }
      files.push({
        name: entry.name.slice(0, -'.h'.length),
        file: relative(repo, filePath),
        source: 'ball',
        funct7s: [...funct7s].sort((a, b) => a - b),
      })
    }
  }
  files.sort((a, b) => a.file.localeCompare(b.file))
  dirs.sort()
  unresolved.sort((a, b) => a.file.localeCompare(b.file) || a.mnemonic.localeCompare(b.mnemonic))
  return { files, dirs, unresolved }
}

/** One registry claim tagged with its funct7. */
type ClaimedRegistry = RegistryClaim & { funct7: number }

/** Collect every ballISA row across all cores as flat registry claims. */
async function listRegistryClaims(repo: string): Promise<ClaimedRegistry[]> {
  const claims: ClaimedRegistry[] = []
  for (const registry of await listBalldomainRegistries(repo)) {
    for (const ball of registry.balls) {
      for (const row of ball.isa) {
        if (row.funct7 > FUNCT7_MAX) {
          throw new Error(
            `balldomain registry ${registry.variant}: ballISA row (mnemonic ${row.mnemonic})` +
              ` has funct7 ${row.funct7}, outside the 7-bit CUSTOM_3 range 0..${FUNCT7_MAX}`,
          )
        }
        claims.push({
          funct7: row.funct7,
          core: registry.core,
          variant: registry.variant,
          mnemonic: row.mnemonic,
          ballName: ball.ballName,
        })
      }
    }
  }
  return claims
}

/** Build the `buckyball_isa_occupancy` tool definition. */
export function defineIsaOccupancyTool(config: IsaOccupancyConfig) {
  return defineTool({
    name: 'buckyball_isa_occupancy',
    description:
      '扫描本地 buckyball 仓库两处 ISA 宏文件并合并，输出 0..127 的 funct7 占用图，' +
      '用于新 ball 选 funct7 编码前的占用盘点。认领来源：bb-tests/workloads/lib/bbhw/isa/ ' +
      '的 NN_<name>.c 基础宏（funct7 取自文件名前缀，含 isa.h 的 #include 关系）与 ' +
      'examples/balls/<ball>/workloads/isa/ 的 ball 宏头文件（其 BB_FUNC7(<MNEMONIC>) 引用' +
      ' 按各 core balldomain 注册表的 ballISA 行解析为 funct7）。输出：occupancy[]（每行' +
      ' funct7 / enableBits / enableLabel（funct7[6:4] enable 字段）/ opcode / isaFiles[]' +
      ' / registries[] / status）、freeRanges[]（**未认领**区间——不含框架保留值，选码前' +
      ' 按 bb-knowledge 的保留区配方另查）、conflicts[]（duplicate-isa-file /' +
      ' mnemonic-collision / orphan-isa-file）、unresolved[]（解析不到注册表行的' +
      ' BB_FUNC7 引用——数据不是错误）。无参数。选码规则见 skill ball-design-guide。只读。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const repo = resolve(config.repoPath)
      const isaDir = join(repo, 'bb-tests/workloads/lib/bbhw/isa')
      if (!(await isDirectory(isaDir))) {
        throw new Error(
          `buckyball_isa_occupancy: ${isaDir} does not exist` +
            ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const ballsDir = join(repo, 'examples/balls')
      if (!(await isDirectory(ballsDir))) {
        throw new Error(
          `buckyball_isa_occupancy: ${ballsDir} does not exist` +
            ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const coresDir = join(repo, 'examples/cores')
      if (!(await isDirectory(coresDir))) {
        throw new Error(
          `buckyball_isa_occupancy: ${coresDir} does not exist` +
            ` — check the plugin config repoPath (currently "${config.repoPath}")`,
        )
      }
      const claims = await listRegistryClaims(repo)

      // Ball headers claim funct7s through registry mnemonics, so the mnemonic
      // map must be built before scanning them.
      const mnemonicFunct7s = new Map<string, Set<number>>()
      for (const claim of claims) {
        const bucket = mnemonicFunct7s.get(claim.mnemonic) ?? new Set<number>()
        bucket.add(claim.funct7)
        mnemonicFunct7s.set(claim.mnemonic, bucket)
      }
      const isaFiles = await listBaseIsaFiles(repo, isaDir)
      const {
        files: ballIsaFiles,
        dirs: ballIsaDirs,
        unresolved,
      } = await listBallIsaFiles(repo, ballsDir, mnemonicFunct7s)
      isaFiles.push(...ballIsaFiles)

      const filesByFunct7 = new Map<number, IsaFile[]>()
      for (const file of isaFiles) {
        for (const funct7 of file.funct7s) {
          const bucket = filesByFunct7.get(funct7) ?? []
          bucket.push(file)
          filesByFunct7.set(funct7, bucket)
        }
      }
      const claimsByFunct7 = new Map<number, ClaimedRegistry[]>()
      for (const claim of claims) {
        const bucket = claimsByFunct7.get(claim.funct7) ?? []
        bucket.push(claim)
        claimsByFunct7.set(claim.funct7, bucket)
      }

      const conflicts: Funct7Conflict[] = []
      // 1. Two base isa .c files claiming the same funct7 prefix (ball headers
      //    carry no prefix, so they cannot collide this way).
      for (const [funct7, files] of [...filesByFunct7.entries()].sort((a, b) => a[0] - b[0])) {
        const baseFiles = files.filter(file => file.source === 'base')
        if (baseFiles.length > 1) {
          conflicts.push({
            funct7,
            type: 'duplicate-isa-file',
            detail: `${baseFiles.length} base isa files claim funct7 ${funct7}: ${baseFiles.map(file => file.file).join(', ')}`,
          })
        }
      }
      // 2. Registry rows assigning one funct7 to more than one mnemonic
      //    (across all cores combined).
      for (const [funct7, bucket] of [...claimsByFunct7.entries()].sort((a, b) => a[0] - b[0])) {
        const mnemonics = new Set(bucket.map(claim => claim.mnemonic))
        if (mnemonics.size > 1) {
          conflicts.push({
            funct7,
            type: 'mnemonic-collision',
            detail:
              `funct7 ${funct7} is registered with ${mnemonics.size} distinct mnemonics: ` +
              bucket.map(claim => `${claim.mnemonic} (${claim.core} ${claim.variant})`).join('; '),
          })
        }
      }
      // 3. Orphan base isa file: present on disk but not #included by isa.h.
      for (const file of isaFiles) {
        if (file.source === 'base' && file.includedInIsaH === false) {
          conflicts.push({
            funct7: file.funct7s[0],
            type: 'orphan-isa-file',
            detail: `${file.file} exists but is not #included by isa.h (its macros never become part of the ISA header)`,
          })
        }
      }
      conflicts.sort((a, b) => a.funct7 - b.funct7)
      const conflictFunct7s = new Set(conflicts.map(conflict => conflict.funct7))

      const claimed = new Set<number>([...filesByFunct7.keys(), ...claimsByFunct7.keys()])
      const occupancy: Funct7Occupancy[] = [...claimed]
        .sort((a, b) => a - b)
        .map(funct7 => {
          const { bits: enableBits, label: enableLabel } = decodeEnableBits(funct7)
          return {
            funct7,
            enableBits,
            enableLabel,
            opcode: funct7 & 15,
            isaFiles: (filesByFunct7.get(funct7) ?? []).map(({ name, file, source, includedInIsaH }) => ({
              name,
              file,
              source,
              ...(source === 'base' ? { includedInIsaH } : {}),
            })),
            registries: claimsByFunct7.get(funct7) ?? [],
            status: conflictFunct7s.has(funct7) ? ('conflict' as const) : ('occupied' as const),
          }
        })

      // freeRanges = unclaimed only. Framework-reserved values with no file
      // and no registry row (BALL_INIT, the analysis-side table name) are not
      // visible to this tool — the selection recipe in the bb-knowledge skill
      // checks those before picking a code.
      const freeRanges: FreeRange[] = []
      let start: number | undefined
      for (let funct7 = 0; funct7 <= FUNCT7_MAX; funct7++) {
        if (claimed.has(funct7)) {
          if (start !== undefined) {
            freeRanges.push({ start: start, end: funct7 - 1 })
            start = undefined
          }
        } else if (start === undefined) {
          start = funct7
        }
      }
      if (start !== undefined) freeRanges.push({ start: start, end: FUNCT7_MAX })

      exec.signal.throwIfAborted()
      return JSON.stringify(
        {
          repo: repo,
          isaDir: relative(repo, isaDir),
          ballIsaDirs: ballIsaDirs,
          occupiedCount: occupancy.length,
          occupancy: occupancy,
          freeRanges: freeRanges,
          conflicts: conflicts,
          unresolved: unresolved,
        },
        null,
        2,
      )
    },
  })
}
