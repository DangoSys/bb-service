import { expect, it, vi } from 'vitest'
import { defineSelectTool } from '../../src/tools/api/select.ts'
import { defineSetRunningTool } from '../../src/tools/api/set-running.ts'

it('renders environment mutations as human-readable text', async () => {
  const store = {
    select: vi.fn(),
    setRunning: vi.fn(),
  }
  await expect(defineSelectTool(store as never).execute({ env: 'project8' }, {} as never)).resolves.toBe(
    'selected project8',
  )
  await expect(
    defineSetRunningTool(store as never).execute({ env: 'project8', running: true }, {} as never),
  ).resolves.toBe('project8 is running')
  expect(store.select).toHaveBeenCalledWith('project8')
  expect(store.setRunning).toHaveBeenCalledWith('project8', true)
})
