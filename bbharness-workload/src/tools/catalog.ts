/**
 * `buckyball_catalog` reports the repository facts needed by the initial
 * ModelTest e2e workload stage: existing workloads with stage-relevant
 * traits, the exact registration points a new workload must touch, and
 * later-stage chip/compiler facts (clearly labeled as such).
 * @module bb-buckyball-agent-plugin/tools/catalog
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Plugin config slice this tool needs. */
export interface CatalogConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

const MAX_OUTPUT_CHARS = 20000

async function subdirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function files(dir: string, extension?: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries
      .filter(entry => entry.isFile() && (extension === undefined || entry.name.endsWith(extension)))
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

function parseCoreCount(content: string): number | undefined {
  const template = /\[coreTemplate\][\s\S]*?\bcount\s*=\s*(\d+)/.exec(content)
  if (template) return Number(template[1])
  const explicit = [...content.matchAll(/^\s*\[\[cores\]\]/gm)].length
  return explicit > 0 ? explicit : undefined
}

function parseCompilerCore(content: string): string | undefined {
  return /^\s*compilerCore\s*=\s*"([^"]+)"/m.exec(content)?.[1]
}

function parseBuildCore(content: string): string | undefined {
  const path = /^BUDDY_EXTERNAL_DIALECTS_DIR:PATH=(.+)$/m.exec(content)?.[1]
  return path?.match(/[\\/]examples[\\/]cores[\\/]([^\\/]+)[\\/]compiler\s*$/)?.[1]
}

function lineNumber(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length
}

function functionExcerpt(content: string, offset: number): string | undefined {
  const opening = content.indexOf('{', offset)
  if (opening < 0) return undefined
  let depth = 0
  for (let index = opening; index < content.length; index += 1) {
    if (content[index] === '{') depth += 1
    if (content[index] === '}') {
      depth -= 1
      if (depth === 0) {
        const excerpt = content.slice(offset, index + 1)
          .replace(/\/\/.*$/gm, '')
          .replace(/\s+/g, ' ')
          .trim()
        return excerpt.length > 1000 ? `${excerpt.slice(0, 1000)} ...` : excerpt
      }
    }
  }
  return undefined
}

