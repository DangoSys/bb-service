/**
 * `buckyball_bbdev_junit_read` — read-only parser for the bebop nextest
 * JUnit artifacts of one chip. All three artifact loci seen in practice are
 * probed on every call, and each returned file carries its mtime so the
 * verifier can time-correlate it with the current round:
 *   - `examples/chips/<chip>/configs/generated/bemu/target/nextest/**` (bemu lane;
 *     nextest.toml's junit path is relative to each lane's generated project dir),
 *   - `bebop/target/nextest/**` (verilator lane, no chip segment),
 *   - `bebop/target/<chip>/nextest/**` (the chip-scoped cargo root).
 * The third root is what upstream's own glob assumes — check.yaml's
 * "Detect bebop JUnit files" step collects
 * `bebop/target/<chip>/nextest/junit-bbdev-*.xml`, which does not match where
 * the files actually land (upstream's junit publish/upload therefore report
 * `found=false` in practice); probing it costs nothing and keeps the tool
 * correct if the lanes ever move onto that layout. Returns the failed-test
 * list and suite tallies as facts; when no artifact exists it says so — the
 * verifier reports exactly what this tool returns and never writes a case
 * count from memory.
 * @module dsh-verify-runner/tools/bbdev-junit-read
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { BbdevToolConfig } from './bbdev-common.ts'
interface JunitSuite {
  name: string
  tests: number
  failures: number
  errors: number
}

/** Parse one JUnit document: suite tallies plus the failed testcase names. */
function parseJunit(xml: string): { suites: JunitSuite[]; failedTests: string[] } {
  const suites: JunitSuite[] = []
  for (const match of xml.matchAll(/<testsuite\s[^>]*>/g)) {
    const tag = match[0]
    const attr = (name: string) => tag.match(new RegExp(`(?<![\\w-])${name}="([^"]*)"`))?.[1]
    suites.push({
      name: attr('name') ?? '',
      tests: Number(attr('tests') ?? 0),
      failures: Number(attr('failures') ?? 0),
      errors: Number(attr('errors') ?? 0),
    })
  }
  const failedTests: string[] = []
  for (const match of xml.matchAll(/<testcase\s[^>]*?(?<!\/)>([\s\S]*?)<\/testcase>/g)) {
    if (!/<(failure|error)[\s>]/.test(match[1])) continue
    const tag = match[0].slice(0, match[0].indexOf('>'))
    const attr = (name: string) => tag.match(new RegExp(`(?<![\\w-])${name}="([^"]*)"`))?.[1] ?? ''
    failedTests.push(attr('classname') === '' ? attr('name') : `${attr('classname')}::${attr('name')}`)
  }
  return { suites, failedTests }
}

/** junit-bbdev-*.xml under `dir`, walking at most 6 levels deep. */
function collectJunitFiles(dir: string, depth = 0): string[] {
  if (depth > 6) return []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const found: string[] = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isFile() && /^junit-bbdev-.*\.xml$/.test(entry.name)) found.push(path)
    else if (entry.isDirectory()) found.push(...collectJunitFiles(path, depth + 1))
  }
  return found.sort()
}

/** Build the `buckyball_bbdev_junit_read` tool definition. */
export function defineBbdevJunitReadTool(config: BbdevToolConfig) {
  return defineTool({
    name: 'buckyball_bbdev_junit_read',
    description:
      '读取某 chip 的 bebop nextest JUnit 产物——实测三形态都探（bemu lane：examples/chips/<chip>/' +
      'configs/generated/bemu/target/nextest/**；verilator lane：bebop/target/nextest/**，不含 chip 段；' +
      'cargo chip-scoped 根：bebop/target/<chip>/nextest/**，即上游 check.yaml 的 Detect bebop JUnit files 步骤的 glob 位置），' +
      '返回每个产物文件（带 mtime，供与本轮次对时）、suite 统计与失败测试名清单。无产物时如实返回 files: [] —— ' +
      '只有 batch 轮才有 JUnit 产物，sim/probe 轮无产物是事实而非异常；报告里的用例数只能来自本工具的输出。',
    parameters: {
      chip: { type: 'string', required: true, description: 'chip 名（bemu lane 的产物目录按它定位）' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted()
      const roots = [
        join(config.repoPath, 'examples/chips', args.chip, 'configs/generated/bemu/target/nextest'),
        join(config.repoPath, 'bebop/target/nextest'),
        join(config.repoPath, 'bebop/target', args.chip, 'nextest'),
      ]
      const files = roots.flatMap(rootDir => collectJunitFiles(rootDir))
      const suites: JunitSuite[] = []
      const failedTests: string[] = []
      const artifacts = files.map(file => {
        const parsed = parseJunit(readFileSync(file, 'utf8'))
        suites.push(...parsed.suites)
        failedTests.push(...parsed.failedTests)
        return { path: file, mtime: statSync(file).mtime.toISOString() }
      })
      return JSON.stringify(
        {
          chip: args.chip,
          files: artifacts,
          suites,
          failedTests,
          note: files.length === 0 ? '无 JUnit 产物（sim/probe 轮本就不产出）' : undefined,
        },
        null,
        2,
      )
    },
  })
}
