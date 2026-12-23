import type {
  ConnectionCredential,
  RegisteredProvider,
} from '../../core/model.js'
import { claudeAgentIdentity, createClaudeAgentAdapter } from './adapter.js'
import { createClaudeCodeCli, type IClaudeCode } from './claude-code.js'

/**
 * The Claude Agent integration keeps its login inside Claude Code, so this
 * provider asks the installed Claude Code CLI for usage instead of using a
 * credential from the connection. Connections that hold their own API key or
 * OAuth token are not the Claude Code login and are not supported.
 */
export function createClaudeAgentRegistration(
  input: { readonly claude?: IClaudeCode; readonly now?: () => number } = {}
): RegisteredProvider {
  const claude = input.claude ?? createClaudeCodeCli()
  const adapter = createClaudeAgentAdapter(
    input.now === undefined ? {} : { now: input.now }
  )

  return {
    id: claudeAgentIdentity.id,
    integrationId: 'claude-agent',
    load: async ({ connection, signal }) => {
      let credential: ConnectionCredential | undefined
      try {
        credential = await connection.resolve()
      } catch {
        credential = undefined
      }
      if (credential !== undefined && credential.type !== 'external') {
        return {
          status: 'failure',
          provider: claudeAgentIdentity,
          failure: { code: 'unsupported-auth' },
        }
      }
      return adapter.load({ claude, signal })
    },
  }
}
