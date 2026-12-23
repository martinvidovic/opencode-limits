export interface ProviderIdentity {
  readonly id: string
  readonly name: string
}

export interface DisplayOnlyAccountContext {
  readonly identity: string
  readonly planOrOrganization?: string
}

export type QuotaMeter =
  | {
      readonly kind: 'fraction-used'
      readonly label: string
      readonly used: number
      readonly total: number
      readonly resetAt?: string
      readonly resetDateOnly?: boolean
    }
  | {
      readonly kind: 'bounded-amount'
      readonly label: string
      readonly used: number
      readonly total: number
      readonly unit: string
      readonly resetAt?: string
      readonly resetDateOnly?: boolean
    }
  | {
      readonly kind: 'remaining-balance'
      readonly label: string
      readonly remaining: number
      readonly unit: string
      readonly resetAt?: string
      readonly resetDateOnly?: boolean
    }
  | {
      readonly kind: 'unlimited'
      readonly label: string
      readonly resetAt?: string
      readonly resetDateOnly?: boolean
    }
  | {
      readonly kind: 'unavailable'
      readonly label: string
      readonly resetAt?: string
      readonly resetDateOnly?: boolean
      readonly resetUnknown?: boolean
    }

export interface PeriodSummary {
  readonly label: string
  readonly values: readonly {
    readonly label: string
    readonly value: number
    readonly unit: string
  }[]
}

export interface UsageSnapshot {
  readonly provider: ProviderIdentity
  readonly account?: DisplayOnlyAccountContext
  readonly meters: readonly QuotaMeter[]
  readonly periods: readonly PeriodSummary[]
}

export const providerFailureCodes = [
  'unsupported-auth',
  'reauthentication-required',
  'permission-denied',
  'rate-limited',
  'network',
  'invalid-response',
  'unavailable',
] as const

export type ProviderFailureCode = (typeof providerFailureCodes)[number]

export const quotaMeterKinds = [
  'fraction-used',
  'bounded-amount',
  'remaining-balance',
  'unlimited',
  'unavailable',
] as const satisfies readonly QuotaMeter['kind'][]

export interface ProviderFailure {
  readonly code: ProviderFailureCode
  readonly retryAt?: string
}

export type ProviderLoadResult =
  | { readonly status: 'success'; readonly snapshot: UsageSnapshot }
  | {
      readonly status: 'failure'
      readonly provider: ProviderIdentity
      readonly failure: ProviderFailure
      readonly account?: DisplayOnlyAccountContext
    }

export interface LimitsView {
  readonly providers: readonly ProviderLoadResult[]
}

export type ConnectionCredential =
  | {
      readonly type: 'oauth'
      readonly methodID?: string
      readonly access: string
      readonly refresh: string
      readonly expires: number
      readonly metadata?: Readonly<Record<string, unknown>>
    }
  | {
      readonly type: 'key'
      readonly key: string
      readonly metadata?: Readonly<Record<string, unknown>>
    }
  | {
      /** A login that stays inside another tool, such as Claude Code. */
      readonly type: 'external'
      readonly methodID?: string
    }

export interface ActiveConnection {
  readonly resolve: () => Promise<ConnectionCredential | undefined>
}

export interface IntegrationConnections {
  readonly active: (
    integrationId: string
  ) => Promise<ActiveConnection | undefined>
}

export type CredentialReadResult<Credential> =
  | { readonly status: 'success'; readonly credential: Credential }
  | {
      readonly status: 'failure'
      readonly failure: ProviderFailure
      readonly account?: DisplayOnlyAccountContext
    }

export interface CredentialReader<Credential> {
  readonly read: (input: {
    readonly connection: ActiveConnection
    readonly signal: AbortSignal
  }) => Promise<CredentialReadResult<Credential>>
}

export type SafeRequestResult =
  | {
      readonly status: 'response'
      readonly statusCode: number
      readonly json: unknown
      readonly retryAt?: string
    }
  | { readonly status: 'network' }

export interface SafeRequester {
  readonly requestJson: (input: {
    readonly path: string
    readonly headers: Readonly<Record<string, string>>
    readonly signal: AbortSignal
  }) => Promise<SafeRequestResult>
}

export interface ProviderAdapter<Credential> {
  readonly load: (input: {
    readonly credential: Credential
    readonly requester: SafeRequester
    readonly signal: AbortSignal
  }) => Promise<ProviderLoadResult>
}

export interface RegisteredProvider {
  readonly id: string
  readonly integrationId: string
  /** Resolves `undefined` when the connection has no usage limits to show. */
  readonly load: (input: {
    readonly connection: ActiveConnection
    readonly signal: AbortSignal
  }) => Promise<ProviderLoadResult | undefined>
}

export type LoadLimits = (input: {
  readonly signal: AbortSignal
}) => Promise<LimitsView>
