import * as library from '@minderal/core'
import { createDataset } from '@minderal/core'
import { freshHome, track } from '../support/datasets.js'
import { describe, expect, it } from 'vitest'

describe('public API', () => {
  it('exposes the dataset functions, the capability catalog, the core library, the neuron format and errors, never the core classes', () => {
    expect(Object.keys(library).sort()).toEqual([
      'CORE_VERSION',
      'CapabilityUnavailableError',
      'ClusterError',
      'CoreClosedError',
      'CoreError',
      'DEFAULT_COLOR',
      'DatasetNotFoundError',
      'DelegationError',
      'DocumentConflictError',
      'ICONS',
      'MAX_NEURON_BYTES',
      'NetworkError',
      'NeuronRefusedError',
      'NotPermittedError',
      'PartialResultError',
      'SPACING',
      'StorageError',
      'UnsupportedRuntimeError',
      'attachDataset',
      'DatasetManager',
      'inspectInvitation',
      'invitationUrl',
      'joinLink',
      'makeInvitation',
      'nodeCommand',
      'nodeUser',
      'parseInvitation',
      'capabilities',
      'checkStoredNeuron',
      'contrastRatio',
      'createDataset',
      'escapeNeuronText',
      'generateId',
      'idForm',
      'isCoreName',
      'isMalformed',
      'isMemberName',
      'labelOf',
      'joinDataset',
      'keyOwner',
      'library',
      'listEntryId',
      'logListId',
      'markOf',
      'markdown',
      'openDataset',
      'parseColor',
      'parseDefName',
      'readableOn',
      'roleOf',
      'singletonId',
    ].sort())
  })

  it('DS-10.2, DS-5.3: every core holds the same core library, in stored form', async () => {
    const core = track(await createDataset({ home: freshHome() }))
    expect(core.library).toBe(library.library)
    expect(core.library.storedForm('core:def')?.['@indexed_by']).toEqual(['@name'])
    expect(library.singletonId('core:app')).toBe('data:497ea57d-5866-5e37-934a-bd1f48a830c4')
  })

  it('names capabilities by immutable, versioned ids', () => {
    expect(library.capabilities.fetch.id).toBe('fetch@1')
    expect(library.capabilities.serve.id).toBe('serve@1')
    expect(Object.isFrozen(library.capabilities.fetch)).toBe(true)
  })
})
