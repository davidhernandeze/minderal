import type { Credentials, DatabaseLocation } from './DatabaseLocation.js'

export type LocalEngine = 'leveldb' | 'indexeddb'

export type StorageDescriptor =
  | { readonly engine: LocalEngine }
  | { readonly engine: 'couchdb'; readonly url: string }
  /** No copy of the dataset: only the cluster document, kept in a small local store. */
  | { readonly engine: 'none'; readonly clusterStore: LocalEngine }

export function locateDataset(
  home: string,
  datasetId: string,
  storage: StorageDescriptor,
  credentials: Credentials | undefined,
): DatabaseLocation {
  switch (storage.engine) {
    case 'leveldb':
      return { engine: 'leveldb', path: `${home}/datasets/${datasetId}` }
    case 'indexeddb':
      return { engine: 'indexeddb', name: `${home}/datasets/${datasetId}` }
    case 'couchdb':
      return { engine: 'couchdb', url: `${storage.url.replace(/\/+$/, '')}/minderal-${datasetId}`, credentials }
    case 'none':
      return storage.clusterStore === 'leveldb'
        ? { engine: 'leveldb', path: `${home}/clusters/${datasetId}` }
        : { engine: 'indexeddb', name: `${home}/clusters/${datasetId}` }
  }
}

/**
 * Where a copy keeps its derived system records (decision 3 of docs/implementation.md): a database
 * beside it, on the same engine. CouchDB names take no `.`, so there it ends in `-index`.
 */
export function locateIndex(copy: DatabaseLocation): DatabaseLocation {
  switch (copy.engine) {
    case 'leveldb':
      return { engine: 'leveldb', path: `${copy.path}.index` }
    case 'indexeddb':
      return { engine: 'indexeddb', name: `${copy.name}.index` }
    case 'couchdb':
      return { ...copy, url: `${copy.url}-index` }
  }
}

export function locateRegistry(home: string, engine: LocalEngine): DatabaseLocation {
  return engine === 'leveldb' ? { engine, path: `${home}/registry` } : { engine, name: `${home}/registry` }
}
