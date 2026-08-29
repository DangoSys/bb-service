#!/usr/bin/env node
/**
 * Read-only self-test for the chip-designer grounding/audit tools (slim
 * variant: this plugin has no execution tools, so there is nothing here that
 * can write — this script only reads from the Buckyball checkout).
 *
 * Drives the three tool factories from `src/tools/` directly (Node 24+
 * type-strips the TS sources, so the self-test needs no build step) against a
 * live buckyball checkout (default $BB, overridable via the `BB`
 * environment variable). Strictly read-only: no build/clean commands, no
 * writes anywhere. Exits 0 when every assertion holds, 1 otherwise.
 *
 * Usage: node scripts/selftest-readonly.mjs   (`pnpm build` only builds the package itself)
 */
import { defineChipAuditTool } from '../src/tools/chip-audit.ts'
import { defineChipIndexTool } from '../src/tools/chip-index.ts'
import { defineCoreBallIndexTool } from '../src/tools/core-ball-index.ts'
import { parseToml } from '../src/tools/toml-mini.ts'

const repo = process.env.BB ?? '/home/ROXY/code/bb_work/buckyball'
const exec = { signal: new AbortController().signal }
let failed = 0

function check(label, ok, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ` — ${extra}` : ''}`)
  if (!ok) failed++
}

async function runTool(factory, args) {
  const tool = factory({ repoPath: repo })
  const value = await tool.execute(args, exec)
  return JSON.parse(value)
}

function printAudit(report) {
  for (const item of report.checks) {
    console.log(`  ${item.pass ? (item.level === 'warn' ? 'WARN' : 'PASS') : 'FAIL'}  ${item.id}: ${item.detail}`)
  }
  console.log(`  -> ${report.result} (strict=${report.strict})`)
}

// 1. toml-mini parses the corpus subset; unsupported syntax throws loudly.
{
  const doc = parseToml(`
