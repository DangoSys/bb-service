/**
 * `buckyball_ball_audit` performs the read-only final acceptance check over
 * one ball at `examples/balls/<ball>/` against one target core
 * `examples/cores/<core>/`. Every check yields `{ id, pass, detail }`; the
 * overall result is ACCEPT only when all checks pass. The checks mirror the
 * real consumers in the Buckyball repository:
 *
 * - the Blink wrapper (HasBlink + ballIdMappings + BlinkIO, cf. the relu ball
 *   tree); ball configs are plain `[ball]` TOML tables, the file the build
 *   reads being the registry row's `config=` target (a dangling one throws
 *   inside the registry reader shared with `ball-index`);
 * - the bemu ball crate (`emu/src/lib.rs`): the BALL_CLASS constant plus the
 *   `execute_known` / `cycles_after_issue` functions, both returning
 *   `Option<u64>` — the build-time dispatcher (`_emit_dispatch` in
 *   `bbdev/api/steps/config/scripts/4_install.py`) chains every ball crate of
 *   a chip with `or_else` and panics when all return `None`, so the per-ball
 *   contract is exactly these three symbols; there is no core-side emu file
 *   to wire (the generated `dispatch.rs` lives under
 *   `examples/chips/<chip>/configs/generated/bemu/`);
 * - the balldomain registry: the core's registry is the top-level
 *   `configs/balldomains/*.toml` files (rocket-kind cores ship an empty
 *   `ballNum = 0` one). Checked invariants are the registration invariants of
 *   the check skill's first six items (ballNum count, consecutive ballIds,
 *   unique ballId/ballName, unique ballISA funct7/mnemonic, every ball owning
 *   at least one ISA row, positive inBW/outBW), which upstream `validate`
 *   implements as its ten check keys; item 7 (no hardcoded funct7 in ISA
 *   headers or MLIR) is not a `validate` key either, but it IS judged here as
 *   its own `funct7-literals` check — a static predicate this tool can read
 *   off the tree, so the rule stopped being prose-only. A vendored `config=`
 *   path that dangles throws inside the registry reader shared with
 *   `ball-index`; the ball's mapping row must exist in at least one core
 *   registry of the repository, matched by ballClass equality with the emu
 *   BALL_CLASS;
 * - the isa macro trees: `bb-tests/workloads/lib/bbhw/isa/` (base
 *   mem/frontend macros, `isa.h` include list) and
 *   `examples/balls/<ball>/workloads/isa/` (ball-specific headers). Ball
 *   headers claim funct7s through `BB_FUNC7(<MNEMONIC>)` resolved against the
 *   registries' ballISA rows — one header may cover several funct7s (the
 *   gemmini_loop_ws.h family is a legal precedent, not a coverage gap);
 * - the compiler contribution, mandatory for every registered ball (the
 *   build dies for a ball in a balldomain registry that lacks it —
 *   `_ball_compilers` in `compiler/scripts/pb_to_target_registry.py`, invoked
 *   by `compiler/CMakeLists.txt`): the ball's
 *   `compiler/src/Dialect/Buckyball/` holds exactly one `*.td` and
 *   `compiler/src/Dialect/Buckyball/Transforms/LegalizeForLLVMExport.cpp`
 *   exists. The `Conversion/LowerBuckyball/` pattern files are referenced by
 *   the generated lowering hooks when present (optional). The same check also
 *   reads the CORE side of the wiring: on a single-core chip
 *   `compiler/CMakeLists.txt` add_subdirectory's the one Core compiler
 *   package, and that package's own
 *   `Dialect/Buckyball/Transforms/CMakeLists.txt` + `LegalizeForLLVMExport.cpp`
 *   are a hand-maintained per-ball manifest — a ball missing from it is
 *   tablegen'd into the union dialect but its lowering is never compiled or
 *   called. A core whose manifest compiles no ball at all (the toy shape: its
 *   balls lower outside the dialect) or ships no compiler package cannot say
 *   anything about this ball, so it is reported as not judged, and a ball with
 *   no row in the target core is not judged here at all;
 * - the regression attachment: every chip referencing the ball (a chip whose
 *   `configs/` tree mentions one of the ball's registering cores, or the
 *   explicitly given chip) that ships a bemu batch lane must list each ball
 *   ctest stem as `<chip>-<design>-ctest-<stem>-baremetal` in
 *   `regression/batch/bemu/workloads-elf.toml`, where `<design>` is the stem of
 *   the `[designs] include` in the chip's `configs/chip.toml`. A chip without
 *   `regression/batch/bemu/` runs no bemu batch lane and is reported as
 *   skipped. Only structurally broken elf tables (missing, unparseable, empty,
 *   non-string entries) and an undeterminable design token are violations:
 *   stems absent from the elf table and every pk finding (the optional
 *   `regression/batch/bemu/workloads-pk.toml`, whose entries end in `-linux`)
 *   are non-blocking warnings: registering a pk stem is a contract action, and
 *   whether the pk lane must pass is a verify-runner scope ruling, not an
 *   upstream fact. The ruling is that neither regression layer enters the
 *   rushB space — this audit reads `regression/batch/bemu/workloads-{elf,pk}.toml`
 *   only, never the `workloads-<elf|pk>-rushB.toml` variants. MLIRTest ids
 *   (`workloads/mlir_tests/{bank,ball}/*.mlir`, registered as
 *   `<chip>-<design>-mlirtest-<test-id>-baremetal`) are judged by the separate
 *   `mlir-regression` check, where a stem missing from the elf table is
 *   blocking: MLIRTest is part of the delivery even though the cmake side
 *   tolerates a missing `mlir_tests` directory
 *   (`bb-tests/workloads/CMakeLists.txt`).
 *
 * Strictly read-only. Artifact existence is a failed check, not an error:
 * a missing ball/core directory reports REQUIRES FIX. Only repo-level
 * structure throws (with a resolved-path hint): `examples/balls/`,
 * `examples/cores/`, `examples/chips/`, the isa directory, or registry damage
 * (thrown by the registry reader shared with `ball-index` / `isa-occupancy`).
 * @module dsh-ball-designer/tools/ball-audit
 */

import { join, relative, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isDirectory, isFile, isSafeSegmentName, listDirectory, readTextFile, resolveWithin } from './fs-util.ts'
import {
  BALL_CLASS_PATTERN,
  EMU_FUNCT7_FILE_PATTERN,
  listBalldomainRegistries,
  type BalldomainRegistry,
  type RegistryBall,
} from './ball-index.ts'
import { BALL_ISA_MACRO_PATTERN, ISA_FILE_PATTERN } from './isa-occupancy.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'
import { resolveRepoPath, type RepoPathConfig } from '../repo-path.ts'

/** One audit check outcome. */
interface AuditCheck {
  id: string
  pass: boolean
  detail: string
  /** Non-blocking findings: reported, but never deciding `pass` or the result. */
  warnings?: string[]
}

/** Full audit report returned as the tool's canonical JSON value. */
interface BallAuditReport {
  ball: string
  core: string
  /** Ball directory relative to the repository root (when it exists). */
  dir?: string
  /** Chips referencing the ball's registering cores; only the judged ones carry a bemu batch table. */
  chips: string[]
  result: 'ACCEPT' | 'REQUIRES FIX'
  checks: AuditCheck[]
}

/** Ball facts extracted from the artifacts and reused by the later checks. */
interface BallArtifactFacts {
  /** BALL_CLASS constant from `emu/src/lib.rs` (absent when the ball-artifacts check failed on the emu side). */
  ballClass?: string
  /** Text of `emu/src/lib.rs` (absent when the file is missing) — read once here, scanned by check d for the dispatch-chain signatures. */
  emuLibRs?: string
  /** Prefixes of the numbered `emu/src/NN_<name>.rs` instruction files. */
  emuFunct7s: number[]
  /** `workloads/ctests/*.c` stems (filename without the `.c` extension). */
  ctestStems: string[]
  /**
   * MLIRTest ids from `workloads/mlir_tests/{bank,ball}/*.mlir`, each one the
   * `<group>_<file stem>` test id the mlir test function derives
   * (`bb-tests/workloads/src/MLIRTest/CMakeLists.txt:45-49` — the group prefix
   * is not doubled when the file stem already carries it).
   */
  mlirStems: string[]
}

/** One `ballIdMappings` row of the audited ball, joined with its registry. */
interface BallRowMatch {
  registry: BalldomainRegistry
  row: RegistryBall
}

/** `#define BB_MVIN_FUNC7 33` lines inside a base isa macro file. */
const ISA_FUNC7_PATTERN = /FUNC7\s+(\d+)/g

/**
 * MLIRTest layer directories under `workloads/mlir_tests/` (the two groups the
 * ball-align Phase-5 checklist names: bank Op and lowered ball Op).
 */
const MLIR_TEST_GROUPS = ['bank', 'ball'] as const

