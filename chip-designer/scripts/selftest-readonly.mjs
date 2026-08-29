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
    console.log(`  ${item.pass ? (item.warn ? 'WARN' : 'PASS') : 'FAIL'}  ${item.id}: ${item.detail}`)
  }
  console.log(`  -> ${report.result} (strict=${report.strict})`)
}

// 1. buckyball_chip_index: the five reference chips must all be listed.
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

// 2. buckyball_chip_audit({ chip: 'toy' }): expect ACCEPT (strict default).
const toyAudit = await runTool(defineChipAuditTool, { chip: 'toy' })
console.log('\n== buckyball_chip_audit(chip: "toy")')
printAudit(toyAudit)
check('toy audit verdict', toyAudit.result === 'ACCEPT', toyAudit.result)
check('toy audit ran strict', toyAudit.strict === true)

// 3. buckyball_chip_audit({ chip: 'does-not-exist' }): expect REQUIRES FIX.
const missingAudit = await runTool(defineChipAuditTool, { chip: 'does-not-exist' })
console.log('\n== buckyball_chip_audit(chip: "does-not-exist")')
printAudit(missingAudit)
check('unknown chip verdict', missingAudit.result === 'REQUIRES FIX', missingAudit.result)
check('unknown chip fails chip-toml', missingAudit.checks.some(item => item.id === 'chip-toml' && !item.pass))

// 4. strict=false downgrades a missing core compiler key to a non-blocking
//    WARN. multi-rocket selects the rocket core (no compiler package), so its
//    compiler-core check must be a passing WARN here. Informational only: the
//    spec-literal regression-batch check fails for reference chips that ship
//    no regression/batch tree, which is expected for multi-rocket.
const multiRocketLenient = await runTool(defineChipAuditTool, { chip: 'multi-rocket', strict: false })
console.log('\n== buckyball_chip_audit(chip: "multi-rocket", strict: false) [informational]')
printAudit(multiRocketLenient)
const compilerCheck = multiRocketLenient.checks.find(item => item.id === 'compiler-core')
check('strict=false downgrades missing compiler key to WARN',
  compilerCheck !== undefined && compilerCheck.pass === true && compilerCheck.warn === true,
  compilerCheck?.detail)
const strictAgain = await runTool(defineChipAuditTool, { chip: 'multi-rocket', strict: true })
const strictCompilerCheck = strictAgain.checks.find(item => item.id === 'compiler-core')
check('strict=true still fails missing compiler key',
  strictCompilerCheck !== undefined && strictCompilerCheck.pass === false,
  strictCompilerCheck?.detail)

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
