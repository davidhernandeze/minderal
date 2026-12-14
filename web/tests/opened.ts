import type { Core } from '@minderal/core'

/**
 * What a test's app shows first: a neuron the workspace in focus navigates to (DS-29.7), in place of the start page a
 * new workspace shows (DS-23.32). The app's panes are made first, as showing the app makes them (DS-29.16).
 */
export async function opened(core: Core, neuron: string): Promise<void> {
  const workspace = (await core.ui.panes()).workspace as string
  const run = await core.dataset.runStep(workspace, { '@extends': '@navigate()', '@router': workspace, '@neuron': neuron })
  if (!run.ok) throw new Error(JSON.stringify(run.failed))
}

/** The folder named Home the recommended template writes, the first of the app's favorites (DS-28.6). */
export async function homeOf(core: Core): Promise<string> {
  const favorites = (await core.dataset.read(core.ui.appId))?.stored['core:widget-favorites'] as string
  const kept = (await core.dataset.read(favorites))?.stored['core:list'] as string
  return (await core.dataset.items(kept, { limit: 1 })).items[0]!.id
}
