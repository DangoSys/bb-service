/**
 * `buckyball_chip_audit` performs the read-only final acceptance check over
 * one chip at `examples/chips/<chip>/`. Every check yields `{ id, pass,
 * detail }`; the overall result is ACCEPT only when all checks pass. Check
 * semantics mirror the real consumers in the Buckyball repository:
 *
 * - `bbdev/api/utils/chip.py` (`resolve_chip_compiler_core`, runtime manifests);
 * - `arch/.../TomlConfigLoader.scala` (`nTiles == tiles.size`, include chain);
 * - `bbdev/api/utils/path.py get_chip_from_config` (config class names must be
 *   globally unique across all chips);
 * - `bb-tests/workloads/src/CTest/CMakeLists.txt` (`chip-workloads-build`);
 * - `bebop/tests/common/discovery/workloads_toml.rs` (`[workloads] tests`).
 *
 * The `strict` parameter (default `true`) implements the one sanctioned
 * downgrade (exploration doc §13 ruling 1): under `strict=false`, a core whose
 * manifest parses, names the core correctly, but has no `[core] compiler` key
 * passes `compiler-core` with `level: 'warn'` instead of failing — rocket-kind
 * cores legitimately ship no compiler package, so `bbdev compiler --build`
 * cannot target a chip that selects one. Every other problem fails in both
 * modes: the audit is the acceptance gate for NEW chips, and reference chips
 * that predate it (poly/goban/multi-rocket: no regression tree, variant config
 * naming) honestly report REQUIRES FIX.
 * @module dsh-chip-designer/tools/chip-audit
 */

import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  isDirectory,
  isFile,
  isSafeSegmentName,
  listDirectory,
  readTextFile,
  resolveInsideRepo,
  resolveWithin,
} from './fs-util.ts'
import { parseToml, tomlArray, tomlNumber, tomlString, tomlTable, type TomlTable } from './toml-mini.ts'

/** Plugin config slice this tool needs. */
export interface ChipAuditConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** One audit check outcome. */
export interface AuditCheck {
  id: string
  pass: boolean
  /** `'warn'` when the check passed but carried a non-blocking warning; absent = `'error'`. */
  level?: 'warn'
  detail: string
}