/** Parse TOML text, degrading to an error message instead of throwing. */
function tryParseToml(text: string): { ok: true; table: TomlTable } | { ok: false; error: string } {
  try {
    return { ok: true, table: parseToml(text) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Recursively collect all file paths with the given suffix under `root`
 * (a missing root contributes no files, decided here explicitly).
 */
async function findFiles(root: string, suffix: string): Promise<string[]> {
  if (!(await isDirectory(root))) return []
  const entries = await listDirectory(root)
  const files: string[] = []
  for (const entry of entries) {
    const path = `${root}/${entry.name}`
    if (entry.kind === 'directory') files.push(...(await findFiles(path, suffix)))
    else if (entry.kind === 'file' && entry.name.endsWith(suffix)) files.push(path)
  }
  return files.sort()
}

/**
 * Extract the signature of `fn <name>(...) -> ... {` — the text from the
 * `fn` keyword up to (excluding) the body-opening brace. Returns `undefined`
 * when the function is absent.
 */
function rustFnSignature(text: string, name: string): string | undefined {
  const match = new RegExp(`\\bfn\\s+${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).exec(text)
  if (match === null) return undefined
  const open = text.indexOf('{', match.index)
  if (open === -1) return undefined
  return text.slice(match.index, open)
}

/**
 * (a) `ball-artifacts`: the ball's own artifact tree. Fills `facts` with the
 * BALL_CLASS, the emu lib.rs text, the emu funct7 prefixes, the ctest stems and
 * the MLIRTest ids consumed by checks b, c, d, e and g. Ball configs are plain
 * `[ball]` TOML tables: the check requires that `configs/` ships at least one
 * `.toml`, while the file the build actually reads is the registry row's
 * `config=` target (a dangling one throws inside the shared registry reader, so
 * its existence is never re-derived from the `default.toml` name).
 */
async function auditBallArtifacts(
  repo: string,
  ballDir: string,
): Promise<{ check: AuditCheck; facts: BallArtifactFacts }> {
  const problems: string[] = []
  const notes: string[] = []
  const facts: BallArtifactFacts = { emuFunct7s: [], ctestStems: [], mlirStems: [] }

  // arch/: at least one scala file carrying the full Blink wrapper triple.
  const scalaRoot = join(ballDir, 'arch/src/main/scala')
  const scalaFiles = await findFiles(scalaRoot, '.scala')
  if (scalaFiles.length === 0) {
    problems.push(`no .scala files under ${relative(repo, scalaRoot)} (expected the Blink wrapper, cf. ReluBall.scala)`)
  } else {
    const wrappers: string[] = []
    for (const file of scalaFiles) {
      const text = await readTextFile(file)
      if (text === undefined) {
        // Listed moments earlier, so an unreadable read is a race.
        throw new Error(`${relative(repo, file)} disappeared between listing and read`)
      }
      if (text.includes('HasBlink') && text.includes('ballIdMappings') && text.includes('BlinkIO')) {
        wrappers.push(relative(repo, file))
      }
    }
    if (wrappers.length === 0) {
      problems.push('no arch/src/main/scala/**/*.scala carries the Blink wrapper (HasBlink + ballIdMappings + BlinkIO)')
    } else {
      notes.push(`Blink wrapper: ${wrappers.join(', ')}`)
    }
  }

  // configs/: plain TOML ball configuration. Which file the build reads is the
  // registry row's `config=` target — the shared registry reader already throws
  // when that path dangles, so the literal name `default.toml` is not a rule
  // (upstream registers smatmul through `configs/lane16.toml`, and a ball may
  // ship several variants). What is required is that the ball ships at least one
  // configs TOML at all.
  const configsDir = join(ballDir, 'configs')
  const configsPresent = (await isDirectory(configsDir))
    ? (await listDirectory(configsDir)).filter(entry => entry.kind === 'file' && entry.name.endsWith('.toml'))
    : []
  if (configsPresent.length === 0) {
    problems.push(
      `${relative(repo, configsDir)} contains no *.toml (the registry row's config= target has nothing to point at)`,
    )
  } else {
    notes.push(
      `${relative(repo, configsDir)}: ${configsPresent.map(entry => entry.name).join(', ')} (the registered config= target is verified by the registry reader)`,
    )
  }

  // emu/: lib.rs with BALL_CLASS, numbered instruction files (funct7 =
  // filename prefix) wired into lib.rs through #[path] mods. The funct7
  // itself lives in the registry ballISA rows — lib.rs dispatches by
  // mnemonic, so the instruction files carry no funct7 constant.
  // DUAL: ball-index.ts `listEmuFunct7Files()` scans the same
  // `emu/src/NN_<name>.rs` layout with the shared EMU_FUNCT7_FILE_PATTERN and
  // sorts by funct7 ascending. Severity differs by design: the index throws
  // on structural damage (missing emu/src or lib.rs), the audit reports the
  // same gaps as `pass: false` findings. Same-source-copy discipline
  // (audit M8) — layout or pattern changes must move both in lockstep.
  const libRsPath = join(ballDir, 'emu/src/lib.rs')
  const libRs = await readTextFile(libRsPath)
  if (libRs === undefined) {
    problems.push(`missing ${relative(repo, libRsPath)} (no bemu ball implementation)`)
  } else {
    facts.emuLibRs = libRs
    const classMatch = BALL_CLASS_PATTERN.exec(libRs)
    if (classMatch === null) {
      problems.push(`${relative(repo, libRsPath)} declares no BALL_CLASS constant`)
    } else {
      facts.ballClass = classMatch[1]
      notes.push(`BALL_CLASS "${classMatch[1]}"`)
    }
    for (const entry of await listDirectory(join(ballDir, 'emu/src'))) {
      if (entry.kind !== 'file') continue
      const fileMatch = EMU_FUNCT7_FILE_PATTERN.exec(entry.name)
      if (fileMatch === null) continue
      const funct7 = Number(fileMatch[1])
      facts.emuFunct7s.push(funct7)
      if (!libRs.includes(entry.name)) {
        problems.push(
          `${relative(repo, libRsPath)} does not reference ${entry.name} (expected #[path = "${entry.name}"])`,
        )
      } else {
        notes.push(`${entry.name}: funct7 ${funct7} instruction file wired via #[path]`)
      }
    }
    facts.emuFunct7s.sort((a, b) => a - b)
  }

  // workloads/ctests: >= 1 .c workload, all listed by add_buckyball_ctests.
  const ctestsDir = join(ballDir, 'workloads/ctests')
  const cmakePath = join(ctestsDir, 'CMakeLists.txt')
  if (!(await isDirectory(ctestsDir))) {
    problems.push(`missing ${relative(repo, ctestsDir)}/ (no ctest workloads)`)
  } else {
    const cFiles = (await listDirectory(ctestsDir)).filter(entry => entry.kind === 'file' && entry.name.endsWith('.c'))
    if (cFiles.length === 0) {
      problems.push(`${relative(repo, ctestsDir)} contains no .c workload`)
    } else {
      facts.ctestStems = cFiles.map(entry => entry.name.slice(0, -2)).sort()
      const cmake = await readTextFile(cmakePath)
      if (cmake === undefined) {
        problems.push(`missing ${relative(repo, cmakePath)}`)
      } else {
        if (!cmake.includes('add_buckyball_ctests')) {
          problems.push(`${relative(repo, cmakePath)} does not call add_buckyball_ctests`)
        }
        const unlisted = cFiles.filter(entry => !cmake.includes(entry.name))
        if (unlisted.length > 0) {
          problems.push(`${relative(repo, cmakePath)} does not list: ${unlisted.map(entry => entry.name).join(', ')}`)
        } else {
          notes.push(
            `${relative(repo, ctestsDir)}: ${cFiles.length} .c workload(s), all listed via add_buckyball_ctests`,
          )
        }
      }
    }
  }

  // workloads/mlir_tests/{bank,ball}: the MLIRTest deliverable. Existence and
  // registration are judged by check g (mlir-regression), so the tree is only
  // inventoried here: ids follow the generator rule in
  // bb-tests/workloads/src/MLIRTest/CMakeLists.txt:45-49.
  for (const group of MLIR_TEST_GROUPS) {
    const groupDir = join(ballDir, 'workloads/mlir_tests', group)
    if (!(await isDirectory(groupDir))) continue
    const entries = await listDirectory(groupDir)
    for (const entry of entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.mlir')) continue
      const stem = entry.name.slice(0, -'.mlir'.length)
      facts.mlirStems.push(stem.startsWith(`${group}_`) ? stem : `${group}_${stem}`)
    }
  }
  facts.mlirStems.sort()

  return {
    check: {
      id: 'ball-artifacts',
      pass: problems.length === 0,
      detail: problems.length === 0 ? notes.join('; ') : `violations: ${problems.join('; ')}`,
    },
    facts,
  }
}

/** One isa macro file seen by the isa-macro check. */
interface IsaMacroFile {
  name: string
  file: string
  funct7s: number[]
  own: boolean
}

/**
 * (b) `isa-macro`: the isa macro trees — base files under
 * `bb-tests/workloads/lib/bbhw/isa/` (funct7 from the `NN_` filename prefix
 * or a FUNC7 declaration in the body) and ball headers under
 * `examples/balls/<ball>/workloads/isa/` (funct7 from BB_FUNC7(<MNEMONIC>)
 * references resolved against the registries' ballISA rows). Every funct7 the
 * ball implements (emu instruction file prefixes) or registers (ballISA rows)
 * must be claimed by at least one macro file. Unresolvable BB_FUNC7
 * mnemonics in this ball's own headers are violations; in other balls'
 * headers they are that ball's problem, not this audit's.
 * DUAL: isa-occupancy.ts `listBaseIsaFiles()` + `listBallIsaFiles()` walk the
 * same two macro trees with the shared ISA_FILE_PATTERN /
 * BALL_ISA_MACRO_PATTERN. Severity differs by design: the occupancy tool
 * throws on structural damage (missing isa.h, a BB_FUNC7 mnemonic no
 * registry defines, a funct7 outside 0..127), this check reports the same
 * findings as `pass: false` violations. Same-source-copy discipline
 * (audit M8) — claim-source changes must move both in lockstep.
 */
async function auditIsaMacros(
  repo: string,
  isaDir: string,
  ballsDir: string,
  ball: string,
  funct7sToCover: number[],
  registries: BalldomainRegistry[],
): Promise<AuditCheck> {
  const problems: string[] = []
  const notes: string[] = []

  // Registry mnemonic -> funct7s (across all cores).
  const mnemonicFunct7s = new Map<string, Set<number>>()
  for (const registry of registries) {
    for (const row of registry.balls) {
      for (const isaRow of row.isa) {
        const bucket = mnemonicFunct7s.get(isaRow.mnemonic) ?? new Set<number>()
        bucket.add(isaRow.funct7)
        mnemonicFunct7s.set(isaRow.mnemonic, bucket)
      }
    }
  }

  // Base macro files: NN_ prefix plus every FUNC7 declaration in the body.
  const macroFiles: IsaMacroFile[] = []
  for (const entry of await listDirectory(isaDir)) {
    if (entry.kind !== 'file') continue
    const match = ISA_FILE_PATTERN.exec(entry.name)
    if (match === null) continue
    const filePath = join(isaDir, entry.name)
    const text = await readTextFile(filePath)
    if (text === undefined) {
      throw new Error(`${relative(repo, filePath)} disappeared between listing and read`)
    }
    const func7s = [...text.matchAll(ISA_FUNC7_PATTERN)].map(funcMatch => Number(funcMatch[1]))
    macroFiles.push({
      name: entry.name,
      file: relative(repo, filePath),
      funct7s: [Number(match[1]), ...func7s],
      own: false,
    })
  }

  // Ball headers: BB_FUNC7(<MNEMONIC>) resolved through the registries.
  for (const ballEntry of await listDirectory(ballsDir)) {
    if (ballEntry.kind !== 'directory') continue
    const headerDir = join(ballsDir, ballEntry.name, 'workloads/isa')
    if (!(await isDirectory(headerDir))) continue
    for (const entry of await listDirectory(headerDir)) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.h')) continue
      const filePath = join(headerDir, entry.name)
      const text = await readTextFile(filePath)
      if (text === undefined) {
        throw new Error(`${relative(repo, filePath)} disappeared between listing and read`)
      }
      const funct7s = new Set<number>()
      let unresolvable: string[] = []
      for (const match of text.matchAll(BALL_ISA_MACRO_PATTERN)) {
        const resolved = mnemonicFunct7s.get(match[1])
        if (resolved === undefined) {
          unresolvable.push(match[1])
          continue
        }
        for (const funct7 of resolved) funct7s.add(funct7)
      }
      const own = ballEntry.name === ball
      if (own && unresolvable.length > 0) {
        problems.push(
          `${relative(repo, filePath)} references BB_FUNC7 mnemonics that no balldomain registry` +
            ` defines: ${unresolvable.join(', ')}`,
        )
      }
      macroFiles.push({
        name: entry.name,
        file: relative(repo, filePath),
        funct7s: [...funct7s].sort((a, b) => a - b),
        own,
      })
    }
  }

  // Coverage: every funct7 the ball implements or registers must be claimed
  // by at least one macro file, via prefix, body FUNC7 or BB_FUNC7 resolution.
  if (funct7sToCover.length === 0) {
    notes.push('no funct7 values to cover (no emu instruction files and no registry rows)')
  } else {
    for (const funct7 of funct7sToCover) {
      const covering = macroFiles.filter(file => file.funct7s.includes(funct7))
      if (covering.length === 0) {
        problems.push(
          `funct7 ${funct7} is implemented or registered by this ball` +
            ` but no isa macro file claims it (no ${String(funct7).padStart(2, '0')}_*.c prefix under` +
            ` ${relative(repo, isaDir)} and no BB_FUNC7 mnemonic resolving to ${funct7}` +
            ` under examples/balls/*/workloads/isa/)`,
        )
      } else {
        notes.push(`funct7 ${funct7} covered by ${covering.map(file => file.file).join(', ')}`)
      }
    }
  }
  for (const file of macroFiles.filter(candidate => candidate.own)) {
    notes.push(`ball isa header ${file.file} claims funct7 [${file.funct7s.join(', ')}]`)
  }

  return {
    id: 'isa-macro',
    pass: problems.length === 0,
    detail: problems.length === 0 ? notes.join('; ') : `violations: ${problems.join('; ')}`,
  }
}

/**
 * (c) `core-registry`: the target core's balldomain registries — every
 * top-level `configs/balldomains/*.toml` file, and each one is active (there
 * is no variant selection; rocket-only cores ship a single empty registry).
 * Every registry file of the target core must satisfy the registration
 * invariants (ballNum count, consecutive ballIds, unique
 * ballId/ballName, unique ballISA funct7/mnemonic, every ball owning at least
 * one ISA row, positive inBW/outBW — the check skill's first six items,
 * which upstream `validate` implements as its ten check keys), and the ball's
 * integration must exist somewhere in the repository: at least one core
 * registry carries a `ballIdMappings` row whose ballClass equals the emu
 * BALL_CLASS. Without a BALL_CLASS (check a already failed) no row can be
 * matched — that is reported, never guessed around.
 */
async function auditCoreRegistry(
  repo: string,
  core: string,
  ball: string,
  ballClass: string | undefined,
  registries: BalldomainRegistry[],
  matches: BallRowMatch[],
): Promise<AuditCheck> {
  const coreDir = resolveWithin(repo, join('examples/cores', core), 'core')
  if (!(await isDirectory(coreDir))) {
    return { id: 'core-registry', pass: false, detail: `core directory ${relative(repo, coreDir)} does not exist` }
  }
  const registryFiles = registries.filter(registry => registry.core === core)
  if (registryFiles.length === 0) {
    return {
      id: 'core-registry',
      pass: false,
      detail:
        `${relative(repo, join(coreDir, 'configs/balldomains'))} has no *.toml registry` +
        ' (cores without a balldomain registry cannot register any ball)',
    }
  }

  const problems: string[] = []
  const notes: string[] = []

  // Registration invariants (the check skill's first six items, implemented by
  // upstream `validate` as its ten check keys), per registry file of the target
  // core. Structural damage (parse failure, non-registry TOML, mappings row
  // without ballId/ballName/ballClass, dangling config= path, ballISA row
  // without mnemonic/funct7, dangling bid) already threw inside the shared
  // registry reader; the raw rows are re-read here because the reader collapses
  // duplicate ballIds, which is an invariant violation to report, not to hide.
  for (const registry of registryFiles) {
    const label = registry.variant
    const registryPath = resolve(repo, registry.variant)
    const text = await readTextFile(registryPath)
    if (text === undefined) {
      // The file was listed moments earlier, so a missing read is a race.
      throw new Error(`balldomain registry ${label} disappeared between listing and read`)
    }
    // parseToml cannot fail here: the shared registry reader parsed this exact file.
    const table = parseToml(text)
    const rawMappings = tomlArray(table['ballIdMappings'])
    const rawIsa = tomlArray(table['ballISA'])
    if (rawMappings === undefined || rawIsa === undefined) {
      throw new Error(
        `${label}: missing ballIdMappings/ballISA arrays (the shared registry reader validated this file)`,
      )
    }

    // (1) ballNum == ballIdMappings row count.
    const ballNum = tomlNumber(table['ballNum'])
    if (ballNum === undefined) problems.push(`${label}: no ballNum key`)
    else if (ballNum !== rawMappings.length) {
      problems.push(`${label}: ballNum = ${ballNum} but ballIdMappings has ${rawMappings.length} row(s)`)
    }

    // (2)(3) per raw mappings row: consecutive unique ballIds, unique
    // ballNames, positive inBW/outBW. The vendored config= path (when
    // present) is verified inside the shared registry reader.
    const idCounts = new Map<number, number>()
    const nameCounts = new Map<string, number>()
    for (const row of rawMappings) {
      const mapping = tomlTable(row)
      if (mapping === undefined) {
        throw new Error(
          `${label}: ballIdMappings entry is not a table (the shared registry reader validated this file)`,
        )
      }
      const id = tomlNumber(mapping['ballId'])
      const name = tomlString(mapping['ballName'])
      if (id === undefined || name === undefined) {
        throw new Error(
          `${label}: ballIdMappings entry is missing ballId/ballName (the shared registry reader validated this file)`,
        )
      }
      idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1)
      for (const key of ['inBW', 'outBW'] as const) {
        const value = tomlNumber(mapping[key])
        if (value === undefined || value <= 0) {
          problems.push(
            `${label}: ballId ${id} ${key} must be a positive number (got ${JSON.stringify(mapping[key]) ?? '<missing>'})`,
          )
        }
      }
    }
    const ids = [...idCounts.keys()].sort((a, b) => a - b)
    if (ids.some((id, index) => id !== index)) {
      problems.push(`${label}: ballId values [${ids.join(', ')}] are not consecutive from 0 without holes`)
    }
    for (const [id, count] of idCounts) {
      if (count > 1) problems.push(`${label}: duplicate ballId ${id} in ${count} ballIdMappings rows`)
    }
    for (const [name, count] of nameCounts) {
      if (count > 1) problems.push(`${label}: duplicate ballName "${name}" in ${count} ballIdMappings rows`)
    }

    // (4) no duplicate funct7/mnemonic inside ballISA.
    const funct7Counts = new Map<number, number>()
    const mnemonicCounts = new Map<string, number>()
    for (const row of rawIsa) {
      const isa = tomlTable(row)
      if (isa === undefined) {
        throw new Error(`${label}: ballISA entry is not a table (the shared registry reader validated this file)`)
      }
      const funct7 = tomlNumber(isa['funct7'])
      const mnemonic = tomlString(isa['mnemonic'])
      if (funct7 === undefined || mnemonic === undefined) {
        throw new Error(
          `${label}: ballISA entry is missing mnemonic/funct7 (the shared registry reader validated this file)`,
        )
      }
      funct7Counts.set(funct7, (funct7Counts.get(funct7) ?? 0) + 1)
      mnemonicCounts.set(mnemonic, (mnemonicCounts.get(mnemonic) ?? 0) + 1)
    }
    for (const [funct7, count] of funct7Counts) {
      if (count > 1) problems.push(`${label}: ballISA reuses funct7 ${funct7} in ${count} rows`)
    }
    for (const [mnemonic, count] of mnemonicCounts) {
      if (count > 1) problems.push(`${label}: ballISA reuses mnemonic "${mnemonic}" in ${count} rows`)
    }

    // (5) every ball owns at least one ballISA row (dangling bids already
    // throw in the shared registry reader).
    for (const ballRow of registry.balls) {
      if (ballRow.isa.length === 0) {
        problems.push(`${label}: ball "${ballRow.ballName}" (ballId ${ballRow.ballId}) has no ballISA rows`)
      }
    }
  }

  // The ball's mapping row must exist in at least one core registry, matched
  // by ballClass equality with the emu BALL_CLASS.
  if (ballClass === undefined) {
    problems.push('ball declares no emu BALL_CLASS (see the ball-artifacts check) — registry rows cannot be matched')
  } else if (matches.length === 0) {
    problems.push(
      `ball "${ball}" (ballClass "${ballClass}") is registered in no core balldomain registry` +
        ' — its ballIdMappings row and the ballISA rows hanging off it are missing repo-wide',
    )
  } else {
    for (const { registry, row } of matches) {
      const isa = row.isa.map(isaRow => `${isaRow.mnemonic}:${isaRow.funct7}`).join(', ')
      notes.push(
        `registry ${registry.variant}: "${row.ballName}" as ballId ${row.ballId} with ballISA [${isa || 'none'}]` +
          `${row.inBW !== undefined ? `, inBW ${row.inBW}` : ''}${row.outBW !== undefined ? `, outBW ${row.outBW}` : ''}`,
      )
    }
  }

  const matchNote = `matching registry rows by ballClass "${ballClass ?? '<no emu BALL_CLASS>'}"`
  return {
    id: 'core-registry',
    pass: problems.length === 0,
    detail:
      problems.length === 0
        ? `${registryFiles.length} registry file(s) pass the registration invariants` +
          ` (check-skill items 1-6 = the ten validate keys); ${matchNote}; ${notes.join('; ')}`
        : `violations: ${problems.join('; ')}`,
  }
}

/**
 * A numeric literal sitting in a funct7 slot:
 * `#define BB_RELU_FUNC7 50` / `BB_FUNC7(50)` / `funct7 = 50` / `funct7: 50`.
 * Mnemonic references (`BB_FUNC7(RELU)`) never match (no digits), and the
 * bit-position numbers inside `FIELD(x, 0, 31)` never match either — a number
 * only counts when a `FUNC7` name is immediately in front of it or it is
 * wrapped in `BB_FUNC7(...)`. The `[uUlL]*` suffix class keeps C literals like
 * `50U` from slipping through.
 */
const FUNCT7_NUMERIC_PATTERN = new RegExp(
  [
    '\\b[A-Za-z0-9_]*FUNC7[A-Za-z0-9_]*\\s+(?:=\\s+)?(?:0x[0-9a-fA-F]+|\\d+)[uUlL]*\\b',
    '\\bBB_FUNC7\\s*\\(\\s*(?:0x[0-9a-fA-F]+|\\d+)',
    '\\bfunct7\\s*[:=]\\s*(?:0x[0-9a-fA-F]+|\\d+)',
  ].join('|'),
  'g',
)

/** Split a balanced-macro argument list on its top-level commas. */
function topLevelArguments(text: string, open: number): { args: string[]; end: number } | undefined {
  const args: string[] = []
  let depth = 0
  let start = open + 1
  for (let index = open; index < text.length; index += 1) {
    const character = text[index]
    if (character === '(') {
      depth += 1
      if (depth === 1) start = index + 1
      continue
    }
    if (character === ')') {
      depth -= 1
      if (depth === 0) {
        args.push(text.slice(start, index))
        return { args, end: index }
      }
      continue
    }
    if (character === ',' && depth === 1) {
      args.push(text.slice(start, index))
      start = index + 1
    }
  }
  return undefined
}

/**
 * (b2) `funct7-literals`: the no-hardcoded-funct7 rule (the check skill's item 7)
 * — a ball's ISA header and its MLIR lit files must not hardcode the ball's
 * funct7 numbers, because the encoding is generated from the balldomain
 * registry into the per-target `ballISA.h`. Upstream `validate` never judged
 * this (its ten keys are all registry-internal). It is judged here as a
 * blocking violation: a literal funct7 in a ball header or a lit CHECK line
 * silently survives a renumbering of the registry row it copies, which is the
 * exact failure mode the rule names. Scope: this ball's `workloads/isa/`
 * headers plus the `.mlir` files under its `workloads/mlir_tests/` tree.
 * Comments and string literals are stripped from the C headers (prose naming a
 * number is not an encoding), while a `.mlir` file is scanned raw — in a lit
 * test the `//` line IS the assertion, and `// CHECK: … funct7 = 52` hardcodes
 * the encoding just as an op attribute would. The base
 * `bb-tests/workloads/lib/bbhw/isa/NN_*.c` tree is NOT scanned — those
 * framework macros legitimately carry their own funct7.
 */
async function auditHardcodedFunct7(repo: string, ballDir: string): Promise<AuditCheck> {
  const problems: string[] = []
  const notes: string[] = []
  const targets = [
    ...(await findFiles(join(ballDir, 'workloads/isa'), '.h')),
    ...(await findFiles(join(ballDir, 'workloads/mlir_tests'), '.mlir')),
  ].sort()
  if (targets.length === 0) {
    // No header and no lit file at all: ball-artifacts / mlir-regression own
    // that absence, this check has nothing to read.
    return {
      id: 'funct7-literals',
      pass: true,
      detail: 'no workloads/isa header and no workloads/mlir_tests lit file to scan',
    }
  }
  for (const path of targets) {
    const raw = await readTextFile(path)
    if (raw === undefined) {
      throw new Error(`${relative(repo, path)} disappeared between listing and read`)
    }
    // Lit files keep their comments (see the doc above); C headers lose them.
    const text = path.endsWith('.mlir') ? raw : stripTableGenComments(raw)
    const label = relative(repo, path)
    let hit = false
    for (const match of text.matchAll(FUNCT7_NUMERIC_PATTERN)) {
      hit = true
      problems.push(
        `${label}: hardcoded funct7 literal ${JSON.stringify(match[0].trim())}` +
          ' — the encoding comes from the registry-generated ballISA.h' +
          ' (`BB_FUNC7(<MNEMONIC>)` / `buckyball_target::getBuckyballFunct7("<MNEMONIC>")`)',
      )
    }
    // `BUCKYBALL_INSTRUCTION_R_R(rs1, rs2, <funct7>)`: only the last top-level
    // argument is the encoding slot, so the rs1/rs2 bit-packing numbers above
    // it stay untouched.
    for (const macroMatch of text.matchAll(/\bBUCKYBALL_INSTRUCTION[A-Z0-9_]*/g)) {
      const open = text.indexOf('(', macroMatch.index)
      if (open === -1) continue
      const parsed = topLevelArguments(text, open)
      if (parsed === undefined || parsed.args.length === 0) continue
      const last = parsed.args[parsed.args.length - 1].trim()
      if (/^(?:0x[0-9a-fA-F]+|\d+)[uUlL]*$/.test(last)) {
        hit = true
        problems.push(
          `${label}: ${macroMatch[0]}(..., ${last}) hardcodes the funct7 argument` +
            ' — write BB_FUNC7(<MNEMONIC>) instead (check-skill item 7)',
        )
      }
    }
    if (!hit) notes.push(`${label}: no hardcoded funct7`)
  }
  return {
    id: 'funct7-literals',
    pass: problems.length === 0,
    detail:
      problems.length === 0
        ? `${targets.length} file(s) scanned, no hardcoded funct7 literal (${notes.join(', ')})`
        : `violations: ${problems.join('; ')}`,
  }
}

/**
 * (c2) `arch-ballclass`: the arch wrapper's Scala `package` + `class` must
 * spell the registry `ballClass` exactly — BBus instantiates the ball through
 * reflection on that FQCN with a `(GlobalConfig)` constructor, so a class that
 * compiles under a different FQCN is a runtime miss, not a naming nit. The
 * existing `core-registry` check only proves the registry row equals the emu
 * `BALL_CLASS`; nothing compared the Scala side until here. Only files carrying
 * the Blink wrapper (`HasBlink`) contribute FQCNs, and each distinct matched
 * `ballClass` must appear among them. A ball with no registry match is skipped
 * here — `core-registry` already fails it.
 */
async function auditArchBallClass(repo: string, ballDir: string, matches: BallRowMatch[]): Promise<AuditCheck> {
  const ballClasses = [...new Set(matches.map(match => match.row.ballClass))].sort()
  if (ballClasses.length === 0) {
    return {
      id: 'arch-ballclass',
      pass: true,
      detail: 'not judged: the ball matches no registry row by ballClass equality (see core-registry)',
    }
  }
  const scalaRoot = join(ballDir, 'arch/src/main/scala')
  const scalaFiles = await findFiles(scalaRoot, '.scala')
  const fqcn = new Set<string>()
  const problems: string[] = []
  for (const file of scalaFiles) {
    const text = await readTextFile(file)
    if (text === undefined) {
      throw new Error(`${relative(repo, file)} disappeared between listing and read`)
    }
    if (!text.includes('HasBlink')) continue
    const pkg = /^package\s+([\w.]+)/m.exec(text)
    if (pkg === null) {
      problems.push(
        `${relative(repo, file)} carries HasBlink with no top-level \`package\` clause` +
          ' — its classes have no FQCN for BBus to reflect',
      )
      continue
    }
    for (const cls of text.matchAll(/^[^\S\n]*(?:@\w+\s+)*(?:final\s+|abstract\s+|sealed\s+)*class\s+(\w+)/gm)) {
      fqcn.add(`${pkg[1]}.${cls[1]}`)
    }
  }
  for (const name of ballClasses) {
    if (fqcn.has(name)) continue
    problems.push(
      `no arch/src/main/scala wrapper declares ${name}` +
        ` (BBus reflects the registry ballClass into a (GlobalConfig) constructor;` +
        ` HasBlink classes seen: ${[...fqcn].sort().join(', ') || 'none'})`,
    )
  }
  return {
    id: 'arch-ballclass',
    pass: problems.length === 0,
    detail:
      problems.length === 0
        ? `registry ballClass [${ballClasses.join(', ')}] spelled exactly by the arch wrapper (package + class)`
        : `violations: ${problems.join('; ')}`,
  }
}

/**
 * (d) `ball-emu-contract`: the ball's `emu/src/lib.rs` must provide the three
 * symbols the build-time dispatcher chains
 * (`bbdev/api/steps/config/scripts/4_install.py:_emit_dispatch` generates
 * `configs/generated/bemu/dispatch.rs` with `#[path]` mods plus an
 * `or_else` chain over every ball crate): the BALL_CLASS constant and
 * `execute_known` / `cycles_after_issue`, both returning `Option<u64>`
 * (unknown ballClass/funct must yield None — the generated chain ends in a
 * panic, fail-hard by design). The core side of the dispatch chain is
 * generated at build time (`examples/chips/<chip>/configs/generated/bemu/`)
 * and never in-tree. The lib.rs text and BALL_CLASS come from `facts` (read
 * and parsed once in check a), so nothing is re-read here.
 */
async function auditBallEmuContract(repo: string, ballDir: string, facts: BallArtifactFacts): Promise<AuditCheck> {
  const libRsPath = join(ballDir, 'emu/src/lib.rs')
  const text = facts.emuLibRs
  if (text === undefined) {
    return {
      id: 'ball-emu-contract',
      pass: false,
      detail: `missing ${relative(repo, libRsPath)} (no bemu ball implementation)`,
    }
  }
  const problems: string[] = []

  if (facts.ballClass === undefined) {
    problems.push(`${relative(repo, libRsPath)} declares no BALL_CLASS constant`)
  }
  for (const fn of ['execute_known', 'cycles_after_issue'] as const) {
    const signature = rustFnSignature(text, fn)
    if (signature === undefined) {
      problems.push(`${relative(repo, libRsPath)} has no ${fn} function`)
    } else if (!/->\s*Option\s*<\s*u64\s*>/.test(signature)) {
      problems.push(
        `${relative(repo, libRsPath)} ${fn} does not return Option<u64>` +
          ' (the generated dispatcher chains ball crates via or_else, which needs None on a miss)',
      )
    }
  }

  // Fail-hard shape of the instruction files: `exec` must panic on an illegal
  // input, never return a sentinel. Reported as NON-BLOCKING warnings on
  // purpose — `unwrap_or_else(|| panic!(..))` is a legitimate fail-hard idiom
  // (im2col / smatmul / gemmini all use it) and only a human can tell a
  // saturation clamp (`mxfp2int`'s i32::MAX wrap) from a swallowed error, so
  // this surfaces the form instead of deciding it.
  const warnings: string[] = []
  const emuSrcDir = join(ballDir, 'emu/src')
  if (await isDirectory(emuSrcDir)) {
    for (const entry of (await listDirectory(emuSrcDir)).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.rs') || entry.name === 'lib.rs') continue
      const body = await readTextFile(join(emuSrcDir, entry.name))
      if (body === undefined) {
        throw new Error(`${relative(repo, join(emuSrcDir, entry.name))} disappeared between listing and read`)
      }
      const hits: string[] = []
      for (const [index, line] of body.split('\n').entries()) {
        const code = line.replace(/\/\/.*$/, '')
        if (/\.unwrap_or\(|\.unwrap_or_default\(/.test(code) || /\bOk\(None\)/.test(code)) {
          hits.push(`${entry.name}:${index + 1}: ${code.trim().slice(0, 80)}`)
        }
      }
      if (hits.length > 0) {
        warnings.push(
          `${entry.name} returns a sentinel where the fail-hard contract wants panic!` +
            ` (.unwrap_or(..) / .unwrap_or_default(..) / Ok(None)) — ${hits.join(' | ')}`,
        )
      }
    }
  }

  return {
    id: 'ball-emu-contract',
    pass: problems.length === 0,
    detail:
      problems.length === 0
        ? `${relative(repo, libRsPath)} provides BALL_CLASS plus execute_known / cycles_after_issue` +
          ' returning Option<u64> (the build-time dispatch chain can link the ball crate)'
        : `violations: ${problems.join('; ')}`,
    warnings: warnings.length > 0 ? warnings : undefined,
  }
}

/**
 * (e) `compiler-integration`: unconditional, mirroring
 * `compiler/scripts/pb_to_target_registry.py:_ball_compilers` (the generated
 * target-registry step of `compiler/CMakeLists.txt`): the ball's
 * `compiler/src/Dialect/Buckyball/` holds exactly one `*.td` dialect file and
 * `compiler/src/Dialect/Buckyball/Transforms/LegalizeForLLVMExport.cpp`
 * exists, or the build dies for every registered ball — the include path of
 * the dialect dir itself is resolved from the balldomain registry through
 * `--print-ball-dialect-dirs` (`compiler/CMakeLists.txt`). The
 * `Conversion/LowerBuckyball/*.cpp` pattern files are wired into the generated
 * lowering hooks when present — their absence is not a violation here, because
 * `_emit_lowering_hooks` (`compiler/scripts/pb_to_target_registry.py`, the
 * `--lowering-hooks-out` step of `compiler/CMakeLists.txt`) gates the assign /
 * bank-ssa hook lines on `is_file()` and the tile hook on a non-empty glob. The
 * legalize line is emitted unconditionally, which is sound only because
 * `_ball_compilers` has already died the build when that file is missing.
 */

/**
 * TableGen comment stripping: line (`//`) and block comments, outside string
 * literals. The hardcoded-funct7 scan on C headers needs it — prose naming a
 * number is not an encoding, so comments and strings are removed before the
 * scan (a `.mlir` file is scanned raw: in a lit test the `//` line IS the
 * assertion).
 */
function stripTableGenComments(text: string): string {
  let out = ''
  let index = 0
  while (index < text.length) {
    const character = text[index]
    const next = text[index + 1]
    if (character === '"') {
      // A string literal runs to its unescaped closing quote; keep it verbatim.
      let end = index + 1
      while (end < text.length) {
        if (text[end] === '\\') {
          end += 2
          continue
        }
        if (text[end] === '"') {
          end += 1
          break
        }
        end += 1
      }
      out += text.slice(index, end)
      index = end
      continue
    }
    if (character === '/' && next === '/') {
      const newline = text.indexOf('\n', index)
      index = newline < 0 ? text.length : newline
      continue
    }
    if (character === '/' && next === '*') {
      const close = text.indexOf('*/', index + 2)
      index = close < 0 ? text.length : close + 2
      continue
    }
    out += character
    index += 1
  }
  return out
}

/**
 * The four core-side paths this tool looks at while judging the core half of
 * `compiler-integration` (see `auditCoreLegalizeWiring`), named after the two
 * playbook sections they come from: the registration-and-integration stage
 * lists the wiring as five sites, and sites 4 and 5 are declaration plus call
 * inside one and the same file — so four paths cover all five.
 *
 * Only the two `Transforms/` paths are read for the verdict, and they are the
 * two whose absence actually dies the build or silently drops the ball's
 * lowering: the core's own `Dialect/Buckyball/Transforms/CMakeLists.txt` (it
 * compiles the ball's LegalizeForLLVMExport.cpp into
 * `<CORE>BuddyBuckyballTransforms`) and the core's own
 * `LegalizeForLLVMExport.cpp` (it declares `populate<ballName>…` /
 * `configure<ballName>…` and calls them from the two export entry points — each
 * symbol has to occur at least twice, declaration plus call). The remaining two
 * — `srcCMakeLists` (`<CORE>_BALL_COMPILER_DIALECT_DIRS`) and `unionTd` (the
 * core's `<CORE>Buckyball.td` include list) — are include/doc surfaces reported
 * in the detail but never consulted for `pass`: the tree proves their absence
 * non-fatal (a registered ball can be missing from both while still compiling
 * and being called). The backend intrinsics dir is not a site here at all —
 * `BB_BALL_BACKEND_INTRINSICS_DIRS` has zero consumers in the tree, so this
 * tool never opens it.
 */
const CORE_LEGALIZE_PATHS = {
  srcCMakeLists: 'compiler/src/CMakeLists.txt',
  unionTd: 'compiler/src/Dialect/Buckyball',
  transformsCMakeLists: 'compiler/src/Dialect/Buckyball/Transforms/CMakeLists.txt',
  transformsLegalize: 'compiler/src/Dialect/Buckyball/Transforms/LegalizeForLLVMExport.cpp',
} as const

/**
 * Static per-ball legalize manifest of the target core (the single-core build
 * path: `compiler/CMakeLists.txt` add_subdirectory's the one Core compiler
 * package, and that package's own CMake files are the only thing that compiles
 * and calls the ball's LLVM-export lowering).
 *
 * Judged only when the core actually carries such a manifest — the file exists
 * AND lists at least one ball's legalize source. A core that lists none (the
 * toy shape: its balls lower outside the Buckyball dialect) or ships no
 * compiler package at all (rocket) cannot say anything about this ball, so it
 * is reported as not judged instead of an invented violation.
 */
async function auditCoreLegalizeWiring(
  repo: string,
  core: string,
  ballDir: string,
  ballName: string,
): Promise<{ problems: string[]; notes: string[] }> {
  const problems: string[] = []
  const notes: string[] = []
  const coreRel = `examples/cores/${core}`
  const readFile = (rel: string): Promise<string | undefined> => readTextFile(join(repo, coreRel, rel))
  const transformsCmake = await readFile(CORE_LEGALIZE_PATHS.transformsCMakeLists)
  const coreLegalize = await readFile(CORE_LEGALIZE_PATHS.transformsLegalize)
  if (transformsCmake === undefined || coreLegalize === undefined) {
    notes.push(
      `${coreRel}/compiler has no static per-ball legalize manifest` +
        ` (missing ${CORE_LEGALIZE_PATHS.transformsCMakeLists}` +
        ` and/or ${CORE_LEGALIZE_PATHS.transformsLegalize}) — core-side wiring not judged`,
    )
    return { problems, notes }
  }
  // Ball-dir names of every `examples/balls/<x>/…LegalizeForLLVMExport.cpp` the
  // core's own Transforms manifest compiles.
  const ballLegalizePattern =
    /examples\/balls\/([^/\s]+)\/compiler\/src\/Dialect\/Buckyball\/Transforms\/LegalizeForLLVMExport\.cpp/g
  const compiled = [...transformsCmake.matchAll(ballLegalizePattern)].map(match => match[1])
  if (compiled.length === 0) {
    notes.push(
      `${coreRel}/${CORE_LEGALIZE_PATHS.transformsCMakeLists} compiles no ball` +
        ' LegalizeForLLVMExport.cpp at all — this core wires no ball into the' +
        ' Buckyball LLVM-export path (the toy shape: its balls lower outside the dialect),' +
        ' so the manifest says nothing about this ball — core-side wiring not judged',
    )
    return { problems, notes }
  }
  const legalizeRel = relative(
    repo,
    join(ballDir, 'compiler/src/Dialect/Buckyball/Transforms/LegalizeForLLVMExport.cpp'),
  )
  const ballDirName = legalizeRel.split('/')[2]
  if (!compiled.includes(ballDirName)) {
    problems.push(
      `${coreRel}/${CORE_LEGALIZE_PATHS.transformsCMakeLists}: the core compiles` +
        ` ${compiled.length} ball LegalizeForLLVMExport.cpp file(s) but not ${legalizeRel}` +
        ' — the dialect op is tablegen-ed into the core union dialect while the' +
        ' LLVM-export lowering of this ball is never compiled' +
        ' (single-core build path, compiler/CMakeLists.txt).',
    )
  } else {
    notes.push(`${coreRel}/${CORE_LEGALIZE_PATHS.transformsCMakeLists} compiles ${legalizeRel}`)
  }
  for (const [site, symbol] of [
    ['populate', `populate${ballName}LegalizeForLLVMExportPatterns`],
    ['configure', `configure${ballName}LegalizeForExportTarget`],
  ] as const) {
    const hits = coreLegalize.split(symbol).length - 1
    // Declaration + call site: a manifest that only declares the symbol leaves
    // the pattern compiled but never registered, which fails silently at
    // conversion time instead of at link time.
    if (hits === 0) {
      problems.push(
        `${coreRel}/${CORE_LEGALIZE_PATHS.transformsLegalize}: no reference to \`${symbol}\`` +
          ` — the core's ${site} entry never ${site === 'populate' ? 'registers' : 'marks illegal'} the ball's op`,
      )
    } else if (hits < 2) {
      problems.push(
        `${coreRel}/${CORE_LEGALIZE_PATHS.transformsLegalize}: \`${symbol}\` appears once` +
          ` (declaration only) — the core's ${site} entry point never calls it`,
      )
    } else {
      notes.push(`${coreRel}/${CORE_LEGALIZE_PATHS.transformsLegalize}: ${symbol} ×${hits}`)
    }
  }

  // The two non-gate include/doc sites: reported, never deciding pass.
  const soft: string[] = []
  const srcCmake = await readFile(CORE_LEGALIZE_PATHS.srcCMakeLists)
  if (srcCmake !== undefined && srcCmake.includes(`examples/balls/${ballDirName}/compiler/src/Dialect/Buckyball`)) {
    soft.push(`${coreRel}/compiler/src/CMakeLists.txt: <CORE>_BALL_COMPILER_DIALECT_DIRS lists the ball dir`)
  } else {
    soft.push(
      `${coreRel}/compiler/src/CMakeLists.txt: ball dir NOT in <CORE>_BALL_COMPILER_DIALECT_DIRS (include site, not a build gate)`,
    )
  }
  const coreDir = join(repo, coreRel, CORE_LEGALIZE_PATHS.unionTd)
  if (await isDirectory(coreDir)) {
    const tdFiles = (await listDirectory(coreDir)).filter(
      entry => entry.kind === 'file' && entry.name.endsWith('.td') && entry.name !== 'Buckyball.td',
    )
    let mounted = false
    for (const entry of tdFiles) {
      const text = await readTextFile(join(coreDir, entry.name))
      if (text !== undefined && new RegExp(`include\\s+"${ballName}\\.td"`).test(text)) mounted = true
    }
    soft.push(
      mounted
        ? `${coreRel}/${CORE_LEGALIZE_PATHS.unionTd}: the core union TD includes ${ballName}.td`
        : `${coreRel}/${CORE_LEGALIZE_PATHS.unionTd}: ${ballName}.td not included by the core union TD (doc site, not a build gate)`,
    )
  }
  notes.push(...soft)
  return { problems, notes }
}

async function auditCompilerIntegration(
  repo: string,
  ballDir: string,
  core: string,
  ballName: string | undefined,
): Promise<AuditCheck> {
  const problems: string[] = []
  const notes: string[] = []
  const dialectDir = join(ballDir, 'compiler/src/Dialect/Buckyball')

  // Ball side: exactly one dialect .td (0 or >=2 both die the build).
  const tdFiles: string[] = []
  if (await isDirectory(dialectDir)) {
    for (const entry of await listDirectory(dialectDir)) {
      if (entry.kind === 'file' && entry.name.endsWith('.td')) tdFiles.push(entry.name)
    }
  }
  if (tdFiles.length !== 1) {
    problems.push(
      `${relative(repo, dialectDir)}: expected exactly one *.td dialect file` +
        ` (pb_to_target_registry._ball_compilers dies otherwise), found ${tdFiles.length}` +
        (tdFiles.length > 0 ? ` [${tdFiles.join(', ')}]` : ''),
    )
  } else {
    notes.push(`dialect TD ${tdFiles[0]}`)
  }
  const legalizePath = join(dialectDir, 'Transforms/LegalizeForLLVMExport.cpp')
  const legalizePresent = await isFile(legalizePath)
  if (!legalizePresent) {
    problems.push(`missing ${relative(repo, legalizePath)} (pb_to_target_registry: "missing LLVM export lowering")`)
  } else {
    notes.push('Transforms/LegalizeForLLVMExport.cpp present')
  }

  // Core side of the same deliverable: on a single-core chip the core's own
  // CMake files are what compile and call the ball's lowering, so "the ball
  // ships its legalize file" is only half the gate. Skipped (not failed) when
  // the ball owns no row in the target core — there is no dispatch to wire.
  if (ballName !== undefined && legalizePresent) {
    const wiring = await auditCoreLegalizeWiring(repo, core, ballDir, ballName)
    problems.push(...wiring.problems)
    notes.push(...wiring.notes)
  } else if (ballName === undefined) {
    notes.push(
      `core-side legalize wiring not judged: the ball owns no ballIdMappings row in core` +
        ` ${core} (see core-registry), so there is no core dispatch to wire`,
    )
  }

  return {
    id: 'compiler-integration',
    pass: problems.length === 0,
    detail: problems.length === 0 ? notes.join('; ') : `violations: ${problems.join('; ')}`,
  }
}

/**
 * (f) `chip-regression` + (g) `mlir-regression`: every chip that references the
 * ball (explicit `chip` argument, or the reverse lookup over `examples/chips/`
 * toml files containing `cores/<core>/configs` for one of the ball's registering
 * cores — tile include chains do) and actually ships a bemu batch lane
 * (`regression/batch/bemu/workloads-elf.toml`) must list the ball's test stems in
 * that table: `<chip>-<design>-ctest-<stem>-baremetal` for each ctest stem and
 * `<chip>-<design>-mlirtest-<test-id>-baremetal` for each MLIRTest, where
 * `<design>` is the stem of the `[designs] include` in the chip's
 * `configs/chip.toml`. A chip without the table runs no bemu batch lane, so it is
 * reported as skipped, never as a violation. Severity differs by lane:
 * - ctest stems mirror what workload discovery hard-errors on: only structurally
 *   broken elf-lane tables (missing, unparseable, empty, non-string entries) and
 *   an undeterminable design token are violations, while a stem absent from the
 *   elf table is a discovery warning (batch tables may deliberately exclude
 *   unsupported tests) and the whole pk table (`workloads-pk.toml`, `-linux`
 *   entries) is advisory;
 * - mlirtest stems are blocking on the elf side: MLIRTest plus its bemu
 *   regression registration is a minimum delivery item (the playbook's stage-4
 *   phase-5 checklist), even though the cmake side
 *   only `continue()`s on a missing `mlir_tests` directory
 *   (`bb-tests/workloads/CMakeLists.txt`) — so nothing but this check and
 *   that checklist forces it. A ball shipping no `.mlir` under
 *   `workloads/mlir_tests/{bank,ball}` fails the same check. pk-side mlir
 *   findings stay advisory.
 * Both checks share one table read; `warnings` never affects `pass` or the report
 * result.
 */
async function auditRegressionLanes(
  repo: string,
  facts: BallArtifactFacts,
  matches: BallRowMatch[],
  chipArg: string | undefined,
): Promise<{ checks: AuditCheck[]; chips: string[] }> {
  const problems: string[] = []
  const warnings: string[] = []
  const mlirProblems: string[] = []
  const mlirWarnings: string[] = []
  const chips: string[] = []
  /** Both regression ids fail together on anything that scopes no chip at all. */
  const unscoopeable = (detail: string, scoped: string[]): { checks: AuditCheck[]; chips: string[] } => ({
    checks: [
      { id: 'chip-regression', pass: false, detail },
      // Delivery findings about the ball itself stay visible next to the
      // scoping failure, so an empty mlir_tests tree is never masked by it.
      { id: 'mlir-regression', pass: false, detail: [...mlirProblems, detail].join('; ') },
    ],
    chips: scoped,
  })

  if (facts.mlirStems.length === 0) {
    mlirProblems.push(
      'workloads/mlir_tests/{bank,ball} ships no *.mlir — MLIRTest is a mandatory' +
        ' ball-align Phase-5 delivery item',
    )
  }

  if (chipArg !== undefined) {
    const chipDir = resolveWithin(repo, join('examples/chips', chipArg), 'chip')
    if (!(await isDirectory(chipDir))) {
      return unscoopeable(`chip directory ${relative(repo, chipDir)} does not exist`, [chipArg])
    }
    chips.push(chipArg)
  } else {
    const registrationCores = [...new Set(matches.map(match => match.registry.core))].sort()
    if (registrationCores.length === 0) {
      return unscoopeable(
        'the ball is registered in no core balldomain registry (see core-registry)' +
          ' — no chip references it, so its regression tables have nothing to attach to',
        [],
      )
    }
    // Reverse lookup: a chip covers the ball when its configs/ mention any
    // registering core (tiles include cores/<core>/configs).
    const chipsDir = join(repo, 'examples/chips')
    if (!(await isDirectory(chipsDir))) {
      throw new Error(`buckyball_ball_audit: ${chipsDir} does not exist`)
    }
    for (const entry of await listDirectory(chipsDir)) {
      if (entry.kind !== 'directory') continue
      if (!isSafeSegmentName(entry.name)) {
        throw new Error(`invalid chip directory name: ${entry.name}`)
      }
      const configsDir = join(chipsDir, entry.name, 'configs')
      if (!(await isDirectory(configsDir))) continue
      let referenced = false
      const needles = registrationCores.map(core => `cores/${core}/configs`)
      for (const tomlPath of await findFiles(configsDir, '.toml')) {
        const text = await readTextFile(tomlPath)
        if (text === undefined) {
          throw new Error(`${relative(repo, tomlPath)} disappeared between listing and read`)
        }
        if (needles.some(needle => text.includes(needle))) {
          referenced = true
          break
        }
      }
      if (referenced) chips.push(entry.name)
    }
    chips.sort()
    if (chips.length === 0) {
      return unscoopeable(
        `no chip under examples/chips/ references the ball's registering cores [${registrationCores.join(', ')}]` +
          " — the ball's regression has nothing to attach to",
        [],
      )
    }
  }

  // Only chips that ship a bemu batch table can carry the ball's regression
  // entries; the rest run no bemu lane at all.
  const judged: string[] = []
  for (const chip of chips) {
    const elfPath = join(repo, 'examples/chips', chip, 'regression/batch/bemu/workloads-elf.toml')
    if (await isFile(elfPath)) {
      judged.push(chip)
    } else {
      const note = `chip ${chip}: no regression/batch/bemu/ table — skipped, not judged`
      warnings.push(note)
      mlirWarnings.push(note)
    }
  }

  for (const chip of judged) {
    // The regression entry design token: stem of the [designs] include in the
    // chip's configs/chip.toml.
    const chipTomlPath = join(repo, 'examples/chips', chip, 'configs/chip.toml')
    const chipTomlText = await readTextFile(chipTomlPath)
    let design: string | undefined
    if (chipTomlText === undefined) {
      problems.push(`missing ${relative(repo, chipTomlPath)} (the regression entry design token cannot be determined)`)
    } else {
      const parsed = tryParseToml(chipTomlText)
      if (!parsed.ok) {
        problems.push(`${relative(repo, chipTomlPath)} parse error (${parsed.error})`)
      } else {
        const designs = tomlTable(parsed.table['designs'])
        const include = designs === undefined ? undefined : tomlString(designs['include'])
        if (include === undefined) {
          problems.push(
            `${relative(repo, chipTomlPath)} has no [designs] include (the regression entry design token cannot be determined)`,
          )
        } else {
          const stem = include.slice(include.lastIndexOf('/') + 1)
          design = stem.endsWith('.toml') ? stem.slice(0, -'.toml'.length) : stem
        }
      }
    }
    if (design === undefined) continue

    for (const [kind, suffix] of [
      ['elf', 'baremetal'],
      ['pk', 'linux'],
    ] as const) {
      // The pk table is advisory — anything found there is a warning. The elf
      // table is the one a bemu batch run consumes, so a broken one fails.
      const structural = kind === 'pk' ? warnings : problems
      const tomlPath = join(repo, 'examples/chips', chip, `regression/batch/bemu/workloads-${kind}.toml`)
      const label = relative(repo, tomlPath)
      const text = await readTextFile(tomlPath)
      if (text === undefined) {
        structural.push(`${label}: missing`)
        continue
      }
      const parsed = tryParseToml(text)
      if (!parsed.ok) {
        structural.push(`${label}: parse error (${parsed.error})`)
        continue
      }
      const tests = tomlArray(tomlTable(parsed.table['workloads'])?.['tests']) ?? []
      if (tests.length === 0) {
        structural.push(`${label}: [workloads] tests is empty`)
        continue
      }
      for (const test of tests) {
        if (typeof test !== 'string') structural.push(`${label}: non-string test entry`)
      }
      const entries = tests.filter((test): test is string => typeof test === 'string')
      for (const stem of facts.ctestStems) {
        const expected = `${chip}-${design}-ctest-${stem}-${suffix}`
        if (!entries.includes(expected)) {
          warnings.push(`${label}: no entry for ctest stem "${stem}" (expected ${expected})`)
        }
      }
      // MLIRTest registration is a delivery item on the bemu elf lane; the pk
      // lane keeps the advisory severity it has for ctest stems.
      for (const testId of facts.mlirStems) {
        const expected = `${chip}-${design}-mlirtest-${testId}-${suffix}`
        if (entries.includes(expected)) continue
        const finding = `${label}: no entry for mlirtest id "${testId}" (expected ${expected})`
        if (kind === 'elf') mlirProblems.push(finding)
        else mlirWarnings.push(finding)
      }
    }
  }

  const ctestNote =
    facts.ctestStems.length === 0
      ? 'ball ships no workloads/ctests/*.c — nothing to check (ball-artifacts flags the missing ctests)'
      : `${facts.ctestStems.length} ctest stem(s) [${facts.ctestStems.join(', ')}]`
  const mlirNote =
    facts.mlirStems.length === 0
      ? 'ball ships no workloads/mlir_tests/{bank,ball}/*.mlir'
      : `${facts.mlirStems.length} mlirtest id(s) [${facts.mlirStems.join(', ')}]`
  const judgeNote =
    judged.length === 0
      ? 'no chip referencing the ball ships regression/batch/bemu/ — nothing to judge'
      : `chips [${judged.join(', ')}] judged against regression/batch/bemu/workloads-elf.toml`
  // A structurally broken elf lane blocks both ids: no stem of either kind can
  // be registered in a table that does not parse.
  const mlirViolations = [...mlirProblems, ...problems]
  return {
    checks: [
      {
        id: 'chip-regression',
        pass: problems.length === 0,
        detail:
          problems.length === 0
            ? `${judgeNote}: ${ctestNote} as <chip>-<design>-ctest-<stem>-baremetal`
            : `violations: ${problems.join('; ')}`,
        warnings: warnings.length > 0 ? warnings : undefined,
      },
      {
        id: 'mlir-regression',
        pass: mlirViolations.length === 0,
        detail:
          mlirViolations.length === 0
            ? `${judgeNote}: ${mlirNote} as <chip>-<design>-mlirtest-<test-id>-baremetal`
            : `violations: ${mlirViolations.join('; ')}`,
        warnings: mlirWarnings.length > 0 ? mlirWarnings : undefined,
      },
    ],
    chips,
  }
}

/**
 * Run all checks for one ball against one core; missing pieces surface as
 * failed checks, not throws (repo-level structure throws, see module doc).
 */
async function runBallAudit(repo: string, ball: string, core: string, chip?: string): Promise<BallAuditReport> {
  const checks: AuditCheck[] = []
  const report: BallAuditReport = { ball, core, chips: [], result: 'REQUIRES FIX', checks }
  const ballDir = resolveWithin(repo, join('examples/balls', ball), 'ball')
  if (!(await isDirectory(ballDir))) {
    checks.push({ id: 'ball-artifacts', pass: false, detail: `missing ball directory ${relative(repo, ballDir)}` })
    return report
  }
  report.dir = relative(repo, ballDir)
  const isaDir = join(repo, 'bb-tests/workloads/lib/bbhw/isa')
  const ballsDir = join(repo, 'examples/balls')

  // All cores' registries, parsed by the reader shared with ball-index /
  // isa-occupancy (structural damage throws). Needed both for the ball's
  // registered funct7 set (all cores), the target core's registry files, the
  // BB_FUNC7 mnemonic resolution of the isa-macro check, and the registering
  // cores that drive the compiler and regression checks.
  const registries = await listBalldomainRegistries(repo)

  const { check: artifactsCheck, facts } = await auditBallArtifacts(repo, ballDir)
  checks.push(artifactsCheck)

  // Every registry row whose ballClass equals the emu BALL_CLASS — the ball's
  // registration is ball-centric (matched across all cores), not scoped to
  // the target core.
  const matches: BallRowMatch[] = []
  if (facts.ballClass !== undefined) {
    for (const registry of registries) {
      for (const row of registry.balls) {
        if (row.ballClass === facts.ballClass) matches.push({ registry, row })
      }
    }
  }

  // funct7 set covered by the isa macros: every funct7 the ball implements
  // (emu instruction file prefixes) or registers (ballISA rows of the
  // matching rows). Both sources are facts about the ball — no conditional
  // input set.
  const registeredFunct7s = new Set<number>()
  for (const { row } of matches) {
    for (const isaRow of row.isa) registeredFunct7s.add(isaRow.funct7)
  }
  const funct7sToCover = [...new Set([...facts.emuFunct7s, ...registeredFunct7s])].sort((a, b) => a - b)

  checks.push(await auditIsaMacros(repo, isaDir, ballsDir, ball, funct7sToCover, registries))
  checks.push(await auditHardcodedFunct7(repo, ballDir))
  checks.push(await auditCoreRegistry(repo, core, ball, facts.ballClass, registries, matches))
  checks.push(await auditArchBallClass(repo, ballDir, matches))
  checks.push(await auditBallEmuContract(repo, ballDir, facts))
  // The core dispatch names the ball by its registry `ballName` (the populate
  // symbol is `populate<ballName>LegalizeForLLVMExportPatterns`), so the
  // core-wiring gate can only run when the ball owns a row in the target core.
  const targetCoreName = matches.find(match => match.registry.core === core)?.row.ballName
  checks.push(await auditCompilerIntegration(repo, ballDir, core, targetCoreName))
  const { checks: regressionChecks, chips } = await auditRegressionLanes(repo, facts, matches, chip)
  checks.push(...regressionChecks)
  report.chips = chips

  report.result = checks.every(check => check.pass) ? 'ACCEPT' : 'REQUIRES FIX'
  return report
}

/** Build the `buckyball_ball_audit` tool definition. */
export function defineBallAuditTool(ctx: Context, config: RepoPathConfig) {
  return defineTool({
    name: 'buckyball_ball_audit',
    description:
      '对一个 examples/balls/<ball>/ 针对目标 core examples/cores/<core>/ 做只读静态验收' +
      '（新 ball 交付 gh pr create 前的终检闸门：九项判据逐项 pass 才 ACCEPT，任何 violations' +
      ' 均 REQUIRES FIX）。九项判据：ball-artifacts（arch Blink wrapper 三件套、configs/ 至少' +
      ' 一份 *.toml、emu lib.rs 的 BALL_CLASS 与被 #[path] 引用的指令文件、ctests 的' +
      ' add_buckyball_ctests 清单）、isa-macro（ball 实现/注册的每个 funct7 都有基础宏或' +
      ' BB_FUNC7 认领；只有目标 ball 自己的 BB_FUNC7 解析不到才 FAIL）、funct7-literals' +
      '（本 ball 的 workloads/isa/ 头文件与 workloads/mlir_tests/ 的 .mlir 禁止 funct7' +
      ' 数字字面量）、core-registry（注册不变量 + ballClass 全等匹配，config= 悬空即抛错）、' +
      ' arch-ballclass（Scala package+class 与注册 ballClass 全等）、ball-emu-contract' +
      '（BALL_CLASS + execute_known/cycles_after_issue 返回 Option<u64>）、' +
      ' compiler-integration（ball 侧最小 compiler 集 + 单核 core 侧接线第 3、4、5 处）、' +
      ' chip-regression（ctest stem 进被判定 chip 的 workloads-elf.toml——未进只警告，' +
      ' elf 侧结构不一致才 FAIL、pk 侧全部 advisory）、mlir-regression（mlirtest stem' +
      ' 未进 elf 清单或未交付 .mlir 即 blocking）。三项另带非阻断 warnings' +
      '（ball-emu-contract 哨兵形态、两项回归判定），warnings 从不决定 pass。' +
      ' 判据细节与对应设计方法见 skill ball-design-guide；仓库事实现查见 skill bb-knowledge。' +
      ' 只读。',
    parameters: {
      ball: {
        type: 'string',
        required: true,
        description: 'examples/balls/ 下的 ball 目录名，例如 "relu"',
      },
      core: {
        type: 'string',
        required: true,
        description:
          '目标 core 的 examples/cores/ 目录名，例如 "pebble"；' +
          'ball 的注册行按 ballClass 全等在全部 core 注册表中匹配',
      },
      chip: {
        type: 'string',
        description:
          '可选：检查回归清单用的 chip 目录名；缺省反查 examples/chips/ 下 configs/' +
          ' 引用 ball 实际注册 core 的全部 chip，其中只有带 regression/batch/bemu/' +
          'workloads-elf.toml 的被判定，其余记为跳过',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // Sanitize first: reject path separators and traversal outright, then
      // confine the composed directories inside the repository root.
      if (typeof args.ball !== 'string' || !isSafeSegmentName(args.ball)) {
        throw new Error(`invalid ball directory name: ${args.ball}`)
      }
      if (typeof args.core !== 'string' || !isSafeSegmentName(args.core)) {
        throw new Error(`invalid core directory name: ${args.core}`)
      }
      // throw-don't-guess: an optional parameter present but not a string is a
      // caller bug, not a coercion candidate.
      if (args.chip !== undefined && typeof args.chip !== 'string') {
        throw new Error(
          `buckyball_ball_audit: chip must be a string (examples/chips/ directory name),` +
            ` got: ${JSON.stringify(args.chip)}`,
        )
      }
      if (args.chip !== undefined && !isSafeSegmentName(args.chip)) {
        throw new Error(`invalid chip directory name: ${args.chip}`)
      }
      const repo = resolve(resolveRepoPath(ctx, config))
      // Repo-level structure: missing entirely means the checkout itself is
      // wrong, so throw with a path hint instead of reporting per-ball
      // failures against the wrong tree.
      for (const dir of [
        join(repo, 'examples/balls'),
        join(repo, 'examples/cores'),
        join(repo, 'bb-tests/workloads/lib/bbhw/isa'),
        join(repo, 'examples/chips'),
      ]) {
        if (!(await isDirectory(dir))) {
          throw new Error(
            `buckyball_ball_audit: ${dir} does not exist` +
              ` — the resolved buckyball checkout is "${repo}" (config.repoPath override or the env-builder selection)`,
          )
        }
      }
      const report = await runBallAudit(repo, args.ball, args.core, args.chip)
      exec.signal.throwIfAborted()
      return JSON.stringify(report, null, 2)
    },
  })
}
