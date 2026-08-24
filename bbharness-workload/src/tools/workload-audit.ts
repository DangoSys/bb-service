/**
 * Read-only completion checks for one generated ModelTest e2e workload at the
 * initial model-adaptation stage.
 * @module bb-buckyball-agent-plugin/tools/workload-audit
 */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

export interface WorkloadAuditConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

function isSafeModelName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
}

function isWithin(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path !== '' && !path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path)
}

function resolveWithin(parent: string, value: string, label: string): string {
  const path = resolve(parent, value)
  if (!isWithin(parent, path)) throw new Error(`${label} must be inside ${parent}`)
  return path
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

async function names(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter(entry => entry.isFile())
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function walk(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    const nested = await Promise.all(entries.map(async entry => {
      const path = join(dir, entry.name)
      return entry.isDirectory() ? walk(path) : [path]
    }))
    return nested.flat()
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

async function sha256(path: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('error', reject)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', () => resolveHash(hash.digest('hex')))
  })
}

/** Case- and punctuation-insensitive model key: "MiniMaxH3FL2VA" → "minimaxh3fl2va". */
function normalizeModelKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Items of the `foreach(model_flag IN ITEMS ...)` reset list. */
function modelResetListItems(content: string): string[] {
  const block = /foreach\(model_flag IN ITEMS([\s\S]*?)\)/.exec(content)?.[1]
  return block === undefined ? [] : block.split(/\s+/).filter(Boolean)
}

/** Quoted strings inside the bbdev `MODEL_CMAKE = { ... }` dict. */
function modelCmakeEntries(content: string): string[] {
  const block = /MODEL_CMAKE\s*=\s*\{([\s\S]*?)\}/.exec(content)?.[1]
  if (block === undefined) return []
  return [...block.matchAll(/"([^"]+)"/g)].map(match => match[1])
}

const HANDOFF_SECTIONS = [
  'Artifacts',
  'Canonical Reference',
  'Host Comparison',
  'Build Binding',
  'Known Limitation',
]

/** Build the `buckyball_workload_audit` tool definition. */
export function defineWorkloadAuditTool(config: WorkloadAuditConfig) {
  return defineTool({
    name: 'buckyball_workload_audit',
    description:
      'Read-only final checks for one ModelTest e2e workload at the initial '
      + 'adaptation stage. Verifies generated artifact identity between final '
      + 'and host artifacts, the canonical reference output artifact, the three '
      + 'registration entries, and HANDOFF.md sections. When buildDir is '
      + 'supplied it also reports lowering-op evidence, which is informational '
      + 'only and never gates the result. '
      + 'Call after the <x>-model-build build and the host comparison pass; '
      + 'delivery requires an ACCEPT result.',
    parameters: {
      model: {
        type: 'string',
        required: true,
        description: 'New models/models directory name, for example "MobileNetV2"',
      },
      artifactDir: {
        type: 'string',
        required: true,
        description: 'Final forward*.mlir/subgraph*.mlir/arg*.data directory, absolute or bb-tests-relative',
      },
      hostArtifactDir: {
        type: 'string',
        required: true,
        description: 'Host comparison copy of the final generated artifacts, absolute or bb-tests-relative',
      },
      referenceArtifact: {
        type: 'string',
        required: true,
        description: 'Full canonical output artifact for the fixed case, absolute or bb-tests-relative',
      },
      buildDir: {
        type: 'string',
        description: 'Optional fresh e2e build directory; when given, lowering-op evidence is reported (informational)',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      if (!isSafeModelName(args.model)) throw new Error(`invalid model directory name: ${args.model}`)

      const bbTests = resolve(config.repoPath, 'bb-tests')
      const artifactDir = resolveWithin(bbTests, args.artifactDir, 'artifactDir')
      const hostDir = resolveWithin(bbTests, args.hostArtifactDir, 'hostArtifactDir')
      const referenceArtifact = resolveWithin(bbTests, args.referenceArtifact, 'referenceArtifact')
      const buildDir = args.buildDir === undefined
        ? undefined
        : resolveWithin(bbTests, args.buildDir, 'buildDir')

      const modelDir = join(
        config.repoPath,
        'bb-tests/workloads/src/ModelTest/e2e/models/models',
        args.model,
      )
      const lines = [`# Buckyball workload audit: ${args.model}`]
      const failures: string[] = []
      const sourceNames = await names(modelDir)
      if (sourceNames.length === 0) {
        return `${lines.join('\n')}\n\nresult: REQUIRES FIX\n- missing workload directory: ${modelDir}`
      }

      const artifactNames = await names(artifactDir)
      const artifacts = artifactNames.filter(name => /^forward[\w.-]*\.mlir$/.test(name)
        || /^subgraph[\w.-]*\.mlir$/.test(name) || /^arg\d+[\w.-]*\.data$/.test(name))
      lines.push('', '## Artifact identity')
      if (artifacts.length === 0) {
        failures.push(`no generated graph or parameter artifacts in ${artifactDir}`)
      }
      for (const artifact of artifacts) {
        const source = join(artifactDir, artifact)
        const host = join(hostDir, artifact)
        if (!await exists(host)) {
          failures.push(`host comparison is missing ${artifact}`)
          continue
        }
        const [sourceHash, hostHash] = await Promise.all([sha256(source), sha256(host)])
        lines.push(`- ${artifact}: final=${sourceHash}; host=${hostHash}`)
        if (sourceHash !== hostHash) failures.push(`host comparison differs from final artifact: ${artifact}`)
      }

      lines.push('', '## Canonical reference')
      const referenceName = relative(bbTests, referenceArtifact)
      lines.push(`- ${referenceName}: ${await exists(referenceArtifact) ? 'present' : 'missing'}`)
      if (!await exists(referenceArtifact)) failures.push(`canonical full-output artifact is missing: ${referenceName}`)

      lines.push('', '## Registration')
      const modelKey = normalizeModelKey(args.model)
      const e2eModels = join(config.repoPath, 'bb-tests/workloads/src/ModelTest/e2e/models')
      const registrations: { label: string, path: string, ok: boolean }[] = []

      const modelsSub = await readText(join(e2eModels, 'models/CMakeLists.txt'))
      registrations.push({
        label: `models/models/CMakeLists.txt add_subdirectory(${args.model})`,
        path: join(e2eModels, 'models/CMakeLists.txt'),
        ok: modelsSub?.includes(`add_subdirectory(${args.model})`) ?? false,
      })

      const modelsGate = await readText(join(e2eModels, 'CMakeLists.txt'))
      const resetItems = modelsGate === undefined ? [] : modelResetListItems(modelsGate)
      registrations.push({
        label: 'e2e/models/CMakeLists.txt MODEL reset list',
        path: join(e2eModels, 'CMakeLists.txt'),
        ok: resetItems.some(item => normalizeModelKey(item) === modelKey),
      })

      const bbdevStep = join(
        config.repoPath,
        'bbdev/api/steps/workload/01_build_event.step.py',
      )
      const bbdevContent = await readText(bbdevStep)
      const cmakeEntries = bbdevContent === undefined ? [] : modelCmakeEntries(bbdevContent)
      registrations.push({
        label: 'bbdev MODEL_CMAKE dict',
        path: bbdevStep,
        ok: cmakeEntries.some(entry => normalizeModelKey(entry) === modelKey),
      })

      for (const registration of registrations) {
        lines.push(`- ${registration.label}: ${registration.ok ? 'present' : 'MISSING'}`)
        if (!registration.ok) failures.push(`registration missing: ${registration.label} (${registration.path})`)
      }

      lines.push('', '## HANDOFF.md')
      const handoffPath = join(modelDir, 'HANDOFF.md')
      const handoff = await readText(handoffPath)
      if (handoff === undefined) {
        lines.push('- missing')
        failures.push(`HANDOFF.md is missing: ${handoffPath}`)
      } else {
        lines.push('- present')
        const lower = handoff.toLowerCase()
        const missing = HANDOFF_SECTIONS.filter(section => !lower.includes(section.toLowerCase()))
        if (missing.length > 0) {
          lines.push(`- missing sections: ${missing.join(', ')}`)
          failures.push(`HANDOFF.md is missing sections: ${missing.join(', ')}`)
        } else {
          lines.push('- all five sections present')
        }
      }

      lines.push('', '## Lowering evidence (informational, not a stage requirement)')
      if (buildDir === undefined) {
        lines.push('- skipped: buildDir not supplied')
      } else {
        const loweringRoot = join(buildDir, 'workloads/src/ModelTest/e2e/models/archs/buckyball')
        const modelSegment = args.model.toLowerCase()
        const loweringFiles = (await walk(loweringRoot)).filter(path => basename(path).endsWith('.mlir')
          && path.split(/[\\/]/).some(segment => segment.toLowerCase() === modelSegment)
          && /(?:loops|buckyball)/.test(basename(path)))
        let buckyballOps = 0
        for (const file of loweringFiles) {
          const content = await readFile(file, 'utf8')
          buckyballOps += (content.match(/\bbuckyball\.[a-z_]/g) ?? []).length
        }
        lines.push(`- files=${loweringFiles.length}; buckyball_ops=${buckyballOps}`)
        if (loweringFiles.length > 0) {
          lines.push(`- lowering_class=${buckyballOps > 0 ? 'accelerator' : 'cpu-fallback'}`)
        }
      }

      exec.signal.throwIfAborted()
      if (failures.length === 0) return `${lines.join('\n')}\n\nresult: ACCEPT`
      return `${lines.join('\n')}\n\nresult: REQUIRES FIX\n${failures.map(item => `- ${item}`).join('\n')}`
    },
  })
}
