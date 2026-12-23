import type {
  DisplayOnlyAccountContext,
  ProviderFailure,
  ProviderIdentity,
  ProviderLoadResult,
  QuotaMeter,
} from '../../core/model.js'
import type { IClaudeCode, IClaudeCodeSession } from './claude-code.js'

export const claudeAgentIdentity: ProviderIdentity = {
  id: 'claude-agent',
  name: 'Claude',
}

const sessionTimeoutMs = 30_000

export interface IClaudeAgentAdapter {
  /** Resolves `undefined` when the login has no plan limits to show. */
  readonly load: (input: {
    readonly claude: IClaudeCode
    readonly signal: AbortSignal
  }) => Promise<ProviderLoadResult | undefined>
}

export function createClaudeAgentAdapter(
  input: { readonly now?: () => number } = {}
): IClaudeAgentAdapter {
  const now = input.now ?? Date.now

  return {
    load: async ({ claude, signal }) => {
      let session: IClaudeCodeSession
      try {
        session = await claude.open(
          AbortSignal.any([signal, AbortSignal.timeout(sessionTimeoutMs)])
        )
      } catch {
        return failed({ code: 'unavailable' })
      }

      try {
        const account = parseAccount(session.initialization)
        let usage = await readUsage(session)
        if (usage === undefined) {
          return failed({ code: 'invalid-response' }, account)
        }
        if (!usage.available) return undefined

        if (!isActive(usage.fiveHour, now())) {
          // Anthropic starts the five-hour window on the first message.
          try {
            await session.ping()
            usage = (await readUsage(session)) ?? usage
          } catch {
            // Show the idle window when the message cannot be sent.
          }
        }

        return {
          status: 'success',
          snapshot: {
            provider: claudeAgentIdentity,
            ...(account === undefined ? {} : { account }),
            meters: meters(usage, now()),
            periods: [],
          },
        }
      } catch {
        return failed({ code: 'unavailable' })
      } finally {
        session.close()
      }
    },
  }
}

interface IWindow {
  readonly utilization: number
  readonly resetsAt?: number
}

interface IUsage {
  readonly available: boolean
  readonly fiveHour?: IWindow
  readonly weekly?: IWindow
  readonly weeklyOpus?: IWindow
  readonly weeklySonnet?: IWindow
}

async function readUsage(
  session: IClaudeCodeSession
): Promise<IUsage | undefined> {
  return parseUsage(await session.getUsage())
}

function parseUsage(value: unknown): IUsage | undefined {
  if (!isRecord(value) || typeof value.rate_limits_available !== 'boolean') {
    return undefined
  }
  if (!value.rate_limits_available) return { available: false }
  if (!isRecord(value.rate_limits)) return undefined

  const limits = value.rate_limits
  const fiveHour = parseWindow(limits.five_hour)
  const weekly = parseWindow(limits.seven_day)
  const weeklyOpus = parseWindow(limits.seven_day_opus)
  const weeklySonnet = parseWindow(limits.seven_day_sonnet)
  if (
    fiveHour === null ||
    weekly === null ||
    weeklyOpus === null ||
    weeklySonnet === null
  ) {
    return undefined
  }
  return {
    available: true,
    ...(fiveHour === undefined ? {} : { fiveHour }),
    ...(weekly === undefined ? {} : { weekly }),
    ...(weeklyOpus === undefined ? {} : { weeklyOpus }),
    ...(weeklySonnet === undefined ? {} : { weeklySonnet }),
  }
}

/** Returns `undefined` for an absent window and `null` for a malformed one. */
function parseWindow(value: unknown): IWindow | undefined | null {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) return null
  const { utilization, resets_at: resetsAt } = value
  if (utilization === null) return undefined
  if (
    typeof utilization !== 'number' ||
    !Number.isFinite(utilization) ||
    utilization < 0
  ) {
    return null
  }
  if (resetsAt === null || resetsAt === undefined) return { utilization }
  const time = typeof resetsAt === 'string' ? Date.parse(resetsAt) : Number.NaN
  if (!Number.isFinite(time)) return null
  return { utilization, resetsAt: time }
}

function isActive(window: IWindow | undefined, now: number): boolean {
  return window?.resetsAt !== undefined && window.resetsAt > now
}

function meters(usage: IUsage, now: number): QuotaMeter[] {
  return [
    usage.fiveHour === undefined
      ? { kind: 'unavailable', label: '5h limit', resetUnknown: true }
      : meter('5h limit', usage.fiveHour, now),
    usage.weekly === undefined
      ? { kind: 'unavailable', label: 'Weekly', resetUnknown: true }
      : meter('Weekly', usage.weekly, now),
    ...(usage.weeklyOpus === undefined
      ? []
      : [meter('Opus', usage.weeklyOpus, now)]),
    ...(usage.weeklySonnet === undefined
      ? []
      : [meter('Sonnet', usage.weeklySonnet, now)]),
  ]
}

function meter(label: string, window: IWindow, now: number): QuotaMeter {
  // A window whose reset has passed holds no usage until a new one starts.
  if (window.resetsAt !== undefined && window.resetsAt <= now) {
    return { kind: 'fraction-used', label, used: 0, total: 100 }
  }
  return {
    kind: 'fraction-used',
    label,
    used: Math.min(window.utilization, 100),
    total: 100,
    ...(window.resetsAt === undefined
      ? {}
      : { resetAt: new Date(window.resetsAt).toISOString() }),
  }
}

function parseAccount(value: unknown): DisplayOnlyAccountContext | undefined {
  if (!isRecord(value) || !isRecord(value.account)) return undefined
  const { email, subscriptionType } = value.account
  if (typeof email !== 'string' || email.length === 0) return undefined
  return {
    identity: email,
    ...(typeof subscriptionType === 'string' && subscriptionType.length > 0
      ? { planOrOrganization: planName(subscriptionType) }
      : {}),
  }
}

/** Claude Code reports either `team` or a display name like `Claude Team`. */
function planName(subscriptionType: string): string {
  if (subscriptionType.startsWith('Claude ')) return subscriptionType
  return `Claude ${subscriptionType.charAt(0).toUpperCase()}${subscriptionType.slice(1)}`
}

function failed(
  failure: ProviderFailure,
  account?: DisplayOnlyAccountContext
): ProviderLoadResult {
  return {
    status: 'failure',
    provider: claudeAgentIdentity,
    failure,
    ...(account === undefined ? {} : { account }),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
