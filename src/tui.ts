import type { Plugin } from '@opencode/plugin/tui'

import { renderLimits } from './presentation/render-limits.js'
import { isLimitsRpcOutput, limitsRpc } from './rpc.js'

const title = 'Usage limits'
const invalidConfigurationMessage =
  'Invalid opencode-limits configuration. showAccountContext must be a boolean.'
const unavailableMessage =
  'Usage limits are unavailable. Check that the opencode-limits server plugin is loaded, then run /limits again.'
const registrationRetryBudgetMs = 2000
const registrationRetryInitialDelayMs = 50
const registrationRetryMaxDelayMs = 400

const plugin: Plugin.Definition = {
  id: 'opencode-limits',
  setup: (context) => {
    const lifecycle = new AbortController()
    // Keymap layers belong to a rendered component, so claim an empty app slot.
    const releaseSlot = context.ui.slot({
      append: 'app',
      render: () => {
        registerLimitsCommand(context, lifecycle.signal)
        return null
      },
    })

    return () => {
      lifecycle.abort()
      releaseSlot()
    }
  },
}

export default plugin

function registerLimitsCommand(
  context: Parameters<Plugin.Definition['setup']>[0],
  signal: AbortSignal
): void {
  context.keymap.layer(() => ({
    mode: 'global',
    commands: [
      {
        id: 'opencode-limits.open',
        title,
        description: 'Show usage limits for connected providers',
        group: 'Plugin',
        palette: true,
        slash: { name: 'limits' },
        run: async () => {
          let message: string
          try {
            const output = await loadWhenRegistered(
              () => context.client.rpc(limitsRpc).load({}, { signal }),
              signal
            )
            message = renderOutput(output)
          } catch {
            message = unavailableMessage
          }
          if (signal.aborted) return

          // The alert settles when the user closes it; nothing waits on that.
          context.ui.dialog.alert({ title, message }).catch(() => undefined)
          // Opening the alert resets its options, so center it afterwards; a
          // tall popup otherwise starts a quarter down and runs off the screen.
          context.ui.dialog.set({ centered: true })
        },
      },
    ],
  }))
}

// OpenCode 2.5+ answers requests for a new location before its plugins have
// registered their RPCs, so the first calls can fail with rpc.unavailable.
async function loadWhenRegistered(
  load: () => Promise<unknown>,
  signal: AbortSignal
): Promise<unknown> {
  const deadline = Date.now() + registrationRetryBudgetMs
  let delay = registrationRetryInitialDelayMs
  for (;;) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await load()
    } catch (error) {
      if (!isUnavailableRpcError(error) || Date.now() >= deadline) throw error
    }
    // eslint-disable-next-line no-await-in-loop
    await sleep(Math.min(delay, deadline - Date.now()), signal)
    delay = Math.min(delay * 2, registrationRetryMaxDelayMs)
  }
}

function isUnavailableRpcError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'rpc.unavailable'
  )
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    function abort(): void {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

function renderOutput(output: unknown): string {
  if (!isLimitsRpcOutput(output)) return unavailableMessage
  if (output.status === 'invalid-configuration') {
    return invalidConfigurationMessage
  }
  return renderLimits(output.view)
}
