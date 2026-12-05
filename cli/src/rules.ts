/** CLI-2.5: the orchestrator's rules, which only its operator changes. */
export interface Rules {
  /** Whether it accepts datasets by invitation. */
  readonly accept_datasets: boolean
  /** Whether a main node MAY hold a copy (CL-1.7). */
  readonly main_node_copies: boolean
  /** The most clusters it hosts. */
  readonly max_clusters: number
  /** The `max_nodes_per_user` a new cluster starts with (CL-1.8). */
  readonly max_nodes_per_user: number
  /** Whether a cluster's admins make dataset invitations too, which only the operator makes otherwise (CLI-5.2). */
  readonly admins_invite_datasets: boolean
}

export const DEFAULT_RULES: Rules = { accept_datasets: true, main_node_copies: true, max_clusters: 100, max_nodes_per_user: 5, admins_invite_datasets: false }

/** The rules a change gives, or why it is no change of rules. */
export function changedRules(current: Rules, change: unknown): Rules | string {
  if (typeof change !== 'object' || change === null || Array.isArray(change)) return 'rules are an object'
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(change)) {
    if (!(key in DEFAULT_RULES)) return `no rule ${key}`
    const fallback = DEFAULT_RULES[key as keyof Rules]
    if (typeof fallback === 'boolean' && typeof value !== 'boolean') return `${key} is true or false`
    if (typeof fallback === 'number' && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 1_000_000)) return `${key} is a whole number from 0 to 1,000,000`
    next[key] = value
  }
  return next as unknown as Rules
}
