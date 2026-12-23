import { describe, expect, it } from 'vitest'

import { createLoadLimits } from '../../src/core/load-limits.js'
import type { ActiveConnection, LimitsView } from '../../src/core/model.js'
import { createClaudeAgentAdapter } from '../../src/providers/claude-agent/adapter.js'
import type {
  IClaudeCode,
  IClaudeCodeSession,
} from '../../src/providers/claude-agent/claude-code.js'
import { createClaudeAgentRegistration } from '../../src/providers/claude-agent/registration.js'

const now = Date.parse('2026-12-23T14:00:00Z')

const initialization = {
  account: {
    email: 'account@example.test',
    subscriptionType: 'max',
    tokenSource: 'claude.ai',
  },
}

describe('Claude Agent Provider Adapter', () => {
  it('normalizes an active five-hour and weekly window without sending a message', async () => {
    const claude = fakeClaude([
      usage({ fiveHourResetsAt: '2026-12-23T17:00:00+00:00' }),
    ])

    await expect(load(claude)).resolves.toEqual({
      status: 'success',
      snapshot: {
        provider: { id: 'claude-agent', name: 'Claude' },
        account: {
          identity: 'account@example.test',
          planOrOrganization: 'Claude Max',
        },
        meters: [
          {
            kind: 'fraction-used',
            label: '5h limit',
            used: 40,
            total: 100,
            resetAt: '2026-12-23T17:00:00.000Z',
          },
          {
            kind: 'fraction-used',
            label: 'Weekly',
            used: 6,
            total: 100,
            resetAt: '2026-12-29T13:00:00.000Z',
          },
        ],
        periods: [],
      },
    })
    expect(claude.calls).toEqual(['open', 'getUsage', 'close'])
  })

  it('starts an expired five-hour window with one message and shows the new window', async () => {
    const claude = fakeClaude([
      usage({ fiveHourResetsAt: '2026-12-23T12:00:00+00:00' }),
      usage({ fiveHour: 1, fiveHourResetsAt: '2026-12-23T19:00:00+00:00' }),
    ])

    const result = await load(claude)

    expect(claude.calls).toEqual([
      'open',
      'getUsage',
      'ping',
      'getUsage',
      'close',
    ])
    expect(result?.status === 'success' && result.snapshot.meters[0]).toEqual({
      kind: 'fraction-used',
      label: '5h limit',
      used: 1,
      total: 100,
      resetAt: '2026-12-23T19:00:00.000Z',
    })
  })

  it('starts a window that has not been opened yet', async () => {
    const claude = fakeClaude([
      usage({ fiveHourWindow: null }),
      usage({ fiveHour: 1, fiveHourResetsAt: '2026-12-23T19:00:00+00:00' }),
    ])

    await load(claude)

    expect(claude.calls).toContain('ping')
  })

  it('shows an idle window as unused when the message cannot be sent', async () => {
    const claude = fakeClaude(
      [usage({ fiveHourResetsAt: '2026-12-23T12:00:00+00:00' })],
      { pingFails: true }
    )

    const result = await load(claude)

    expect(result?.status === 'success' && result.snapshot.meters[0]).toEqual({
      kind: 'fraction-used',
      label: '5h limit',
      used: 0,
      total: 100,
    })
    expect(claude.calls).toEqual(['open', 'getUsage', 'ping', 'close'])
  })

  it('adds model-scoped weekly windows when the plan reports them', async () => {
    const claude = fakeClaude([
      usage({
        fiveHourResetsAt: '2026-12-23T17:00:00+00:00',
        extra: {
          seven_day_opus: {
            utilization: 70,
            resets_at: '2026-12-29T13:00:00+00:00',
          },
          seven_day_sonnet: { utilization: null, resets_at: null },
        },
      }),
    ])

    const result = await load(claude)

    expect(
      result?.status === 'success' &&
        result.snapshot.meters.map((meter) => meter.label)
    ).toEqual(['5h limit', 'Weekly', 'Opus'])
  })

  it('keeps a plan that Claude Code already reports as a display name', async () => {
    const claude = fakeClaude(
      [usage({ fiveHourResetsAt: '2026-12-23T17:00:00+00:00' })],
      {
        initialization: {
          account: {
            email: 'account@example.test',
            subscriptionType: 'Claude Team',
          },
        },
      }
    )

    const result = await load(claude)

    expect(result?.status === 'success' && result.snapshot.account).toEqual({
      identity: 'account@example.test',
      planOrOrganization: 'Claude Team',
    })
  })

  it('hides logins without plan limits, such as API keys', async () => {
    const claude = fakeClaude([
      {
        subscription_type: null,
        rate_limits_available: false,
        rate_limits: null,
      },
    ])

    await expect(load(claude)).resolves.toBeUndefined()
    expect(claude.calls).toEqual(['open', 'getUsage', 'close'])
  })

  it('maps malformed usage and Claude Code failures to bounded failures', async () => {
    await expect(
      load(
        fakeClaude([
          { rate_limits_available: true, rate_limits: { five_hour: 'x' } },
        ])
      )
    ).resolves.toEqual({
      status: 'failure',
      provider: { id: 'claude-agent', name: 'Claude' },
      failure: { code: 'invalid-response' },
      account: {
        identity: 'account@example.test',
        planOrOrganization: 'Claude Max',
      },
    })
    await expect(load(fakeClaude([], { openFails: true }))).resolves.toEqual({
      status: 'failure',
      provider: { id: 'claude-agent', name: 'Claude' },
      failure: { code: 'unavailable' },
    })

    const failing = fakeClaude([])
    await expect(load(failing)).resolves.toMatchObject({
      status: 'failure',
      failure: { code: 'unavailable' },
    })
    expect(failing.calls).toEqual(['open', 'getUsage', 'close'])
  })

  it('loads the Claude Code login of the claude-agent connection', async () => {
    for (const credential of [
      { type: 'external', methodID: 'claude-login' } as const,
      undefined,
    ]) {
      const claude = fakeClaude([
        usage({ fiveHourResetsAt: '2026-12-23T17:00:00+00:00' }),
      ])

      // eslint-disable-next-line no-await-in-loop
      const view = await loadClaude(claude, () => Promise.resolve(credential))

      expect(view.providers.map((result) => result.status)).toEqual(['success'])
      expect(claude.calls).toContain('getUsage')
    }
  })

  it('rejects API key and OAuth connections without starting Claude Code', async () => {
    for (const credential of [
      { type: 'key', key: 'key-canary' } as const,
      {
        type: 'oauth',
        access: 'access-canary',
        refresh: 'refresh-canary',
        expires: 0,
      } as const,
    ]) {
      const claude = fakeClaude([])

      // eslint-disable-next-line no-await-in-loop
      const view = await loadClaude(claude, () => Promise.resolve(credential))

      expect(view.providers).toEqual([
        {
          status: 'failure',
          provider: { id: 'claude-agent', name: 'Claude' },
          failure: { code: 'unsupported-auth' },
        },
      ])
      expect(claude.calls).toEqual([])
    }
  })
})

