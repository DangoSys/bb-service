#!/usr/bin/env node
/**
 * slices-verify.mjs — slices-round PASS evidence lookup for integrate rounds.
 *
 * Searches the PR's comments ∪ reviews (both faces — a PASS report may land
 * as a review, invisible to `--comments`) for a report whose first line is
 * `VERDICT: PASS`, which DECLARES the slices phase on a line of its own (the
 * manifest's DECOR line-start discipline: `phase: slices` at the line start,
 * slices as the value — a retrospective or mid-sentence mention is not a
 * declaration), and whose recorded head sha matches the current PR head (a stale
 * PASS must not count). Only meaningful when the manifest declares
 * `phase: integrate`; any other phase prints n/a.
 * The "自带补跑" decision on `found: false` stays with the verifier prompt.
 *
 * Usage: node slices-verify.mjs --context pr-context.json
 */
import { isMain, loadPrContext, parseManifest, requireArgs, DECOR } from './manifest.mjs'

export function slicesVerify(context) {
  const phase = parseManifest(context.body).phase
  if (phase !== 'integrate') {
    return { applicable: false, found: false, note: `phase=${phase ?? '无'}，非 integrate 轮，不查` }
  }
  const headSha = context.headRefOid
  if (headSha === undefined) {
    return { applicable: true, found: false, note: 'pr-context 缺 headRefOid，无法核对 head sha，按未命中处理' }
  }
  const bodies = [
    ...(context.comments ?? []).map(c => c.body),
    ...(context.reviews ?? []).map(r => r.body),
  ]
  // `phase: slices` must be a DECLARATION of that report's own phase, in the same
  // 口径 manifest.mjs anchors its field lines with: DECOR at the line start, the
  // separator right behind the name, and `slices` as the VALUE. The old unanchored
  // /phase\s*[:=：][^\n]*\bslices\b/ lit up on any line carrying both tokens, so an
  // integrate/bind report that merely looked back (「上一轮 phase=slices 已过」) — or
  // prose that just mentioned the word slices after some phase value — counted as
  // slices evidence and this round skipped the 自带补跑 it owed.
  const phaseRe = new RegExp(`${DECOR}phase\\s*[:=：]\\s*\`?slices(?![\\w-])`, 'm')
  const matches = bodies.filter(body =>
    /^VERDICT:\s*PASS/.test(body) && phaseRe.test(body) && body.includes(headSha))
  return {
    applicable: true,
    found: matches.length > 0,
    note: `comments∪reviews 共 ${bodies.length} 条，自带 \`phase: slices\` 声明行且 head sha 相符的 VERDICT: PASS ${matches.length} 条`,
  }
}

function main() {
  const { context: contextPath } = requireArgs(
    'usage: slices-verify.mjs --context <pr-context.json>', '--context')
  const result = slicesVerify(loadPrContext(contextPath))
  console.log('[slices-gate]')
  console.log(`  applicable: ${result.applicable}`)
  console.log(`  found: ${result.found}`)
  console.log(`  note: ${result.note}`)
}

if (isMain(import.meta.url)) {
  main()
}
