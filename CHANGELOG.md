# Changelog

Notable changes to opencode-limits are recorded here. This project follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic
Versioning.

## [Unreleased]

### Added

- Show Claude five-hour and weekly plan limits for the `claude-agent`
  integration. The server asks the installed Claude Code CLI for usage, so the
  Claude login never leaves Claude Code. When no five-hour window is running,
  `/limits` starts one with a single short Claude Haiku message. A Claude Code
  login without plan limits is omitted; Claude Agent connections with an API
  key or OAuth token report `unsupported-auth` without starting Claude Code.
  Relies on Claude Code's experimental usage control, which may change between
  Claude Code releases.

### Fixed

- Round Copilot request amounts to at most two decimals instead of showing
  float noise such as `1490.7000000000007 / 10000 used`.
- Center the `/limits` popup vertically. OpenCode places dialogs a quarter of
  the way down by default, so a popup with several providers ran off the
  bottom of the screen.
- Show usage limits on the first `/limits` in a directory OpenCode 2.5+ hasn't
  loaded yet. The CLI plugin now retries `rpc.unavailable` for up to about 2
  seconds while the server plugin registers its RPC, instead of reporting it as
  not loaded. Other RPC failures are still reported immediately.

### Changed

- Support OpenCode v2 only: the `0.1.x` releases for OpenCode v1 are deprecated
  on npm and unsupported. As a prerelease exception, npm `latest` points to
  `0.2.0-rc.1` so unversioned installs resolve to the v2 line until `0.2.0`
  stable.

## [0.2.0-rc.1] - 2026-10-10

### Fixed

- Derive OpenCode Zen month-to-date usage from daily buckets instead of the
  Console API's broken `since` filter. On UTC day 31, the all-history response
  remains subject to the safe requester's existing size and timeout bounds.

### Changed

- **Breaking:** target OpenCode v2 only. The package now exports a v2 server
  plugin (`.`), CLI plugin (`./tui`), and RPC contract (`./rpc`); the v1
  `server()`/`tui()` implementation is removed. Configure it under `plugins`,
  with options in the object form.
- Resolve Codex credentials from the active OpenAI integration connection on
  the server, accepting only ChatGPT OAuth logins (`chatgpt-browser` or
  `chatgpt-headless`); any other method reports `unsupported-auth` before a
  request. The CLI receives only displayable results over the
  `opencode-limits` RPC, and `showAccountContext: false` removes account
  context before it leaves the server.
- Restore the OpenCode Zen Usage Snapshot from the active OpenCode Console
  connection and its selected organization. OpenCode owns token refresh and
  storage; the v1 account-table reader and its direct token writes are removed.
  Custom Console servers and service-account keys report `unsupported-auth`.
- Restore the GitHub Copilot Usage Snapshot from the active GitHub.com Copilot
  connection's GitHub OAuth token. GitHub Enterprise and `GITHUB_TOKEN`
  environment connections report `unsupported-auth`; the v1 `auth.json` reader
  is removed.
- Support OpenCode `>=2.0.18 <3`, tested with `2.0.18`. Installation,
  configuration, account, and unsupported-connection documentation and the
  release smoke test now describe OpenCode v2.

## [0.1.1-rc.1] - 2026-09-16

### Fixed

- Correct the OpenCode Zen micro-cent conversion, which displayed every usage
  cost ten times too high — $28.70 where the Zen Console reported $2.87.
- Pad period columns so the `|` dividers align across a provider's period rows
  when cell widths differ, such as OpenCode Zen's Today and calendar-month rows.

## [0.1.0] - 2026-08-17

### Added

- Native `/limits` popup support for connected Codex, OpenCode Zen, and GitHub
  Copilot accounts.
- A global `showAccountContext` privacy option for hiding Display-only Account
  Context from the popup.
- Provider Adapter contribution guidance and a structured public proposal form.

### Fixed

- Accept compatible Codex quota windows when optional duration or reset metadata
  is absent, including null or missing primary/secondary windows.
- Match OpenCode Zen's account database, token refresh, organization, and usage
  request behavior.
- Accept GitHub Copilot credentials when either access or refresh tokens are
  present, ignoring zero expiry values that previously forced reconnect.
- Load Copilot `quota_snapshots` with GitHub API headers and render plan,
  premium, and chat rows.
- Match `/status-codex` presentation for Codex, OpenCode Zen, and Copilot:
  compact Account lines, progress bars with padded percent left, blank lines
  between reset windows, date-only resets, and Zen Today/Month period rows.

## [0.1.0-rc.2] - 2026-08-08

### Fixed

- Accept compatible Codex quota windows when optional duration or reset metadata
  is absent, including null or missing primary/secondary windows.
- Match OpenCode Zen's account database, token refresh, organization, and usage
  request behavior.
- Accept GitHub Copilot credentials when either access or refresh tokens are
  present, ignoring zero expiry values that previously forced reconnect.
- Load Copilot `quota_snapshots` with GitHub API headers and render plan,
  premium, and chat rows.
- Match `/status-codex` presentation for Codex, OpenCode Zen, and Copilot:
  compact Account lines, progress bars with padded percent left, blank lines
  between reset windows, date-only resets, and Zen Today/Month period rows.

## [0.1.0-rc.1] - 2026-07-25

### Added

- Native `/limits` popup support for connected Codex, OpenCode Zen, and GitHub
  Copilot accounts.
- A global `showAccountContext` privacy option for hiding Display-only Account
  Context from the popup.
- Provider Adapter contribution guidance and a structured public proposal form.
