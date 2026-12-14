import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, TurnUsage } from 'claude-code'

import type { Snapshot, Totals } from '../types'

const PANE = 'token-cost'
const TITLE = 'Token cost'

const zero = (): Totals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0 })

const empty: Snapshot = {
  usd: 0,
  rateLimits: [],
  hasUnknownPrice: false,
  contextTokens: 0,
  contextWindow: 0,
  contextPercent: 0,
  totals: zero(),
  byModel: {},
  steps: [],
}

// Change the tag when Snapshot's fields change: it declines what an earlier
// version stored, which outlives a reload.
const snapshot = atom({ plugin: 'token-cost', key: 'snapshot' } as const, empty, {
  shape: 'snapshot-2',
})

// A bar's cells run green to red, so a fuller bar warms up as it grows.
const RAMP = [
  '#34d399', '#4ade80', '#86efac', '#a3e635', '#d9f99d',
  '#fde047', '#facc15', '#fbbf24', '#fb923c', '#f97316',
  '#f87171', '#ef4444', '#e11d48', '#be123c',
]
const CELLS = RAMP.length

const limitLabel = (kind: string): string =>
  kind === 'five_hour' ? '5h' : kind === 'seven_day' ? '7d' : kind === 'spend_limit' ? 'spend' : kind

const resetIn = (iso: string | undefined, now: number): string => {
  if (!iso) return ''
  const ms = Date.parse(iso) - now
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  return h >= 24 ? ` ↻${Math.floor(h / 24)}d${h % 24}h` : h > 0 ? ` ↻${h}h${m}m` : ` ↻${m}m`
}

const add = (t: Totals, u: TurnUsage): Totals => ({
  input: t.input + u.input_tokens,
  output: t.output + u.output_tokens,
  cacheRead: t.cacheRead + u.cache_read_input_tokens,
  cacheWrite: t.cacheWrite + u.cache_creation_input_tokens,
  requests: t.requests + 1,
})

const fmt = (n: number): string =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(2)}M`
    : n >= 1_000
      ? `${(n / 1_000).toFixed(1)}k`
      : `${n}`

const usd = (n: number): string =>
  n > 0 && n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`

const shortModel = (m: string): string => m.replace(/^claude-/, '').replace(/-\d{8}$/, '')

// ---------------------------------------------------------------------------
// The HUD's own state: what Claude is doing now, the branch, the MCP servers.
// ---------------------------------------------------------------------------

const hud = atom(
  { plugin: 'token-cost', key: 'hud' } as const,
  { activity: 'Ready', isBusy: false, branch: null, isDirty: false, mcps: 0 },
  { shape: 'hud-1' },
)

const baseName = (p: unknown): string =>
  typeof p === 'string' ? (p.split(/[\\/]/).pop() ?? p) : ''

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// One short line for a tool call: "Editing auth.ts", "Running npm".
function describe(tool: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>
  const file = baseName(i.file_path ?? i.notebook_path ?? i.path)
  if (tool.startsWith('mcp__')) return `Using ${tool.split('__')[1] ?? 'MCP'}`
  switch (tool) {
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return `Editing ${file || 'a file'}`
    case 'Read':
      return `Reading ${file || 'a file'}`
    case 'Bash':
    case 'PowerShell': {
      const cmd = typeof i.command === 'string' ? i.command.trim().split(/\s+/)[0] : ''
      return `Running ${cmd || 'a command'}`
    }
    case 'Grep':
    case 'Glob':
      return 'Searching code'
    case 'WebFetch':
    case 'WebSearch':
      return 'Browsing the web'
    case 'Agent':
      return 'Briefing an agent'
    default:
      return `Using ${tool}`
  }
}

