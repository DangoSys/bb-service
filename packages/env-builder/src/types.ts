export interface EnvComponent {
  owner: string
  repo: string
  url: string
  dir: string
}

export interface EnvRecord {
  id: string
  path: string
  components: EnvComponent[]
}

export interface EnvManifest {
  version: 1
  environments: EnvRecord[]
  selectedId?: string
  selectedRepoRef?: string
}
