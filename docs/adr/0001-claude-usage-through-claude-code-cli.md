# 0001: Read Claude usage through the Claude Code CLI

Status: Accepted (2026-12-23)

## Context

OpenCode's `claude-agent` integration runs the user's installed Claude Code.
Its connection is `{ type: "external", methodID: "claude-login" }`; the login
stays in Claude Code, so `integration.connection.resolve()` returns nothing a
Provider Adapter could use. Claude Code's own usage endpoint needs that login,
and reading Claude Code's credential store is out of bounds.

OpenCode 2.3+ attaches Claude's `rate_limit_info` to step metadata, but only
after a Claude turn, so `/limits` could show at best stale values. Claude
Code's stream-JSON protocol has a `get_usage` control request that returns the
live plan windows, made with Claude Code's own login. It is marked
experimental.

Anthropic starts a five-hour window on the first message, not on a usage read.

## Decision

The provider runs only for the external `claude-login` connection; a
`claude-agent` connection that resolves to an API key or OAuth token reports
`unsupported-auth`, because Claude Code's login may belong to another account.
The Claude Provider Adapter spawns `claude -p` in stream-JSON mode, sends
`initialize` and `get_usage`, and normalizes the five-hour, weekly, and
model-scoped weekly windows. When no five-hour window is running, it sends one
short Claude Haiku message and reads usage again, so `/limits` starts the
window. Logins without plan limits resolve to no result instead of a failure.

The process runs from the OS temporary directory with hooks, tools, MCP
servers, slash commands, and session persistence disabled, under a 30-second
bound tied to the load's cancellation. Only the account email and plan from
`initialize` are kept, as Display-only Account Context.

## Consequences

- No credential passes through opencode-limits; the adapter does not use the
  `SafeRequester`, and `RegisteredProvider.load` may resolve `undefined`.
- Opening `/limits` with no running window uses a small amount of the plan.
- `get_usage` may change in any Claude Code release; a malformed reply maps to
  `invalid-response`.
- The adapter uses the `claude` on the server's `PATH` and the default Claude
  config directory. Claude Agent's `settings.configDir` is not followed.
