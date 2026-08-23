export interface PanelSnapshot {
  mounted: boolean
  title: string
}

export interface IPanel {
  mount(): void
  unmount(): void
  setTitle(title: string): void
}

export class PanelController implements IPanel {
  #mounted = false
  #title = ''
  #listeners = new Set<() => void>()

  mount(): void {
    if (this.#mounted) return
    this.#mounted = true
    this.#notify()
  }

  unmount(): void {
    if (!this.#mounted) return
    this.#mounted = false
    this.#notify()
  }

  setTitle(title: string): void {
    if (this.#title === title) return
    this.#title = title
    this.#notify()
  }

  observable(): {
    getSnapshot: () => PanelSnapshot
    subscribe: (listener: () => void) => () => void
  } {
    const self = this
    return {
      getSnapshot: () => ({ mounted: self.#mounted, title: self.#title }),
      subscribe: (listener) => {
        self.#listeners.add(listener)
        return () => { self.#listeners.delete(listener) }
      },
    }
  }

  #notify(): void {
    for (const listener of this.#listeners) listener()
  }
}
