import { readFileSync, statSync } from 'node:fs'
import { validateDesiredState } from '@dsh-desktop-pro/protocol'

interface PluginPolicySnapshot {
  available: boolean
  blocked: ReadonlySet<string>
  required: ReadonlySet<string>
  hasManagedMcps: boolean
}

/** Keep the last valid policy for display, but require a readable policy for changes. */
export function createPluginPolicyReader(statePath: string): () => PluginPolicySnapshot {
  let fingerprint: string | undefined
  let snapshot: PluginPolicySnapshot = { available: false, blocked: new Set(), required: new Set(), hasManagedMcps: false }
  return () => {
    try {
      const { ino, mtimeNs, size } = statSync(statePath, { bigint: true })
      const current = [ino, mtimeNs, size].join(':')
      if (fingerprint === current) return snapshot
      const cached = JSON.parse(readFileSync(statePath, 'utf8')) as { state?: unknown } | null
      const state = validateDesiredState(cached?.state)
      if (state.ok) {
        snapshot = {
          available: true,
          blocked: new Set(state.value.plugins?.blocked),
          required: new Set(state.value.plugins?.required?.map(plugin => plugin.name)),
          hasManagedMcps: (state.value.mcp?.length ?? 0) > 0,
        }
        fingerprint = current
        return snapshot
      }
    } catch {
      // The UI can still display the last known policy while sync recovers.
    }
    fingerprint = undefined
    snapshot = { ...snapshot, available: false }
    return snapshot
  }
}
