import type { Runtime } from '@minderal/core'

declare module 'vitest' {
  interface ProvidedContext {
    runtime: Runtime
    homeRoot: string
    clusterHarnessUrl: string
    orchestratorInvitation: string
    joinInvitation: string
    joinDeviceLink: string
    joinCluster: string
    adminDeviceLink: string
    adminDeviceLinkTwo: string
    memberDeviceLink: string
  }
}
