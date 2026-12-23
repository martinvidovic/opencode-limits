import { spawn as spawnProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'

/**
 * A short-lived Claude Code process driven over its stream-JSON protocol.
 * Claude Code authenticates with its own login, so no credential passes
 * through this plugin.
 */
export interface IClaudeCodeSession {
  /** The `initialize` control response, including the logged-in account. */
  readonly initialization: unknown
  /** The experimental `get_usage` control response. */
  readonly getUsage: () => Promise<unknown>
  /** Sends one short message; Anthropic starts an idle five-hour window on it. */
  readonly ping: () => Promise<void>
  readonly close: () => void
}

export interface IClaudeCode {
  readonly open: (signal: AbortSignal) => Promise<IClaudeCodeSession>
}

export interface IClaudeCodeProcess {
  readonly stdin: Writable
  readonly stdout: Readable
  readonly kill: () => void
  readonly on: (
    event: 'error' | 'exit',
    listener: (error?: unknown) => void
  ) => void
}

export type SpawnClaudeCode = (
  args: readonly string[],
  options: { readonly cwd: string }
) => IClaudeCodeProcess

export const claudeCodeArgs = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--model',
  'haiku',
  '--tools',
  '',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--settings',
  JSON.stringify({ disableAllHooks: true }),
] as const

const pingMessage = 'Reply with just: ok'

export function createClaudeCodeCli(
  input: { readonly spawn?: SpawnClaudeCode } = {}
): IClaudeCode {
  const spawn =
    input.spawn ??
    ((args, options) =>
      spawnProcess('claude', args, {
        cwd: options.cwd,
        stdio: ['pipe', 'pipe', 'ignore'],
      }))

  return {
    open: async (signal) => {
      // A neutral directory keeps project settings and CLAUDE.md out of the run.
      const child = spawn(claudeCodeArgs, { cwd: tmpdir() })
      const session = createSession(child, signal)
      try {
        const initialization = await session.control({ subtype: 'initialize' })
        return {
          initialization,
          getUsage: () => session.control({ subtype: 'get_usage' }),
          ping: () => session.prompt(pingMessage),
          close: session.close,
        }
      } catch (error) {
        session.close()
        throw error
      }
    },
  }
}

interface IPending {
  readonly resolve: (value: unknown) => void
  readonly reject: (error: unknown) => void
}

interface IStreamSession {
  readonly control: (request: { readonly subtype: string }) => Promise<unknown>
  readonly prompt: (text: string) => Promise<void>
  readonly close: () => void
}

function createSession(
  child: IClaudeCodeProcess,
  signal: AbortSignal
): IStreamSession {
  const controls = new Map<string, IPending>()
  let result: IPending | undefined
  let nextId = 0
  let isClosed = false

  const fail = (error: unknown): void => {
    for (const pending of controls.values()) pending.reject(error)
    controls.clear()
    result?.reject(error)
    result = undefined
  }
  const onAbort = (): void => {
    fail(signal.reason)
    close()
  }
  function close(): void {
    if (isClosed) return
    isClosed = true
    signal.removeEventListener('abort', onAbort)
    fail(new Error('Claude Code session closed'))
    child.stdin.end()
    child.kill()
  }
  const send = (message: unknown, pending: IPending): void => {
    if (isClosed) {
      pending.reject(new Error('Claude Code session closed'))
      return
    }
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }
  const settleControl = (response: Record<string, unknown>): void => {
    const id = response.request_id
    const pending = typeof id === 'string' ? controls.get(id) : undefined
    if (pending === undefined) return
    controls.delete(id as string)
    if (response.subtype === 'success') pending.resolve(response.response)
    else pending.reject(new Error('Claude Code control request failed'))
  }
  const settleResult = (isError: boolean): void => {
    const pending = result
    result = undefined
    if (isError) pending?.reject(new Error('Claude Code reply failed'))
    else pending?.resolve(undefined)
  }

  child.on('error', (error) => fail(error ?? new Error('Claude Code failed')))
  child.on('exit', () => fail(new Error('Claude Code exited')))
  child.stdin.on('error', fail)
  if (signal.aborted) onAbort()
  else signal.addEventListener('abort', onAbort, { once: true })

  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = parseLine(line)
    if (message?.type === 'control_response' && isRecord(message.response)) {
      settleControl(message.response)
    } else if (message?.type === 'result') {
      settleResult(message.is_error === true)
    }
  })

  return {
    close,
    control: (request) =>
      new Promise<unknown>((resolve, reject) => {
        nextId += 1
        const id = `limits-${nextId}`
        const pending = { resolve, reject }
        controls.set(id, pending)
        send({ type: 'control_request', request_id: id, request }, pending)
      }),
    prompt: (text) =>
      new Promise<void>((resolve, reject) => {
        const pending = { resolve: () => resolve(), reject }
        result = pending
        send(
          {
            type: 'user',
            message: { role: 'user', content: text },
            parent_tool_use_id: null,
            session_id: '',
          },
          pending
        )
      }),
  }
}

function parseLine(line: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(line) as unknown
    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