# comment
[top]
nTiles = 1
[[tiles]]
include = "tiles/default.toml"
[chip]
name = "toy"          # trailing comment
compilerCore = "toy"
`)
  check('toml-mini: tables/AOT/dotted scalars/comments/inline tables',
    doc.top.nTiles === 1 && doc.tiles[0].include === 'tiles/default.toml'
    && parseToml('rows = [{ id = 1, name = "x" }]').rows[0].id === 1)
  for (const [label, text] of [
    ['multi-line string', 'a = """x"""'],
    ['hex scalar', 'a = 0xff'],
    ['datetime', 'a = 2026-08-29'],
  ]) {
    try {
      parseToml(text)
      check(`toml-mini throws on ${label}`, false, 'no error thrown')
    } catch (error) {
      check(`toml-mini throws on ${label}`, error instanceof Error && /line 1/.test(error.message),
        error instanceof Error ? error.message : String(error))
    }
  }
}

// 2. buckyball_chip_index: the five reference chips must all be listed.
const index = await runTool(defineChipIndexTool, {})
const names = index.chips.map(chip => chip.name)
const expectedChips = ['toy', 'pebble', 'poly', 'goban', 'multi-rocket']
console.log(`\n== buckyball_chip_index (repo: ${repo})`)
console.log(`chips (${index.chipCount}): ${names.join(', ')}`)
check('expected chips present', expectedChips.every(name => names.includes(name)),
  expectedChips.filter(name => !names.includes(name)).join(', ') || 'all found')
for (const chip of index.chips) {
  const tileNote = chip.topology.tiles.map(tile => `${tile.path}:${tile.coreCount}c`).join(', ')
  console.log(`  - ${chip.name}: compilerCore=${chip.compilerCore?.core ?? '?'}`
    + ` bemu=${chip.bemu?.exists === true ? 'ok' : 'MISSING'}`
    + ` nTiles=${chip.topology.nTiles ?? '?'} tiles[${tileNote}]`)
}

// 3. buckyball_chip_audit: the gate is spec-literal (§10 checks a-i, no
//    not-applicable bypass). The two skeleton reference chips (toy/pebble,
//    §4.5) must ACCEPT; everything else reports honestly.
for (const chip of ['toy', 'pebble']) {
  const report = await runTool(defineChipAuditTool, { chip })
  console.log(`\n== buckyball_chip_audit(chip: "${chip}")`)
  printAudit(report)
  check(`${chip} audit verdict`, report.result === 'ACCEPT', report.result)
  check(`${chip} audit ran strict`, report.strict === true)
  check(`${chip} audit has zero warn-level checks`, report.checks.every(item => item.level === undefined),
    `${report.checks.filter(item => item.level === 'warn').length} warn-level check(s)`)
}

const missingAudit = await runTool(defineChipAuditTool, { chip: 'does-not-exist' })
console.log('\n== buckyball_chip_audit(chip: "does-not-exist")')
printAudit(missingAudit)
check('unknown chip verdict', missingAudit.result === 'REQUIRES FIX', missingAudit.result)
check('unknown chip fails chip-toml', missingAudit.checks.some(item => item.id === 'chip-toml' && !item.pass))

// 4. The one sanctioned downgrade (§13 ruling 1): strict=false turns
//    multi-rocket's missing [core] compiler key into a WARN — nothing else.
//    Its regression tree and variant config naming still fail in both modes,
//    so the verdict stays REQUIRES FIX: the gate is for new chips.
const multiRocketStrict = await runTool(defineChipAuditTool, { chip: 'multi-rocket' })
const multiRocketLenient = await runTool(defineChipAuditTool, { chip: 'multi-rocket', strict: false })
console.log('\n== buckyball_chip_audit(chip: "multi-rocket") [default strict]')
printAudit(multiRocketStrict)
console.log('\n== buckyball_chip_audit(chip: "multi-rocket", strict: false)')
printAudit(multiRocketLenient)
const strictCompiler = multiRocketStrict.checks.find(item => item.id === 'compiler-core')
check('strict compiler-core FAILs on the missing compiler key',
  strictCompiler !== undefined && strictCompiler.pass === false && strictCompiler.level === undefined,
  strictCompiler?.detail)
const lenientCompiler = multiRocketLenient.checks.find(item => item.id === 'compiler-core')
check('strict=false: compiler-core passes with level "warn"',
  lenientCompiler !== undefined && lenientCompiler.pass === true && lenientCompiler.level === 'warn',
  lenientCompiler?.detail)
check('strict=false: exactly one warn-level check and it is compiler-core',
  multiRocketLenient.checks.filter(item => item.level === 'warn').length === 1,
  multiRocketLenient.checks.filter(item => item.level === 'warn').map(item => item.id).join(', ') || 'none')
check('multi-rocket verdict is REQUIRES FIX in both modes (no regression tree, variant naming)',
  multiRocketStrict.result === 'REQUIRES FIX' && multiRocketLenient.result === 'REQUIRES FIX',
  `strict=${multiRocketStrict.result}, lenient=${multiRocketLenient.result}`)

// strict validation is throw-don't-guess: non-boolean values are caller bugs.
// The parameters schema (dsh-tools validateArgs) rejects them before execute;
// the execute body keeps its own guard as defense in depth.
try {
  await runTool(defineChipAuditTool, { chip: 'toy', strict: 'yes' })
  check('non-boolean strict throws', false, 'no error thrown')
} catch (error) {
  check('non-boolean strict throws', error instanceof Error && /must be a boolean/.test(error.message),
    error instanceof Error ? error.message : String(error))
}

// 5. buckyball_core_ball_index: cores referenced by toy/pebble/poly present,
//    plus per-balldomain ball counts and funct7 duplicate scan.
const coreIndex = await runTool(defineCoreBallIndexTool, {})
console.log('\n== buckyball_core_ball_index')
const coreNames = coreIndex.cores.map(core => core.core)
console.log(`cores (${coreIndex.coreCount}): ${coreNames.join(', ')}`)
// Cores referenced by toy (toy), pebble (pebble), poly (prefill + decode).
const requiredCores = ['toy', 'pebble', 'prefill', 'decode']
check('poly/toy/pebble cores indexed', requiredCores.every(name => coreNames.includes(name)),
  requiredCores.filter(name => !coreNames.includes(name)).join(', ') || 'all found')
const totalBalls = coreIndex.cores
  .flatMap(core => core.variants.map(variant => ({ core: core.core, variant })))
for (const { core, variant } of totalBalls) {
  console.log(`  - ${core}/${variant.file.split('/').pop()}: ${variant.ballCount} balls`
    + ` (ballNum=${variant.ballNum ?? '?'})`
    + `${variant.funct7Duplicates.length > 0 ? ` FUNCT7 DUPLICATES: ${variant.funct7Duplicates.map(dup => dup.funct7).join(',')}` : ''}`)
}
const duplicateCount = totalBalls.reduce((sum, item) => sum + item.variant.funct7Duplicates.length, 0)
check('no funct7 duplicates within any balldomain', duplicateCount === 0, `${duplicateCount} duplicate(s)`)
console.log(`cross-balldomain funct7 reuse entries: ${coreIndex.crossBalldomainFunct7Reuse.length}`)

console.log(`\n${failed === 0 ? 'SELFTEST OK' : `SELFTEST FAILED (${failed} assertion(s))`}`)
process.exit(failed === 0 ? 0 : 1)
