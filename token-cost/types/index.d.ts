export type Totals = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  requests: number
}

export type Step = {
  at: number
  model: string
  input: number
  output: number
  usd: number
}

export type Limit = {
  kind: string
  percentUsed: number
  resetsAt?: string
}

export type Snapshot = {
  usd: number
  rateLimits: Limit[]
  hasUnknownPrice: boolean
  contextTokens: number
  contextWindow: number
  contextPercent: number
  totals: Totals
  byModel: Record<string, Totals>
  steps: Step[]
}

export type Hud = {
  activity: string
  isBusy: boolean
  branch: string | null
  isDirty: boolean
  mcps: number
}

declare module 'claude-code' {
  interface PluginState {
    'token-cost': { snapshot: Shaped<Snapshot>; hud: Shaped<Hud> }
  }
}
