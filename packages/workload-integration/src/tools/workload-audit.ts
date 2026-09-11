/**
 * Read-only completion checks for one generated ModelTest e2e workload at the
 * initial model-adaptation stage. Checks the artifact's own structure; the
 * repo's CMake registration shape and .gitignore conventions are live-tree
 * facts the caller checks from the tree (see workload-integration-guide).
 * @module dsh-workload-integration/tools/workload-audit
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolveRepoPath, type RepoPathConfig } from '../repo-path.ts'

function isWithin(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path !== '' && !path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path)
}

/**
 * Resolve `value` (absolute, or relative to `base`) and require it to stay
 * inside `boundary`. The message names the boundary so the caller learns where
 * the artifact was supposed to live.
 */
function resolveInside(base: string, boundary: string, value: string, label: string): string {
  const path = isAbsolute(value) ? resolve(value) : resolve(base, value)
  if (!isWithin(boundary, path)) throw new Error(`${label} must stay inside ${boundary}`)
  return path
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** Required HANDOFF.md section names, each matched as a markdown heading line. */
const HANDOFF_SECTIONS = ['Artifacts', 'Canonical Reference', 'Local Run', 'Build Binding', 'Known Limitation']

/** Files a complete model directory must carry. */
const REQUIRED_FILE_KINDS: { label: string; test: (name: string) => boolean }[] = [
  { label: 'importer *.py', test: name => name.endsWith('.py') },
  { label: 'driver *-main.cpp', test: name => name.endsWith('-main.cpp') },
  { label: 'CMakeLists.txt', test: name => name === 'CMakeLists.txt' },
  { label: '.gitignore', test: name => name === '.gitignore' },
]

/** Build the `buckyball_workload_audit` tool definition. */
export function defineWorkloadAuditTool(ctx: Context, config: RepoPathConfig) {
  return defineTool({
    name: 'buckyball_workload_audit',
    description:
      '对初始适配阶段的 ModelTest e2e workload 做只读终检：模型目录四类必备文件' +
      '（importer *.py / *-main.cpp driver / CMakeLists.txt / .gitignore）、期望值来源' +
      '落在该模型目录内、HANDOFF.md 含五个规定小节并记录了复现命令。' +
      '本地按期望值跑通对齐之后调用；交付要求 ACCEPT。',
    parameters: {
      model: {
        type: 'string',
        required: true,
        description: '新建的 models/models 目录名，例如 "MobileNetV2"',
      },
      expectedSource: {
        type: 'string',
        required: true,
        description:
          '期望值来源：模型目录内承载期望值的文件——driver 本身（硬编码离散期望值的' +
          '那个 *-main.cpp），或目录内跑原实现的参考脚本。绝对路径或相对模型目录皆可，' +
          '必须落在该模型目录内。',
      },
      reproduceCommand: {
        type: 'string',
        required: true,
        description: '复现期望值 / 执行比对的那条命令，必须原样出现在 HANDOFF.md 里。',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(args.model))
        throw new Error(`invalid model directory name: ${args.model}`)
      if (args.reproduceCommand.trim() === '') throw new Error('reproduceCommand must not be empty')

      const modelsRoot = join(resolveRepoPath(ctx, config), 'bb-tests/workloads/src/ModelTest/e2e/models/models')
      const modelDir = join(modelsRoot, args.model)
      const lines = [`# Buckyball workload audit: ${args.model}`]
      const failures: string[] = []

      let topFiles: string[] = []
      try {
        topFiles = (await readdir(modelDir, { withFileTypes: true }))
          .filter(entry => entry.isFile())
          .map(entry => entry.name)
          .sort()
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      if (topFiles.length === 0) {
        return `${lines.join('\n')}\n\nresult: REQUIRES FIX\n- missing workload directory: ${modelDir}`
      }

      lines.push('', '## Model directory')
      lines.push(`- ${modelDir}: ${topFiles.length} files`)
      for (const kind of REQUIRED_FILE_KINDS) {
        const found = topFiles.filter(kind.test)
        lines.push(`- ${kind.label}: ${found.length > 0 ? found.join(', ') : 'MISSING'}`)
        if (found.length === 0) failures.push(`model directory has no ${kind.label}: ${modelDir}`)
      }

      lines.push('', '## Expected-value source')
      // The expectation must live inside the model directory: one that lands
      // anywhere under bb-tests is not this workload's expectation.
      let expectedRel = ''
      try {
        const expectedPath = resolveInside(modelDir, modelDir, args.expectedSource, 'expectedSource')
        expectedRel = relative(modelDir, expectedPath).split(sep).join('/')
        let present = false
        try {
          await stat(expectedPath)
          present = true
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
        lines.push(`- ${args.model}/${expectedRel}: ${present ? 'present' : 'missing'}`)
        if (!present) failures.push(`expected-value source is missing: ${join(args.model, expectedRel)}`)
      } catch (error) {
        lines.push(`- rejected: ${(error as Error).message}`)
        failures.push((error as Error).message)
      }

      lines.push('', '## HANDOFF.md')
      const handoffPath = join(modelDir, 'HANDOFF.md')
      const handoff = await readText(handoffPath)
      if (handoff === undefined) {
        lines.push('- missing')
        failures.push(`HANDOFF.md is missing: ${handoffPath}`)
      } else {
        lines.push('- present')
        const missing = HANDOFF_SECTIONS.filter(section => !new RegExp(`^#+\\s*${section}`, 'im').test(handoff))
        if (missing.length > 0) {
          lines.push(`- missing sections: ${missing.join(', ')}`)
          failures.push(`HANDOFF.md is missing sections: ${missing.join(', ')}`)
        } else {
          lines.push('- all five sections present')
        }
        // Whitespace is flattened so a re-wrapped line still counts.
        const flattened = args.reproduceCommand.trim().replace(/\s+/g, ' ')
        const documented = handoff.replace(/\s+/g, ' ').includes(flattened)
        lines.push(`- reproduce command: ${documented ? 'recorded in HANDOFF.md' : 'NOT recorded in HANDOFF.md'}`)
        if (!documented) failures.push(`HANDOFF.md does not record the reproduce command: ${flattened}`)
      }

      exec.signal.throwIfAborted()
      if (failures.length === 0) return `${lines.join('\n')}\n\nresult: ACCEPT`
      return `${lines.join('\n')}\n\nresult: REQUIRES FIX\n${failures.map(item => `- ${item}`).join('\n')}`
    },
  })
}
