import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'

import { describe, expect, it } from 'vitest'

import {
  claudeCodeArgs,
  createClaudeCodeCli,
  type IClaudeCodeProcess,
} from '../../src/providers/claude-agent/claude-code.js'

describe('Claude Code CLI', () => {
  it('spawns an isolated Haiku session and answers control requests and messages', async () => {
    const child = fakeProcess((message, reply) => {
      if (message.type === 'control_request') {
        const { subtype } = message.request as { subtype: string }
        reply({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: message.request_id,
            response:
              subtype === 'initialize'
                ? { account: { email: 'account@example.test' } }
                : { rate_limits_available: false },
          },
        })
      } else if (message.type === 'user') {
        reply({ type: 'assistant' })
        reply({ type: 'result', subtype: 'success', is_error: false })
      }
    })
    const spawned: { args: readonly string[]; cwd: string }[] = []
    const claude = createClaudeCodeCli({
      spawn: (args, options) => {
        spawned.push({ args, cwd: options.cwd })
        return child.process
      },
    })

    const session = await claude.open(new AbortController().signal)
    await expect(session.getUsage()).resolves.toEqual({
      rate_limits_available: false,
    })
    await expect(session.ping()).resolves.toBeUndefined()
    session.close()

    expect(spawned).toEqual([{ args: claudeCodeArgs, cwd: tmpdir() }])
    expect(claudeCodeArgs).toEqual(
      expect.arrayContaining(['--model', 'haiku', '--no-session-persistence'])
    )
    expect(session.initialization).toEqual({
      account: { email: 'account@example.test' },
    })
    expect(child.received.map((message) => message.type)).toEqual([
      'control_request',
      'control_request',
      'user',
    ])
    expect(child.killed).toBe(true)
  })

  it('rejects failed control requests and failed replies', async () => {
    const child = fakeProcess((message, reply) => {
      if (message.type === 'control_request') {
        const { subtype } = message.request as { subtype: string }
        reply({
          type: 'control_response',
          response: {
            subtype: subtype === 'initialize' ? 'success' : 'error',
            request_id: message.request_id,
            error: 'error-canary',
          },
        })
      } else {
        reply({ type: 'result', subtype: 'error', is_error: true })
      }
    })
    const session = await createClaudeCodeCli({
      spawn: () => child.process,
    }).open(new AbortController().signal)

    await expect(session.getUsage()).rejects.toThrow(
      'Claude Code control request failed'
    )
    await expect(session.ping()).rejects.toThrow('Claude Code reply failed')
    session.close()
  })

  it('stops Claude Code when the load is aborted', async () => {
    const controller = new AbortController()
    const child = fakeProcess((message, reply) => {
      const { subtype } = message.request as { subtype: string }
      if (subtype === 'initialize') {
        reply({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: message.request_id,
            response: {},
          },
        })
      }
    })
    const session = await createClaudeCodeCli({
      spawn: () => child.process,
    }).open(controller.signal)

    const pending = session.getUsage()
    controller.abort(new Error('aborted'))

    await expect(pending).rejects.toThrow('aborted')
    expect(child.killed).toBe(true)
  })

  it('fails to open when Claude Code cannot start', async () => {
    const child = fakeProcess(() => undefined)
    const claude = createClaudeCodeCli({ spawn: () => child.process })

    const opening = claude.open(new AbortController().signal)
    child.emit('error', new Error('spawn claude ENOENT'))

    await expect(opening).rejects.toThrow('spawn claude ENOENT')
    expect(child.killed).toBe(true)
  })
})

type Message = Record<string, unknown>

function fakeProcess(
  respond: (message: Message, reply: (message: Message) => void) => void
): {
  readonly process: IClaudeCodeProcess
  readonly received: Message[]
  readonly killed: boolean
  readonly emit: (event: 'error' | 'exit', error?: unknown) => void
} {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const events = new EventEmitter()
  const received: Message[] = []
  let isKilled = false

  createInterface({ input: stdin }).on('line', (line) => {
    const message = JSON.parse(line) as Message
    received.push(message)
    respond(message, (reply) => stdout.write(`${JSON.stringify(reply)}\n`))
  })

  return {
    process: {
      stdin,
      stdout,
      kill: () => {
        isKilled = true
      },
      on: (event, listener) => {
        events.on(event, listener)
      },
    },
    received,
    get killed() {
      return isKilled
    },
    emit: (event, error) => {
      events.emit(event, error)
    },
  }
}
