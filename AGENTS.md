# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex) when working with code in this repository. It is the single source of project instructions — there is no `CLAUDE.md`; Claude Code reads this file directly.

## Local notes

If a `.dev/` directory exists, read `.dev/AGENTS.md` first: it holds the deployment details, open tasks and runbooks of this particular installation. `.dev/` is git-ignored and must stay that way. This repository is **public**: never put hostnames, IPs, credentials, server configuration or security findings about a live deployment into tracked files or commit messages.

## Commands

- `bun install` — install deps (uses `bun.lock`)
- `bun run dev` — `bun --watch src/server.ts` (auto-restart on edits)
- `bun run start` — run without watch; this is what the production systemd unit runs
- `bun test` — run all tests
- `bun test tests/auth.test.ts` — run a single file
- `bun test -t "rejects missing token"` — run a single test by name
- `./bin/github` — check git state and private data, run tests and typecheck, then push `master`; `--check` skips the push

TypeScript is bundler-mode with `noEmit: true` — `tsc` is not part of the build. Bun bundles the client transparently via the HTML imports in `server.ts`; there is no Vite/webpack/esbuild step.

## Runtime architecture

A single `Bun.serve` in `src/server.ts` is both the HTTP server and the WebSocket endpoint. Three things matter:

1. **HTML imports drive bundling.** `import index from "./client/index.html"` isn't a string — Bun treats it as an entry point, walks the linked `<script>` / `<link>` references, and serves a bundled response. To add a new page: create `<name>.html` + matching `.tsx`/`.css`, import the HTML in `server.ts`, and add a route entry.

2. **One PTY per WebSocket.** Each `/pty` upgrade allocates a `PtySession` via `createPtySession` in `src/pty-session.ts` (spawns `WEBTERM_SHELL` in `WEBTERM_CWD`). The WS handler holds the PTY plus an **idle timer** and a **max-session timer** in `ws.data`. Any inbound message resets idle; max fires once. On close all timers are cleared and the PTY is killed.

3. **Wire format is typed JSON.** All client→server and server→client traffic goes through `parseClientMessage` / `encodeServerMessage` in `src/protocol.ts`. Adding a message type means updating both the discriminated unions and the parser's narrowing checks — the parser is strict and unknown shapes return `null`, which the server reports as `{ type: "error" }` to the client.

The React client (`src/client/`) is a single page, no router. `App.tsx` owns connection state and gates render on token presence; `terminal-panel.tsx` owns the `WebSocket` lifecycle, heartbeat ping, terminal sizing via `ResizeObserver`, and the Ctrl/Cmd+K command palette. The terminal itself is `@wterm/react`'s `<Terminal/>` backed by `wterm.wasm`, served from `/wterm.wasm` straight out of `node_modules/@wterm/core/wasm/`.

## Auth model

The token never travels in a URL. `isValidToken(presented, expected)` (`src/auth.ts`) is the single rule: must equal `WEBTERM_TOKEN`, and the literal placeholder `"change-me"` is always rejected — even if `WEBTERM_TOKEN` is set to it, and an unset token rejects everything. Everything else wraps it:

- **`/pty`** — the upgrade is gated only on `Origin` (`isAllowedOrigin` + `WEBTERM_ALLOWED_ORIGINS`, 403 on mismatch). No PTY is spawned on `open()`; the client must send `{ type: "auth", token }` as its **first frame** within 5 s. Bad token, any other frame before auth, or the timeout → `{ type: "unauthorized" }` and `ws.close(4401, "unauthorized")`. A repeated `auth` after success is ignored.
- **`/api/templates`** — `isAuthorizedRequest`, i.e. `Authorization: Bearer <token>`.
- Every rejection logs `[auth] rejected reason=<origin|token|timeout|frame-before-auth> from=<ip> path=<…>`; **never log the token or the Authorization header**.
- The client keeps the token in `sessionStorage` (`webterm.token`); a `?token=` in the URL is still read once for old bookmarks and immediately stripped with `history.replaceState`.

`isAuthorized(url, …)` survives for its tests only — nothing calls it. Server startup warns when the token is unset or placeholder. The tests in `tests/auth.test.ts` lock this behavior; preserve it.

The threat model assumes localhost binding (`WEBTERM_HOST=127.0.0.1`) behind a reverse proxy, a private network (VPN) and a single shared token: a one-person tool. Session auth and sandboxed shells are deliberately not done. Anything broader (multi-user, public exposure) requires real session auth — don't paper over it with the existing token check.

## Design system

The reusable visual primitives now live in their own project, Kostra.css. webterm only keeps the CSS classes it actually renders (`.btn` with `--default/--outline/--ghost/--sm` variants, the dropdown surface via `.more-menu__popup`, `.input`/`.input--lg`, `.kbd`, `.dot`, `.status`). When adding new UI to webterm, prefer reusing those classes; when iterating on the visual system itself, do it in kostra and copy the result over.

## Session log → git history

**Git history is the activity log.** Treat `git log` the way previous sessions treated `ACTIVITY_LOG.md`: skim recent commits when picking up a task to ground yourself in current state. Commit messages carry the *why*, *what*, and *how it works now* — see the `git-activity` skill (`.claude/skills/git-activity/SKILL.md` for Claude Code, `.agents/skills/git-activity/SKILL.md` for Codex) for the format and rationale.

At the **end of a session** — after substantive changes — proactively suggest the wrap-up command — `/log-session` in Claude Code, the `source-command-log-session` skill in Codex. It stages the work, drafts a properly-shaped commit (terse subject + detailed body), and asks the user to confirm before committing. Do not commit silently mid-session, and don't pile multiple unrelated changes into one wrap-up commit; if a session touched two distinct concerns, propose two commits.

If the user declines, drop it — the suggestion is once per session, not nagging.

## Deploy

The app is meant to run as a systemd service (`bun run start`, no `--watch`) behind an HTTPS reverse proxy that forwards WebSocket upgrades for `/pty`. In production set `NODE_ENV=production` and `WEBTERM_ALLOWED_ORIGINS` to the public origin; without it every browser gets 403 on `/pty`.

Code changes go live only after a service restart, which **drops every active terminal session** — confirm with the user before restarting unless they've already authorized it for the current task.

For risk-free build verification without disturbing the live service, run a parallel instance on a different port: `WEBTERM_PORT=3099 WEBTERM_TOKEN=test bun src/server.ts`. The "Bundled page in Nms" log line confirms the HTML bundler succeeded.

## Other

- User-facing strings (command palette, status messages) are in Czech. Match this when adding new UI text.
- Env defaults live in `.env.example`; the server reads them at boot from `Bun.env`.