/** Full audit report returned as the tool's canonical JSON value. */
export interface ChipAuditReport {
  chip: string
  /** Chip directory relative to the repository root (when it exists). */
  dir?: string
  /** The strictness level the report ran at (parameter, default `true`). */
  strict: boolean
  result: 'ACCEPT' | 'REQUIRES FIX'
  checks: AuditCheck[]
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Capitalize as written: `multi-rocket` -> `MultiRocket` (canonical names). */
function capitalizedName(chip: string): string {
  return chip.split('-').map(segment => segment === '' ? '' : segment[0].toUpperCase() + segment.slice(1)).join('')
}

/** Parse TOML text, degrading to an error message instead of throwing. */
function tryParseToml(text: string): { table?: TomlTable, error?: string } {
  try {
    return { table: parseToml(text) }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** Collect problems in one regression batch TOML's test list. */
function stemProblems(
  chip: string,
  fileLabel: string,
  kind: 'elf' | 'pk',
  backend: string,
  tests: unknown[],
): string[] {
  // Two binary-naming schemes coexist (see bb-tests/workloads CMake):
  // - CTest workloads: `${chip}_${stem}-singlecore-baremetal` / `-linux`
  //   (hyphen before the suffix, BuckyballWorkloads.cmake);
  // - OpTest MLIR workloads: `${chip}_optest_${id}_singlecore-baremetal` /
  //   `_linux` (underscore before the suffix, BuckyballMlirTests.cmake:67).
  const stem = new RegExp(`^${escapeRegExp(chip)}_[A-Za-z0-9_]+[-_](singlecore-baremetal|multicore-baremetal|linux)$`)
  const problems: string[] = []
  for (const test of tests) {
    if (typeof test !== 'string') {
      problems.push(`${fileLabel}: non-string test entry`)
      continue
    }
    // p2e pk batches boot the OpenSBI kernel payload (search_path "kernel");
    // every other batch lists workload ELF stems named by the CMake build.
    const ok = backend === 'p2e' && kind === 'pk'
      ? test === `fw_payload-${chip}-pk` || stem.test(test)
      : stem.test(test)
    if (!ok) {
      problems.push(`${fileLabel}: unexpected test stem "${test}"`)
    }
  }
  return problems
}

/**
 * Check the regression/batch tree (bemu/verilator/p2e x elf/pk).
 *
 * Unconditional per the spec: a NEW chip must ship the six canonical batch
 * files (exploration doc §4.5 item 9), so a missing tree fails — reference
 * chips that predate the audit report the same failure, which is the honest
 * verdict for a new-chip gate.
 */
async function auditRegressionBatch(
  repo: string,
  chip: string,
  chipDir: string,
): Promise<AuditCheck> {
  const batchDir = join(chipDir, 'regression/batch')
  const violations: string[] = []
  let canonicalChecked = 0
  let variantChecked = 0
  for (const backend of ['bemu', 'verilator', 'p2e']) {
    const backendDir = join(batchDir, backend)
    for (const kind of ['elf', 'pk'] as const) {
      const fileLabel = `regression/batch/${backend}/workloads-${kind}.toml`
      const text = await readTextFile(join(batchDir, backend, `workloads-${kind}.toml`))
      if (text === undefined) {
        violations.push(`${fileLabel}: missing`)
        continue
      }
      canonicalChecked++
      const parsed = tryParseToml(text)
      if (parsed.error !== undefined || parsed.table === undefined) {
        violations.push(`${fileLabel}: parse error (${parsed.error ?? 'unknown'})`)
        continue
      }
      const tests = tomlArray(tomlTable(parsed.table['workloads'])?.['tests']) ?? []
      if (tests.length === 0) {
        violations.push(`${fileLabel}: [workloads] tests is empty`)
        continue
      }
      violations.push(...stemProblems(chip, fileLabel, kind, backend, tests))
    }
    // Variant batch files (rushB/diff sets): presence, parse, non-empty only —
    // their stem grammar intentionally differs per backend. Backends may have
    // no variant sets at all (no directory), which is data, not an error.
    if (await isDirectory(backendDir)) {
      for (const entry of await listDirectory(backendDir)) {
        if (entry.kind !== 'file' || !/^workloads-.+\.toml$/.test(entry.name)) continue
        if (entry.name === 'workloads-elf.toml' || entry.name === 'workloads-pk.toml') continue
        const fileLabel = `regression/batch/${backend}/${entry.name}`
        const text = await readTextFile(join(backendDir, entry.name))
        if (text === undefined) {
          violations.push(`${fileLabel}: unreadable`)
          continue
        }
        variantChecked++
        const parsed = tryParseToml(text)
        if (parsed.error !== undefined || parsed.table === undefined) {
          violations.push(`${fileLabel}: parse error (${parsed.error ?? 'unknown'})`)
          continue
        }
        const tests = tomlArray(tomlTable(parsed.table['workloads'])?.['tests']) ?? []
        if (tests.length === 0) violations.push(`${fileLabel}: [workloads] tests is empty`)
      }
    }
  }
  const grammar = `stems ${chip}_*[-_]{singlecore-baremetal|multicore-baremetal|linux} `
    + `(CTest uses '-', OpTest uses '_'); p2e pk additionally accepts fw_payload-${chip}-pk`
  if (violations.length > 0) {
    return { id: 'regression-batch', pass: false, detail: `${canonicalChecked} canonical + ${variantChecked} variant batch files checked; violations: ${violations.join('; ')}` }
  }
  return {
    id: 'regression-batch',
    pass: true,
    detail: `${canonicalChecked} canonical + ${variantChecked} variant batch files ok; stem grammar: ${grammar}`,
  }
}

/** Check workloads/CMakeLists.txt provides (or delegates to) the target. */
async function auditWorkloadsCmake(repo: string, chip: string, chipDir: string): Promise<AuditCheck> {
  const cmakePath = join(chipDir, 'workloads/CMakeLists.txt')
  const text = await readTextFile(cmakePath)
  if (text === undefined) {
    return { id: 'workloads-cmake', pass: false, detail: `missing ${relative(repo, cmakePath)} (required by bb-tests/workloads/src/CTest/CMakeLists.txt)` }
  }
  if (/add_custom_target\s*\(\s*chip-workloads-build\b/.test(text)) {
    return { id: 'workloads-cmake', pass: true, detail: `${relative(repo, cmakePath)} defines the chip-workloads-build target` }
  }
  // poly-style delegation: the file pulls in another chip's workloads tree,
  // which itself must define the target (CMake checks the composed target set).
  const delegates = [...text.matchAll(/examples\/chips\/([A-Za-z0-9._-]+)\/workloads/g)]
    .map(match => match[1])
    .filter(name => name !== chip)
  for (const delegate of [...new Set(delegates)]) {
    const delegateCmake = join(repo, 'examples/chips', delegate, 'workloads/CMakeLists.txt')
    const delegateText = await readTextFile(delegateCmake)
    if (delegateText !== undefined && /add_custom_target\s*\(\s*chip-workloads-build\b/.test(delegateText)) {
      return {
        id: 'workloads-cmake',
        pass: true,
        detail: `${relative(repo, cmakePath)} delegates to examples/chips/${delegate}/workloads, which defines chip-workloads-build`,
      }
    }
  }
  return {
    id: 'workloads-cmake',
    pass: false,
    detail: `${relative(repo, cmakePath)} neither defines chip-workloads-build nor delegates to another chip's workloads that does`,
  }
}

/**
 * Recursively collect all `*.scala` file paths under `root`. Chips always
 * ship `arch/`, but `examples/chips/` also holds shared non-chip directories
 * (e.g. `cmake/`), so a missing root contributes no files — decided here,
 * explicitly, not by a hidden empty-list fallback inside listDirectory.
 */
async function findScalaFiles(root: string): Promise<string[]> {
  if (!(await isDirectory(root))) return []
  const entries = await listDirectory(root)
  const files: string[] = []
  for (const entry of entries) {
    const path = `${root}/${entry.name}`
    if (entry.kind === 'directory') files.push(...await findScalaFiles(path))
    else if (entry.kind === 'file' && entry.name.endsWith('.scala')) files.push(path)
  }
  return files.sort()
}

/** Check the verilator/p2e target config classes and their global uniqueness. */
async function auditSimTargetConfigs(repo: string, chip: string, chipDir: string): Promise<AuditCheck> {
  const verilatorPath = join(chipDir, 'arch/src/main/scala/sims/verilator/TargetConfigs.scala')
  const p2ePath = join(chipDir, 'arch/src/main/scala/sims/p2e/TargetConfigs.scala')
  const problems: string[] = []
  const declaredHere: string[] = []

  const verilatorText = await readTextFile(verilatorPath)
  if (verilatorText === undefined) {
    problems.push(`missing ${relative(repo, verilatorPath)}`)
  } else {
    const classes = [...verilatorText.matchAll(/\bclass\s+(\w+Config)\b/g)]
      .map(match => match[1])
      .filter(name => name.includes('Verilator'))
    if (classes.length === 0) problems.push(`${relative(repo, verilatorPath)} defines no *VerilatorConfig class`)
    declaredHere.push(...classes)
  }
  const p2eText = await readTextFile(p2ePath)
  if (p2eText === undefined) {
    problems.push(`missing ${relative(repo, p2ePath)}`)
  } else {
    const classes = [...p2eText.matchAll(/\bclass\s+(\w+Config)\b/g)]
      .map(match => match[1])
      .filter(name => name.includes('P2E'))
    if (classes.length === 0) problems.push(`${relative(repo, p2ePath)} defines no *P2E*Config class`)
    declaredHere.push(...classes)
  }

  // Reverse mapping contract (bbdev/api/utils/path.py get_chip_from_config):
  // every simulation config class name must resolve to exactly one chip.
  const owners = new Map<string, Set<string>>()
  const chipsDir = join(repo, 'examples/chips')
  if (!(await isDirectory(chipsDir))) {
    throw new Error(
      `buckyball_chip_audit: ${chipsDir} does not exist`
      + ` — check the plugin config repoPath (currently "${repo}")`,
    )
  }
  for (const sibling of await listDirectory(chipsDir)) {
    if (sibling.kind !== 'directory') continue
    const scalaRoot = join(chipsDir, sibling.name, 'arch')
    for (const file of await findScalaFiles(scalaRoot)) {
      const text = await readTextFile(file)
      if (text === undefined) {
        // Listed moments earlier, so an unreadable read is a race — and
        // skipping it silently could hide a config-class collision.
        throw new Error(`${relative(repo, file)} disappeared between listing and read`)
      }
      for (const match of text.matchAll(/\b(?:class|object)\s+(\w+Config)\b/g)) {
        const name = match[1]
        if (!name.includes('Verilator') && !name.includes('P2E')) continue
        const bucket = owners.get(name) ?? new Set<string>()
        bucket.add(sibling.name)
        owners.set(name, bucket)
      }
    }
  }
  for (const name of declaredHere) {
    const buckets = owners.get(name)
    if (buckets === undefined || buckets.size !== 1 || !buckets.has(chip)) {
      problems.push(`config class ${name} must resolve to exactly one chip; declared by [${[...(buckets ?? [])].join(', ') || 'nowhere'}]`)
    }
  }

  // Canonical naming (spec §4.5 item 5/6, exploration doc §10 f): a new chip
  // defines `Buckyball<Chip>VerilatorConfig` and `P2E<Chip>Config`; any of the
  // three real-world spellings counts. Reference chips with variant naming
  // (goban/multi-rocket) fail here by design.
  const cap = capitalizedName(chip)
  const canonical = [
    `Buckyball${cap}VerilatorConfig`,
    `P2E${cap}Config`,
    `Buckyball${cap}P2EConfig`,
  ]
  if (!canonical.some(name => declaredHere.includes(name))) {
    problems.push(`no canonical config class (expected one of ${canonical.join(' / ')})`)
  }
  if (problems.length > 0) {
    return { id: 'sim-target-configs', pass: false, detail: problems.join('; ') }
  }
  return {
    id: 'sim-target-configs',
    pass: true,
    detail: `verilator classes [${declaredHere.filter(name => name.includes('Verilator')).join(', ')}], `
      + `p2e classes [${declaredHere.filter(name => name.includes('P2E')).join(', ')}], all globally unique across examples/chips/*/arch`,
  }
}

/** Run all checks for one chip; missing pieces surface as failed checks, not throws. */
async function runAudit(repo: string, chip: string, strict: boolean): Promise<ChipAuditReport> {
  const chipDir = resolveWithin(repo, join('examples/chips', chip), 'chip')
  const checks: AuditCheck[] = []
  const report: ChipAuditReport = { chip, strict, result: 'REQUIRES FIX', checks }
  if (!(await isDirectory(chipDir))) {
    report.checks.push({
      id: 'chip-toml',
      pass: false,
      detail: `missing chip directory ${relative(repo, chipDir)}`,
    })
    return report
  }
  report.dir = relative(repo, chipDir)

  // (a) chip.toml exists and [chip] name == directory name (chip.py:33-34).
  const chipTomlPath = join(chipDir, 'chip.toml')
  const chipTomlText = await readTextFile(chipTomlPath)
  let chipTable: TomlTable = {}
  let runtime: TomlTable = {}
  let topologyDeclared: string | undefined
  if (chipTomlText === undefined) {
    checks.push({ id: 'chip-toml', pass: false, detail: `missing ${relative(repo, chipTomlPath)}` })
  } else {
    const parsed = tryParseToml(chipTomlText)
    if (parsed.error !== undefined || parsed.table === undefined) {
      checks.push({ id: 'chip-toml', pass: false, detail: `${relative(repo, chipTomlPath)} parse error: ${parsed.error ?? 'unknown'}` })
    } else {
      chipTable = tomlTable(parsed.table['chip']) ?? {}
      runtime = tomlTable(parsed.table['runtime']) ?? {}
      topologyDeclared = tomlString(chipTable['topology'])
      const name = tomlString(chipTable['name'])
      const pass = name === chip
      checks.push({
        id: 'chip-toml',
        pass,
        detail: pass
          ? `[chip] name = "${name}" matches the directory name`
          : `[chip] name = "${name ?? '<missing>'}" does not match the directory name "${chip}" (chip.py hard-checks equality)`,
      })
    }
  }

  // (b) compilerCore resolves to a core with a compiler package (chip.py
  // resolve_core(require_compiler=True): manifest [core].compiler key plus
  // <coreRoot>/<compiler>/CMakeLists.txt). strict=false downgrades exactly one
  // case to a non-blocking WARN (pass + level 'warn'): the core manifest
  // parses and names the core but has no [core] compiler key — rocket-kind
  // cores ship no compiler package. Every other problem fails in both modes.
  const compilerCore = tomlString(chipTable['compilerCore'])
  if (compilerCore === undefined) {
    checks.push({ id: 'compiler-core', pass: false, detail: 'chip.toml has no [chip] compilerCore key' })
  } else {
    const coreDir = join(repo, 'examples/cores', compilerCore)
    const problems: string[] = []
    const warnings: string[] = []
    if (!(await isDirectory(coreDir))) {
      problems.push(`core directory ${relative(repo, coreDir)} does not exist`)
    } else {
      const manifestText = await readTextFile(join(coreDir, 'manifest.toml'))
      const manifest = manifestText === undefined ? undefined : tryParseToml(manifestText)
      const coreTable = manifest?.table === undefined ? undefined : tomlTable(manifest.table['core'])
      if (coreTable === undefined) {
        problems.push(`${relative(repo, join(coreDir, 'manifest.toml'))} missing or unparseable${manifest?.error !== undefined ? ` (${manifest.error})` : ''}`)
      } else {
        if (tomlString(coreTable['name']) !== compilerCore) {
          problems.push(`core manifest [core] name = "${tomlString(coreTable['name']) ?? '<missing>'}" does not match "${compilerCore}"`)
        }
        const compilerKey = tomlString(coreTable['compiler'])
        if (compilerKey === undefined) {
          if (strict) {
            problems.push('core manifest has no [core] compiler key (bbdev compiler --build cannot target this core)')
          } else {
            warnings.push(
              'WARN (strict=false): core manifest has no [core] compiler key: the chip core cannot be targeted'
              + ' by bbdev compiler --build (no compiler package); expected for reference-only'
              + ' Rocket-family chips (e.g. multi-rocket)',
            )
          }
        } else {
          const compilerCmake = join(coreDir, compilerKey, 'CMakeLists.txt')
          if (!(await isFile(compilerCmake))) problems.push(`missing ${relative(repo, compilerCmake)}`)
        }
      }
    }
    checks.push({
      id: 'compiler-core',
      pass: problems.length === 0,
      ...(warnings.length > 0 ? { level: 'warn' as const } : {}),
      detail: problems.length === 0
        ? warnings.length === 0
          ? `compilerCore "${compilerCore}" -> ${relative(repo, coreDir)} with manifest compiler key and <compiler>/CMakeLists.txt (chip.py resolve_core contract)`
          : `compilerCore "${compilerCore}" -> ${relative(repo, coreDir)}; ${warnings.join('; ')}`
        : `compilerCore "${compilerCore}": ${problems.join('; ')}`,
    })
  }

  // (c) [runtime] bemu points at an existing Cargo.toml.
  const bemuDeclared = tomlString(runtime['bemu'])
  if (bemuDeclared === undefined) {
    checks.push({ id: 'bemu-manifest', pass: false, detail: 'chip.toml has no [runtime] bemu key' })
  } else {
    let bemuPath: string | undefined
    try {
      bemuPath = resolveInsideRepo(repo, chipDir, bemuDeclared, '[runtime] bemu')
    } catch (error) {
      checks.push({ id: 'bemu-manifest', pass: false, detail: `[runtime] bemu "${bemuDeclared}" escapes the repository: ${error instanceof Error ? error.message : String(error)}` })
    }
    if (bemuPath !== undefined) {
      const pass = await isFile(bemuPath)
      checks.push({
        id: 'bemu-manifest',
        pass,
        detail: pass
          ? `[runtime] bemu "${bemuDeclared}" -> ${relative(repo, bemuPath)} exists`
          : `[runtime] bemu "${bemuDeclared}" -> ${relative(repo, bemuPath)} is missing (bemu/verilator steps need this Cargo manifest)`,
      })
    }
  }

  // (d) topology TOML chain: nTiles == [[tiles]] count, includes resolve.
  if (topologyDeclared === undefined) {
    checks.push({ id: 'topology-configs', pass: false, detail: 'chip.toml has no [chip] topology key' })
  } else {
    const problems: string[] = []
    const tileNotes: string[] = []
    let topoTable: TomlTable | undefined
    try {
      const topoPath = resolveInsideRepo(repo, chipDir, topologyDeclared, '[chip] topology')
      const topoText = await readTextFile(topoPath)
      if (topoText === undefined) {
        problems.push(`topology TOML ${relative(repo, topoPath)} does not exist`)
      } else {
        const parsed = tryParseToml(topoText)
        if (parsed.error !== undefined || parsed.table === undefined) {
          problems.push(`topology TOML parse error: ${parsed.error ?? 'unknown'}`)
        } else {
          topoTable = parsed.table
        }
      }
    } catch (error) {
      problems.push(`[chip] topology "${topologyDeclared}" escapes the repository: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (topoTable !== undefined) {
      const nTiles = tomlNumber(tomlTable(topoTable['top'])?.['nTiles'])
      const topoDir = resolve(join(chipDir, topologyDeclared), '..')
      // Loader tile materialization (TomlConfigLoader.parseTiles): a
      // topology-level [tileTemplate] expands to `count` copies of one tile
      // and takes precedence over [[tiles]]; explicit [[tiles]] entries count
      // one each. nTiles must equal the EXPANDED count either way.
      const template = tomlTable(topoTable['tileTemplate'])
      type TileEntry = { label: string, include: string | undefined, instances: number }
      let tileEntries: TileEntry[] = []
      if (template !== undefined) {
        const include = tomlString(template['include'])
        if (include === undefined) {
          problems.push('[tileTemplate] has no include (inline tile content is outside the loader subset this check parses)')
        } else {
          let count = tomlNumber(template['count'])
          if (count === undefined) {
            // The loader reads count from the merged table (included file's
            // root table as base, local keys winning), so a template without
            // a local count falls back to the included file's top-level count.
            const includedText = await readTextFile(resolveInsideRepo(repo, topoDir, include, 'tileTemplate include'))
            if (includedText !== undefined) count = tomlNumber(tryParseToml(includedText).table?.['count'])
          }
          if (count === undefined) {
            problems.push('[tileTemplate] has no count (neither locally nor in the included file)')
          } else {
            tileEntries.push({ label: '[tileTemplate]', include, instances: count })
          }
        }
      } else {
        tileEntries = (tomlArray(topoTable['tiles']) ?? []).map((entry, index) => ({
          label: `[[tiles]][${index}]`,
          include: tomlString(tomlTable(entry)?.['include']),
          instances: 1,
        }))
      }
      let expandedTileCount = 0
      for (const entry of tileEntries) expandedTileCount += entry.instances
      if (nTiles === undefined) problems.push('topology has no [top] nTiles')
      else if (nTiles !== expandedTileCount) {
        problems.push(`[top] nTiles = ${nTiles} but the topology materializes ${expandedTileCount}`
          + ` tile(s) (TomlConfigLoader.scala hard-checks equality)`)
      }
      for (const entry of tileEntries) {
        const include = entry.include
        if (include === undefined) {
          problems.push(`${entry.label} has no include`)
          continue
        }
        try {
          const tilePath = resolveInsideRepo(repo, topoDir, include, 'tile include')
          const tileText = await readTextFile(tilePath)
          if (tileText === undefined) {
            problems.push(`tile file ${relative(repo, tilePath)} does not exist`)
            continue
          }
          const tileParsed = tryParseToml(tileText)
          if (tileParsed.error !== undefined || tileParsed.table === undefined) {
            problems.push(`tile file parse error: ${tileParsed.error ?? 'unknown'}`)
            continue
          }
          const tileTable = tileParsed.table
          const tileDir = resolve(tilePath, '..')
          const coreIncludes = (tomlArray(tileTable['cores']) ?? [])
            .map(row => tomlTable(row))
            .filter((row): row is TomlTable => row !== undefined)
            .map(row => tomlString(row['include']))
          const coreTemplate = tomlTable(tileTable['coreTemplate'])
          const templateInclude = coreTemplate === undefined ? undefined : tomlString(coreTemplate['include'])
          const templateCount = coreTemplate === undefined ? undefined : tomlNumber(coreTemplate['count'])
          for (const coreInclude of [...coreIncludes, ...(templateInclude === undefined ? [] : [templateInclude])]) {
            if (coreInclude === undefined) {
              problems.push(`${include}: [[cores]]/coreTemplate entry without include`)
              continue
            }
            try {
              const corePath = resolveInsideRepo(repo, tileDir, coreInclude, 'core include')
              if (!(await isFile(corePath))) problems.push(`${include}: core include ${relative(repo, corePath)} does not exist`)
            } catch (error) {
              problems.push(`${include}: core include "${coreInclude}" escapes the repository: ${error instanceof Error ? error.message : String(error)}`)
            }
          }
          tileNotes.push(`${include} ok (${coreIncludes.length} [[cores]]${templateInclude !== undefined ? ` + coreTemplate x${templateCount ?? '?'}` : ''})${entry.instances !== 1 ? ` x${entry.instances} tiles` : ''}`)
        } catch (error) {
          problems.push(`${entry.label} include "${include}" escapes the repository: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    checks.push({
      id: 'topology-configs',
      pass: problems.length === 0,
      detail: problems.length === 0
        ? `${topologyDeclared}: nTiles matches the materialized tile count ([[tiles]] entries or [tileTemplate] count); ${tileNotes.join('; ')}`
        : problems.join('; '),
    })
  }

  // (e) CustomConfigs.scala wires WithBuckyballTiles to the topology path.
  const customConfigsPath = join(chipDir, 'arch/src/main/scala/CustomConfigs.scala')
  const customConfigsText = await readTextFile(customConfigsPath)
  if (customConfigsText === undefined) {
    checks.push({ id: 'custom-configs-scala', pass: false, detail: `missing ${relative(repo, customConfigsPath)}` })
  } else {
    const problems: string[] = []
    if (!customConfigsText.includes('WithBuckyballTiles')) {
      problems.push('does not reference WithBuckyballTiles')
    }
    if (topologyDeclared !== undefined && !customConfigsText.includes(topologyDeclared)) {
      problems.push(`does not reference the declared topology path "${topologyDeclared}"`)
    }
    checks.push({
      id: 'custom-configs-scala',
      pass: problems.length === 0,
      detail: problems.length === 0
        ? `${relative(repo, customConfigsPath)} wires WithBuckyballTiles to "${topologyDeclared ?? '<no topology declared>'}"`
        : problems.join('; '),
    })
  }

  // (f) verilator/p2e target configs, globally unique class names.
  checks.push(await auditSimTargetConfigs(repo, chip, chipDir))

  // (g) workloads/CMakeLists.txt provides chip-workloads-build.
  checks.push(await auditWorkloadsCmake(repo, chip, chipDir))

  // (h) regression/batch suites — unconditional: a new chip ships the six
  //     canonical batch files (exploration doc §4.5 item 9).
  checks.push(await auditRegressionBatch(repo, chip, chipDir))

  // (i) bemuTile (multi-core) requires the chip-level emu crate.
  const bemuTileDeclared = tomlString(runtime['bemuTile'])
  if (bemuTileDeclared === undefined) {
    checks.push({ id: 'emu-multicore', pass: true, detail: 'not applicable: no [runtime] bemuTile declared (single-core chip, bemu runs from the core crate)' })
  } else {
    const missing: string[] = []
    for (const rel of ['emu/Cargo.toml', 'emu/src/main.rs']) {
      if (!(await isFile(join(chipDir, rel)))) missing.push(rel)
    }
    checks.push({
      id: 'emu-multicore',
      pass: missing.length === 0,
      detail: missing.length === 0
        ? `[runtime] bemuTile "${bemuTileDeclared}" declared; chip-level emu/Cargo.toml and emu/src/main.rs present`
        : `[runtime] bemuTile "${bemuTileDeclared}" declared but missing: ${missing.join(', ')}`,
    })
  }

  report.result = checks.every(check => check.pass) ? 'ACCEPT' : 'REQUIRES FIX'
  return report
}

/** Build the `buckyball_chip_audit` tool definition. */
export function defineChipAuditTool(config: ChipAuditConfig) {
  return defineTool({
    name: 'buckyball_chip_audit',
    description:
      '对一个 examples/chips/<chip>/ 做只读终检（静态验收）：chip.toml 名称一致、compilerCore 指向'
      + '带 compiler 包的 core、bemu Cargo 清单存在、拓扑 TOML 的 nTiles/include 链完整、'
      + 'CustomConfigs.scala 接线、verilator/p2e 配置类名全局唯一、workloads 的 '
      + 'chip-workloads-build target、regression/batch 回归清单、多核 emu 目录。逐项给出 '
      + 'pass/detail，全部通过才 ACCEPT。阶段 5 交付前的静态验收闸门（ACCEPT 才可 gh pr create）。'
      + 'strict 参数（默认 true）：唯一降级是 strict=false 时「core manifest 无 [core] compiler '
      + '键」改为 pass + level="warn"（rocket 类 core 没有 compiler 包，无法被 bbdev compiler '
      + '--build 构建；见探索文档 §13 裁决 1）。闸门面向新 chip：无回归树、变体命名的参照 '
      + 'chip（poly/goban/multi-rocket）在任一模式下都会如实 REQUIRES FIX。只读。',
    parameters: {
      chip: {
        type: 'string',
        required: true,
        description: 'examples/chips/ 下的 chip 目录名，例如 "toy"',
      },
      strict: {
        type: 'boolean',
        description: '严格模式，默认 true（新 chip 的默认闸门）。false 仅把「core manifest 无 compiler 键」'
          + '降级为 pass + level="warn"（rocket 类 core 本就没有 compiler 包）；其余检查项判定相同。',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // Sanitize first: reject path separators and traversal outright, then
      // confine the composed chip directory inside the repository root.
      if (!isSafeSegmentName(args.chip)) throw new Error(`invalid chip directory name: ${args.chip}`)
      // throw-don't-guess: `undefined` selects the default strict gate; anything
      // but an explicit boolean is a caller bug, not a coercion candidate.
      if (args.strict !== undefined && typeof args.strict !== 'boolean') {
        throw new Error(
          `buckyball_chip_audit: strict must be a boolean`
          + ` (default true = strict gate for new chips; false = lenient audit for reference-only chips),`
          + ` got: ${JSON.stringify(args.strict)}`,
        )
      }
      const repo = resolve(config.repoPath)
      const strict = args.strict ?? true
      const report = await runAudit(repo, args.chip, strict)
      exec.signal.throwIfAborted()
      return JSON.stringify(report, null, 2)
    },
  })
}
