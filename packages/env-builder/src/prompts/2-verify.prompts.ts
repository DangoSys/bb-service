import { parseRepoRef } from '../service/parse.ts'

export function verifyPromptText(env: string, ref: string, sessionId: string): string {
  const { owner, repo: name } = parseRepoRef(ref)
  const repo = `${owner}/${name}`
  return `# env-builder verify (${env} / ${repo})

Install step finished. Before telling the user you are done, run this checklist and fix anything that fails.

1. \`env_list()\` — \`${env}\` lists \`${repo}\` with status \`ready\`.
2. \`env_select_repo({ env: "${env}", repo: "${repo}" })\` — selects the named environment and repository.
3. Confirm session \`${sessionId}\` is in \`${env}\`'s \`sessionIds\`. If it has no environment binding, call \`env_attach_session({ env: "${env}", sessionId: "${sessionId}" })\`; if it belongs to another environment, report the binding mismatch. Then \`env_ensure_component({ name: "${name}" })\` must return this environment's checkout path.
4. In that checkout: \`.git\` exists and \`git remote get-url origin\` matches the registered URL.

Fix failed checks before reporting success. Do not re-register a component that is already ready. Do not claim success until all four pass.`
}