// Reads the branch, whether the copy has changes, and the MCP servers.
async function refreshWorld($: EngineInterface) {
  let branch: string | null = null
  let isDirty = false
  try {
    const copy = await $.vcs.detect({ path: '.' })
    if (copy) {
      branch = copy.branch ?? copy.revision?.slice(0, 7) ?? null
      const diff = await $.vcs.diff({ path: '.', vcs: copy.vcs, base: 'head' })
      isDirty = (diff.files?.length ?? 0) > 0
    }
  } catch {
    // No working copy, or the files are elsewhere: leave it blank.
  }
  let mcps = 0
  try {
    const tools = await $.tool.list()
    mcps = new Set(tools.filter(t => t.mcp).map(t => t.name.split('__')[1])).size
  } catch {
    // Keep 0.
  }
  await update($, hud, old => ({ ...old, branch, isDirty, mcps }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'token-cost', description: 'Open the token cost pane (details)' })
    void refreshWorld($)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await update($, hud, old => ({ ...old, activity: 'Thinking…', isBusy: true }))

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    await update($, hud, old => ({ ...old, activity: describe(e.tool, e), isBusy: true }))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    await update($, hud, old => ({ ...old, activity: 'Ready', isBusy: false }))
    void refreshWorld($)

    return next(e)
  })

  // The band above the prompt: a status window, the session
  // on the left, a bar each for context and the rate-limit windows on the right.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const s = await read($, snapshot)
    const hd = await read($, hud)
    const t = s.totals
    const now = await $.clock.now()
    const allIn = t.input + t.cacheRead + t.cacheWrite
    const cacheHit = allIn > 0 ? Math.round((t.cacheRead / allIn) * 100) : 0

    // Two equal halves across the band's width: the border and padding take 4
    // cells, the divider 3; each bar fills what its half has left after the
    // label (8), brackets (2), percent (4) and tail (8).
    const inner = Math.max(40, (e.props.bodyColumns ?? 80) - 4)
    const half = Math.floor((inner - 3) / 2)
    const cells = Math.max(8, Math.min(60, half - 22))

    const bar = (label: string, percent: number | null, tail: string) => {
      const p = percent ?? 0
      const filled = Math.min(cells, Math.round((Math.max(0, p) / 100) * cells))
      // Each cell's color from its place along the ramp, merged into runs.
      const runs: { color: string; n: number }[] = []
      for (let i = 0; i < filled; i++) {
        const color = RAMP[Math.min(CELLS - 1, Math.floor((i / cells) * CELLS))] ?? '#34d399'
        const last = runs[runs.length - 1]
        if (last && last.color === color) last.n += 1
        else runs.push({ color, n: 1 })
      }
      const tip = runs[runs.length - 1]?.color

      return (
        <Text mono key={label} wrap="truncate-end">
          <Text mono dimColor>{label.padEnd(8)}</Text>
          <Text mono dimColor>[</Text>
          {runs.map((r, i) => (
            <Text mono key={`r${i}`} color={r.color}>{'█'.repeat(r.n)}</Text>
          ))}
          <Text mono dimColor>{'░'.repeat(cells - filled)}</Text>
          <Text mono dimColor>]</Text>
          <Text mono bold color={tip}>
            {percent === null ? '   —' : `${String(Math.round(p)).padStart(3)}%`}
          </Text>
          <Text mono dimColor> {tail}</Text>
        </Text>
      )
    }
    const limit = (kind: string) => s.rateLimits.find(l => l.kind === kind)
    const five = limit('five_hour')
    const seven = limit('seven_day')
    const others = s.rateLimits.filter(l => l.kind !== 'five_hour' && l.kind !== 'seven_day')

    return (
      <Box borderStyle="round" borderColor="#6d5bd0" paddingX={1} flexDirection="row">
        <Box flexDirection="column" width={half} flexShrink={0}>
          <Text mono wrap="truncate-end" color={hd.isBusy ? '#93c5fd' : undefined}>
            💬 {clip(hd.activity, half - 4)}
          </Text>
          <Text mono wrap="truncate-end">
            <Text mono color="#86efac">🌿 {hd.branch ? clip(hd.branch, Math.max(8, half - 20)) : 'no repo'}{hd.isDirty ? '*' : ''}</Text>
            <Text mono dimColor> · </Text>
            <Text mono>🔌 {hd.mcps} MCPs</Text>
          </Text>
          <Text mono wrap="truncate-end">
            <Text mono bold color="#fbbf24">💰 {usd(s.usd)}</Text>
            <Text mono dimColor> ({t.requests} req)</Text>
          </Text>
          <Text mono wrap="truncate-end" dimColor>
            in {fmt(allIn)} · out {fmt(t.output)}
          </Text>
        </Box>
        <Box flexDirection="column" width={3} flexShrink={0}>
          {[0, 1, 2, 3].map(i => (
            <Text mono key={`sep${i}`} color="#6d5bd0">{' │ '}</Text>
          ))}
        </Box>
        <Box flexDirection="column" width={half} flexShrink={0}>
          {bar('Context', s.contextWindow > 0 ? s.contextPercent : null, fmt(s.contextTokens))}
          {bar('5h Lim', five ? five.percentUsed : null, five ? resetIn(five.resetsAt, now).trim() : '')}
          {bar('7d Lim', seven ? seven.percentUsed : null, seven ? resetIn(seven.resetsAt, now).trim() : '')}
          <Text mono wrap="truncate-end">
            <Text mono color="#facc15">⚡ </Text>
            <Text mono dimColor>Cache Hit </Text>
            <Text mono bold color={cacheHit >= 70 ? '#34d399' : cacheHit >= 40 ? '#facc15' : '#f87171'}>
              {allIn > 0 ? `${cacheHit}%` : '—'}
            </Text>
            {others.map(l => (
              <Text mono key={l.kind} dimColor>
                {'  '}
                {limitLabel(l.kind)} {Math.round(l.percentUsed)}%
              </Text>
            ))}
          </Text>
        </Box>
      </Box>
    )
  })

  on('command.run', { command: 'token-cost' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: 'Token cost pane opened.' }
  })

  // Each API request of the main thread: add its tokens, then read the ledger.
  on('turn.step', async function* ($, e, next) {
    const before = (await read($, snapshot)).usd
    const result = yield* next(e)
    const u = result.usage
    const s = await $.session.usage()
    const now = await $.clock.now()
    const cost = s.cost?.usd ?? before

    await update($, snapshot, old => {
      const base: Snapshot = {
        ...old,
        usd: cost,
        rateLimits: s.rateLimits.map(l => ({ ...l })),
        hasUnknownPrice: s.cost?.hasUnknownPrice === true,
        contextTokens: s.context.tokens ?? old.contextTokens,
        contextWindow: s.context.window,
        contextPercent: s.context.percent ?? old.contextPercent,
      }
      if (!u) return base
      const model = shortModel(u.model)

      return {
        ...base,
        totals: add(old.totals, u),
        byModel: { ...old.byModel, [model]: add(old.byModel[model] ?? zero(), u) },
        steps: [
          ...old.steps,
          {
            at: now,
            model,
            input: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens,
            output: u.output_tokens,
            usd: Math.max(0, cost - before),
          },
        ].slice(-50),
      }
    })

    return result
  })

  // The cost of subagents, mods and the rest, as the engine pushes it.
  on('session.measure', async ($, e, next) => {
    await update($, snapshot, old => ({
      ...old,
      usd: e.cost?.usd ?? old.usd,
      rateLimits: e.rateLimits.map(l => ({ ...l })),
      hasUnknownPrice: e.cost?.hasUnknownPrice === true,
      contextTokens: e.context.tokens ?? old.contextTokens,
      contextWindow: e.context.window,
      contextPercent: e.context.percent ?? old.contextPercent,
    }))

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const s = await read($, snapshot)
    const t = s.totals
    const room = Math.max(1, (e.viewport?.rows ?? 30) - 20)
    const models = Object.entries(s.byModel)
    const reset = () =>
      update($, snapshot, old => ({
        ...empty,
        usd: old.usd,
        rateLimits: old.rateLimits,
        hasUnknownPrice: old.hasUnknownPrice,
        contextTokens: old.contextTokens,
        contextWindow: old.contextWindow,
        contextPercent: old.contextPercent,
      }))

    return (
      <Box flexDirection="column">
        <Text bold>{usd(s.usd)}</Text>
        <Text dimColor>
          Estimated session cost{s.hasUnknownPrice ? ' (some models unpriced)' : ''}, not the bill
        </Text>
        <Text> </Text>
        <Text bold>Tokens</Text>
        <Text>Input: {fmt(t.input)}</Text>
        <Text>Cache read: {fmt(t.cacheRead)}</Text>
        <Text>Cache write: {fmt(t.cacheWrite)}</Text>
        <Text>Output: {fmt(t.output)}</Text>
        <Text dimColor>{t.requests} requests</Text>
        <Text> </Text>
        <Text bold>Context</Text>
        <Text>
          {fmt(s.contextTokens)} / {fmt(s.contextWindow)} ({s.contextPercent}%)
        </Text>
        {models.length > 1 && <Text> </Text>}
        {models.length > 1 && <Text bold>By model</Text>}
        {models.length > 1 &&
          models.map(([m, mt]) => (
            <Text key={m}>
              {m}: in {fmt(mt.input + mt.cacheRead + mt.cacheWrite)} · out {fmt(mt.output)}
            </Text>
          ))}
        <Text> </Text>
        <Text bold>Recent requests</Text>
        {s.steps.length === 0 && <Text dimColor>None yet.</Text>}
        {s.steps
          .slice(-room)
          .reverse()
          .map(step => (
            <Text key={String(step.at)} dimColor>
              {usd(step.usd)} · in {fmt(step.input)} · out {fmt(step.output)} · {step.model}
            </Text>
          ))}
        <Text> </Text>
        <Button key="reset" label="Reset token counters" onPress={reset} />
      </Box>
    )
  })
}
