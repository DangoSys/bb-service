/**
 * `buckyball_catalog` reports the repository facts needed by the initial
 * ModelTest e2e workload stage: existing workloads with stage-relevant
 * traits, and the exact registration points a new workload must touch.
 * Missing directories throw; later-stage chip/compiler facts are out of scope.
 * @module bb-buckyball-agent-plugin/tools/catalog
 */

import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Plugin config slice this tool needs. */
export interface CatalogConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** Build the `buckyball_catalog` tool definition. */
export function defineCatalogTool(config: CatalogConfig) {
  return defineTool({
    name: 'buckyball_catalog',
    description:
      'Survey the local repository for the initial ModelTest e2e workload stage: '
      + 'existing workloads with stage-relevant traits and the exact registration '
      + 'points a new workload must touch. Use it to pick the closest reference '
      + 'workload of the same model class and to register the new workload correctly.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      // A wrong repoPath surfaces here as ENOENT naming the expected tree.
      const modelsDir = join(
        config.repoPath,
        'bb-tests/workloads/src/ModelTest/e2e/models/models',
      )
      const models = (await readdir(modelsDir, { withFileTypes: true }))
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort()

      const out = [`repo: ${config.repoPath}`, '', '## Existing ModelTest e2e workloads']
      for (const model of models) {
        const entries = await readdir(join(modelsDir, model), { withFileTypes: true })
        const traits = [
          entries.some(entry => entry.isFile() && entry.name.endsWith('.py')) ? 'python' : undefined,
          entries.some(entry => entry.isDirectory() && entry.name === 'images') ? 'images' : undefined,
          entries.some(entry => entry.isFile() && entry.name.endsWith('.mlir')) ? 'checked-in mlir' : undefined,
          entries.some(entry => entry.isDirectory() && entry.name === 'specs')
            ? 'rax/spec workflow (not a template)'
            : undefined,
        ].filter(Boolean)
        out.push(`- ${model}: ${traits.join(', ') || 'CMake/runtime assets'}`)
      }

      out.push('', '## Registration points for a new workload')
      out.push('- e2e/models/CMakeLists.txt: MODEL reset list (foreach(model_flag IN ITEMS ...))')
      out.push('- e2e/models/models/CMakeLists.txt: MODEL_<X>_DIR set + if(MODEL_<X>) add_subdirectory(<X>) branch')
      out.push('- bbdev/api/steps/workload/01_build_event.step.py: MODEL_CMAKE dict (CLI alias -> -DMODEL value)')
      out.push('archs/buckyball/<chip>/<X> layout registration is a later stage; do not add it now.')

      exec.signal.throwIfAborted()
      return out.join('\n')
    },
  })
}