function loadClaude(
  claude: IClaudeCode,
  resolve: ActiveConnection['resolve']
): Promise<LimitsView> {
  return createLoadLimits({
    connections: {
      active: (integrationId) =>
        Promise.resolve(
          integrationId === 'claude-agent' ? { resolve } : undefined
        ),
    },
    registrations: [createClaudeAgentRegistration({ claude, now: () => now })],
  })({ signal: new AbortController().signal })
}

function load(
  claude: IClaudeCode
): ReturnType<ReturnType<typeof createClaudeAgentAdapter>['load']> {
  return createClaudeAgentAdapter({ now: () => now }).load({
    claude,
    signal: new AbortController().signal,
  })
}

function usage(input: {
  readonly fiveHour?: number
  readonly fiveHourResetsAt?: string
  readonly fiveHourWindow?: null
  readonly extra?: Readonly<Record<string, unknown>>
}): unknown {
  return {
    subscription_type: 'max',
    rate_limits_available: true,
    rate_limits: {
      five_hour:
        input.fiveHourWindow === null
          ? null
          : {
              utilization: input.fiveHour ?? 40,
              utilization_precise: input.fiveHour ?? 40,
              resets_at: input.fiveHourResetsAt ?? null,
            },
      seven_day: {
        utilization: 6,
        resets_at: '2026-12-29T13:00:00+00:00',
      },
      seven_day_opus: null,
      seven_day_sonnet: null,
      ...input.extra,
    },
  }
}

function fakeClaude(
  usages: readonly unknown[],
  options: {
    readonly openFails?: boolean
    readonly pingFails?: boolean
    readonly initialization?: unknown
  } = {}
): IClaudeCode & { readonly calls: string[] } {
  const calls: string[] = []
  const queue = [...usages]

  return {
    calls,
    open: () => {
      calls.push('open')
      if (options.openFails === true) {
        return Promise.reject(new Error('spawn claude ENOENT'))
      }
      const session: IClaudeCodeSession = {
        initialization: options.initialization ?? initialization,
        getUsage: () => {
          calls.push('getUsage')
          const next = queue.shift()
          return next === undefined
            ? Promise.reject(new Error('Claude Code exited'))
            : Promise.resolve(next)
        },
        ping: () => {
          calls.push('ping')
          return options.pingFails === true
            ? Promise.reject(new Error('Claude Code reply failed'))
            : Promise.resolve()
        },
        close: () => {
          calls.push('close')
        },
      }
      return Promise.resolve(session)
    },
  }
}
