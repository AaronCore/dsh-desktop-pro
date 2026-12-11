import type {
  CompanyMcpItem,
  CompanyQuotaItem,
  CompanySkillItem,
  ConnectionStatus,
  DesktopBridge,
  SnapshotSource,
  UpdateState,
} from './types.ts'

export type WorkbenchTabId = 'overview' | 'skills' | 'mcps' | 'quotas' | 'client' | 'connection' | 'runtime' | 'enterprise' | 'updates'

export interface WorkbenchStoreState {
  status: ConnectionStatus | null
  statusError: string | null
  update: UpdateState | null
  activeTab: WorkbenchTabId
  sidebarPinned: boolean
  skills: CompanySkillItem[]
  skillsLoading: boolean
  skillsLoaded: boolean
  skillsError: string | null
  mcps: CompanyMcpItem[]
  mcpsLoading: boolean
  mcpsLoaded: boolean
  mcpsError: string | null
  quotas: CompanyQuotaItem[]
  quotasTimeZone: string
  quotasLoading: boolean
  quotasLoaded: boolean
  quotasError: string | null
}

function createStore<T>(initial: T): SnapshotSource<T> & { set(next: T): void; patch(partial: Partial<T>): void } {
  let value = initial
  const listeners = new Set<() => void>()
  const set = (next: T): void => {
    if (Object.is(value, next)) return
    value = next
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => value,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set,
    patch: (partial) => {
      set({ ...value, ...partial })
    },
  }
}

export function getDesktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined
  const candidate = (window as unknown as { desktop?: unknown }).desktop
  if (candidate === null || typeof candidate !== 'object') return undefined
  const bridge = candidate as Partial<DesktopBridge>
  if (typeof bridge.connection?.getStatus !== 'function' || typeof bridge.update?.getStatus !== 'function') {
    return undefined
  }
  return bridge as DesktopBridge
}

export function createWorkbenchController(bridge: DesktopBridge) {
  const store = createStore<WorkbenchStoreState>({
    status: null,
    statusError: null,
    update: null,
    activeTab: 'overview',
    sidebarPinned: true,
    skills: [],
    skillsLoading: false,
    skillsLoaded: false,
    skillsError: null,
    mcps: [],
    mcpsLoading: false,
    mcpsLoaded: false,
    mcpsError: null,
    quotas: [],
    quotasTimeZone: 'UTC',
    quotasLoading: false,
    quotasLoaded: false,
    quotasError: null,
  })

  let disposed = false
  let statusGeneration = 0
  let skillsGeneration = 0
  let mcpsGeneration = 0
  let quotasGeneration = 0

  const refreshStatus = async (): Promise<ConnectionStatus | null> => {
    const gen = ++statusGeneration
    try {
      const next = await bridge.connection.getStatus()
      if (disposed || gen !== statusGeneration) return null
      store.patch({ status: next, statusError: null })
      return next
    } catch (error) {
      if (disposed || gen !== statusGeneration) return null
      store.patch({ statusError: error instanceof Error ? error.message : String(error) })
      return null
    }
  }

  const refreshUpdate = async (): Promise<void> => {
    try {
      const next = await bridge.update.getStatus()
      if (!disposed) store.patch({ update: next })
    } catch {
      /* Update status stays optional; button remains clickable for manual check. */
    }
  }

  const loadSkills = async (): Promise<void> => {
    const gen = ++skillsGeneration
    store.patch({ skillsLoading: true, skillsError: null })
    try {
      const res = await bridge.connection.enterpriseSkills()
      if (disposed || gen !== skillsGeneration) return
      if (!res.ok) throw new Error(res.error ?? 'Failed to load company skills')
      store.patch({ skills: res.skills ?? [], skillsLoading: false, skillsLoaded: true, skillsError: null })
    } catch (error) {
      if (disposed || gen !== skillsGeneration) return
      store.patch({ skillsLoading: false, skillsError: error instanceof Error ? error.message : String(error) })
    }
  }

  const loadMcps = async (): Promise<void> => {
    const gen = ++mcpsGeneration
    store.patch({ mcpsLoading: true, mcpsError: null })
    try {
      const res = await bridge.connection.enterpriseMcps()
      if (disposed || gen !== mcpsGeneration) return
      if (!res.ok) throw new Error(res.error ?? 'Failed to load company MCP servers')
      store.patch({ mcps: res.mcps ?? [], mcpsLoading: false, mcpsLoaded: true, mcpsError: null })
    } catch (error) {
      if (disposed || gen !== mcpsGeneration) return
      store.patch({ mcpsLoading: false, mcpsError: error instanceof Error ? error.message : String(error) })
    }
  }

  const loadQuotas = async (): Promise<void> => {
    const gen = ++quotasGeneration
    store.patch({ quotasLoading: true, quotasError: null })
    try {
      const res = await bridge.connection.enterpriseQuotas()
      if (disposed || gen !== quotasGeneration) return
      if (!res.ok) throw new Error(res.error ?? 'Failed to load quotas')
      store.patch({
        quotas: res.quotas ?? [],
        quotasTimeZone: res.timeZone ?? 'UTC',
        quotasLoading: false,
        quotasLoaded: true,
        quotasError: null,
      })
    } catch (error) {
      if (disposed || gen !== quotasGeneration) return
      store.patch({ quotasLoading: false, quotasError: error instanceof Error ? error.message : String(error) })
    }
  }

  const loadEnterpriseResources = async (): Promise<void> => {
    const snap = store.getSnapshot().status
    const ent = snap?.enterprise
    if (ent === undefined || ent.mode === 'personal') return
    if (ent.mode === 'server' && ent.user !== undefined) {
      await Promise.all([loadSkills(), loadMcps(), loadQuotas()])
    }
  }

  const setActiveTab = (tab: WorkbenchTabId): void => {
    store.patch({ activeTab: tab })
  }

  const setSidebarPinned = (pinned: boolean): void => {
    if (store.getSnapshot().sidebarPinned !== pinned) {
      store.patch({ sidebarPinned: pinned })
    }
  }

  const unsubStatus = bridge.connection.subscribe?.((next) => {
    if (disposed) return
    const prevRevision = store.getSnapshot().status?.enterprise?.revision
    store.patch({ status: next, statusError: null })
    if (next.enterprise?.mode === 'server' && next.enterprise.user !== undefined && next.enterprise.revision !== prevRevision) {
      void loadEnterpriseResources()
    }
  })

  const unsubUpdate = bridge.update.subscribe?.((next) => {
    if (!disposed) store.patch({ update: next })
  })

  const init = async (): Promise<void> => {
    const status = await refreshStatus()
    await refreshUpdate()
    if (status?.enterprise !== undefined && status.enterprise.mode !== 'personal') {
      await loadEnterpriseResources()
    }
  }

  return {
    bridge,
    store,
    init,
    refreshStatus,
    refreshUpdate,
    loadSkills,
    loadMcps,
    loadQuotas,
    loadEnterpriseResources,
    setActiveTab,
    setSidebarPinned,
    dispose: (): void => {
      disposed = true
      unsubStatus?.()
      unsubUpdate?.()
    },
  }
}

export type WorkbenchController = ReturnType<typeof createWorkbenchController>