function eligibilityFacts(content: string): string[] {
  const facts: string[] = []
  for (const match of content.matchAll(/(?:static\s+)?bool\s+(supports\w+)\s*\(/g)) {
    const excerpt = functionExcerpt(content, match.index!)
    if (excerpt !== undefined) facts.push(`${match[1]} (line ${lineNumber(content, match.index!)}): ${excerpt}`)
  }
  const patterns = [...content.matchAll(/patterns\.add<(\w+)>/g)].map(match => match[1])
  if (patterns.length > 0) facts.push(`registered patterns: ${patterns.join(', ')}`)
  return facts
}

/** Build the `buckyball_catalog` tool definition. */
export function defineCatalogTool(config: CatalogConfig) {
  return defineTool({
    name: 'buckyball_catalog',
    description:
      'Survey the local repository for the initial ModelTest e2e workload stage: '
      + 'existing workloads with stage-relevant traits, the exact registration '
      + 'points a new workload must touch, and later-stage chip/compiler facts '
      + '(clearly labeled). Use it to pick the closest reference workload of '
      + 'the same model class and to register the new workload correctly.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      const root = config.repoPath
      const e2eModels = join(root, 'bb-tests/workloads/src/ModelTest/e2e/models')
      if (!await exists(join(root, 'examples')) || !await exists(e2eModels)) {
        throw new Error(`Buckyball checkout or ModelTest e2e tree not found under ${root}`)
      }

      const out: string[] = [`repo: ${root}`]

      out.push('', '## Existing ModelTest e2e workloads')
      for (const model of await subdirs(join(e2eModels, 'models'))) {
        const dir = join(e2eModels, 'models', model)
        const traits = [
          (await files(dir, '.py')).length > 0 ? 'python' : undefined,
          await exists(join(dir, 'images')) ? 'images' : undefined,
          (await files(dir, '.mlir')).length > 0 ? 'checked-in mlir' : undefined,
          await exists(join(dir, 'specs')) ? 'rax/spec workflow (not an arch template)' : undefined,
          (await files(join(dir, 'quant/modes'), '.toml')).length > 0 ? 'quant (later-stage)' : undefined,
          (await files(join(dir, 'trace'), '.toml')).length > 0 ? 'trace (later-stage)' : undefined,
        ].filter(Boolean)
        out.push(`- ${model}: ${traits.join(', ') || 'CMake/runtime assets'}`)
      }

      out.push('', '## Registration points for a new workload')
      out.push('- e2e/models/CMakeLists.txt: MODEL reset list (foreach(model_flag IN ITEMS ...))')
      out.push('- e2e/models/models/CMakeLists.txt: MODEL_<X>_DIR set + if(MODEL_<X>) add_subdirectory(<X>) branch')
      out.push('- bbdev/api/steps/workload/01_build_event.step.py: MODEL_CMAKE dict (CLI alias -> -DMODEL value)')
      out.push('archs/buckyball/<chip>/<X> layout registration is a later stage; do not add it now.')

      out.push('', '## Existing Buckyball arch layouts (later stage: chip binding)')
      for (const chip of await subdirs(join(e2eModels, 'archs/buckyball'))) {
        const layouts = await subdirs(join(e2eModels, 'archs/buckyball', chip))
        out.push(`- ${chip}: ${layouts.join(', ') || 'none'}`)
      }

      out.push('', '## Other arch layouts (reference only)')
      for (const arch of ['gemmini', 'nv']) {
        const layouts = await subdirs(join(e2eModels, 'archs', arch))
        out.push(`- ${arch}: ${layouts.join(', ') || 'none'}`)
      }

      out.push('', '## Core compiler lowering (later stage: chip binding)')
      const cores = await subdirs(join(root, 'examples/cores'))
      const ownLowering = new Map<string, string>()
      for (const core of cores) {
        const loweringDir = join(
          root,
          'examples/cores',
          core,
          'compiler/src/Conversion/LowerTileToBuckyball',
        )
        const lowerings: string[] = []
        for (const file of await files(loweringDir, '.cpp')) {
          const content = await readText(join(loweringDir, file))
          if (content === undefined) continue
          for (const match of content.matchAll(/class (Tile\w+Lowering)/g)) {
            const body = content
              .slice(match.index! + match[0].length, match.index! + 13000)
              .split('\nclass ')[0]
            const emitted = [...body.matchAll(/create<([\w:]+Op)>/g)]
              .map(item => item[1])
              .filter(op => !op.startsWith('arith::') && !op.startsWith('memref::')
                && !op.startsWith('scf::') && op !== 'linalg::FillOp')
            lowerings.push(
              emitted.length > 0
                ? `${match[1]} -> ${emitted.join(', ')}`
                : `${match[1]} -> CPU lowering`,
            )
          }
        }
        ownLowering.set(core, lowerings.join('; '))
      }
      for (const core of cores) {
        const own = ownLowering.get(core) ?? ''
        if (own !== '') {
          out.push(`- ${core}: ${own}`)
          continue
        }
        // Cores such as prefill/decode alias another core's compiler sources
        // via add_subdirectory(../../<alias>/compiler/src) instead of keeping
        // their own lowering tree.
        const alias = /add_subdirectory\([^)]*\.\.[\\/]\.\.[\\/]([\w-]+)[\\/]compiler[\\/]src/.exec(
          (await readText(join(root, 'examples/cores', core, 'compiler/CMakeLists.txt'))) ?? '',
        )?.[1]
        if (alias !== undefined) {
          const inherited = ownLowering.get(alias)
          out.push(`- ${core}: reuses ${alias} compiler lowering${inherited ? ` (${inherited})` : ''}`)
        } else {
          out.push(`- ${core}: no compiler lowering tree`)
        }
      }

      out.push('', '## Tile-lowering eligibility source (later stage)')
      const eligibilityPath = join(
        root,
        'compiler/thirdparty/buddy-mlir/midend/lib/Conversion/LowerLinalgToTile/LowerLinalgToTile.cpp',
      )
      const eligibility = await readText(eligibilityPath)
      if (eligibility === undefined) {
        out.push(`- unavailable: ${eligibilityPath}`)
      } else {
        for (const fact of eligibilityFacts(eligibility)) out.push(`- ${fact}`)
        out.push(`source: ${eligibilityPath}`)
      }

      out.push('', '## Chips and compiler cores (later stage: chip binding)')
      for (const chip of await subdirs(join(root, 'examples/chips'))) {
        const dir = join(root, 'examples/chips', chip)
        const manifest = await readText(join(dir, 'chip.toml'))
        if (manifest === undefined) continue
        const compilerCore = parseCompilerCore(manifest) ?? 'unspecified'
        const variants = await files(join(dir, 'configs'), '.toml')
        out.push(`- ${chip}: compiler core=${compilerCore}; topologies=${variants.join(', ') || 'none'}`)
        for (const tile of await files(join(dir, 'configs/tiles'), '.toml')) {
          const content = await readText(join(dir, 'configs/tiles', tile))
          const count = content === undefined ? undefined : parseCoreCount(content)
          out.push(`    tile ${tile}: ${count ?? '?'} cores`)
        }
      }

      out.push('', '## Buddy compiler builds')
      const buddyDir = join(root, 'compiler/thirdparty/buddy-mlir')
      const buildDirs = (await subdirs(buddyDir))
        .filter(name => name === 'build' || name.startsWith('build-'))
      if (buildDirs.length === 0) out.push('- none')
      for (const name of buildDirs) {
        const dir = join(buddyDir, name)
        const cache = await readText(join(dir, 'CMakeCache.txt'))
        const core = cache === undefined ? undefined : parseBuildCore(cache)
        const toolsReady = await exists(join(dir, 'bin/buddy-opt'))
          && await exists(join(dir, 'bin/buddy-translate'))
          && await exists(join(dir, 'bin/buddy-llc'))
        const pythonReady = await exists(join(dir, 'python_packages/buddy'))
        out.push(`- ${name}: core=${core ?? 'unknown'}; tools=${toolsReady ? 'ready' : 'missing'}; python=${pythonReady ? 'ready' : 'missing'}`)
      }
      out.push(`generic build exported by sourceme.sh (this stage's default): ${join(buddyDir, 'build')}`)
      out.push(`per-core isolated build convention (later stage): ${join(buddyDir, 'build-<core>')}`)

      exec.signal.throwIfAborted()
      const report = out.join('\n')
      return report.length > MAX_OUTPUT_CHARS
        ? `${report.slice(0, MAX_OUTPUT_CHARS)}\n...(truncated)`
        : report
    },
  })
}
