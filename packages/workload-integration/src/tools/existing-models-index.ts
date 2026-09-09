/**
 * `buckyball_existing_models_index` lists existing ModelTest e2e models with
 * literal file traits. Missing directories throw; later-stage chip/compiler
 * facts are out of scope.
 * @module dsh-workload-integration/tools/existing-models-index
 */

import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Plugin config slice this tool needs. */
interface ExistingModelsIndexConfig {
  /** Absolute path of the local buckyball repository checkout. */
  repoPath: string
}

/** Build the `buckyball_existing_models_index` tool definition. */
export function defineExistingModelsIndexTool(config: ExistingModelsIndexConfig) {
  return defineTool({
    name: 'buckyball_existing_models_index',
    description:
      '列出本地已有 ModelTest e2e 模型目录及字面特征（importer / images / 入库 .mlir / specs/），' +
      '用于挑选同类参考模型。只读。',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(_args, exec) {
      // A wrong repoPath surfaces here as ENOENT naming the expected tree.
      const modelsDir = join(config.repoPath, 'bb-tests/workloads/src/ModelTest/e2e/models/models')
      const models = (await readdir(modelsDir, { withFileTypes: true }))
        .filter(entry => entry.isDirectory())
        .map(entry => entry.name)
        .sort()

      const out = [`repo: ${config.repoPath}`, '', '## Existing ModelTest e2e models']
      for (const model of models) {
        const entries = await readdir(join(modelsDir, model), { withFileTypes: true })
        const traits = [
          entries.some(entry => entry.isFile() && entry.name.endsWith('.py')) ? 'importer' : undefined,
          entries.some(entry => entry.isDirectory() && entry.name === 'images') ? 'images' : undefined,
          entries.some(entry => entry.isFile() && entry.name.endsWith('.mlir')) ? 'checked-in mlir' : undefined,
          entries.some(entry => entry.isDirectory() && entry.name === 'specs') ? 'specs/' : undefined,
        ].filter(Boolean)
        out.push(`- ${model}: ${traits.join(', ') || 'CMake/runtime assets'}`)
      }

      exec.signal.throwIfAborted()
      return out.join('\n')
    },
  })
}
