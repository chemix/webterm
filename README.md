# webterm

A terminal in the browser for one person. A single [Bun](https://bun.sh) server
serves a React client and connects each WebSocket to a real shell on the host.
The user interface is in Czech.

> [!WARNING]
> Anyone who has the token gets a shell with the rights of the user running the
> server. There are no user accounts and no sandbox. Keep webterm on localhost
> or a private network (VPN) behind HTTPS; do not expose it to the internet.

## Features

- Real PTY sessions with resize, colours and UTF-8, rendered by
  [`@wterm/react`](https://www.npmjs.com/package/@wterm/react) (WebAssembly)
- Command palette (Ctrl/Cmd+K) with fuzzy search over your command templates
- Template editor in the UI, stored in SQLite
- Idle timeout, maximum session length and a cap on concurrent sessions
- Light and dark mode

A session ends when its connection closes; reconnecting starts a new shell.

## Quick start

Requires Bun 1.4 or newer.

```bash
bun install
cp .env.example .env
```

Edit `.env`:

- `WEBTERM_TOKEN`: a long random value, e.g. from `openssl rand -hex 32`.
  The placeholder `change-me` is always rejected.
- `WEBTERM_CWD`: an existing directory where shells start.

```bash
bun run dev
```

Open <http://127.0.0.1:3030> and enter the token.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `WEBTERM_TOKEN` | none | Shared access token; without it every login is rejected |
| `WEBTERM_ALLOWED_ORIGINS` | placeholder | Comma-separated origins allowed to open a terminal |
| `WEBTERM_HOST` | `127.0.0.1` | Listen address |
| `WEBTERM_PORT` | `3030` | Listen port |
| `WEBTERM_SHELL` | `/bin/bash` | Shell to run |
| `WEBTERM_CWD` | server's working directory | Where shells start |
| `WEBTERM_IDLE_TIMEOUT_SECONDS` | `900` | Close after this long with no input and no output |
| `WEBTERM_MAX_SESSION_SECONDS` | `3600` | Hard limit on session length |
| `WEBTERM_MAX_SESSIONS` | `5` | Maximum concurrent sessions |
| `WEBTERM_DB_PATH` | `./webterm.sqlite` | Templates database |
| `NODE_ENV` | none | Set to `production` on a server |

## Production

Run `bun run start` under a process manager such as systemd, behind an HTTPS
reverse proxy. Set `NODE_ENV=production` and `WEBTERM_ALLOWED_ORIGINS` to your
public origin (for example `https://webterm.example.com`); otherwise `/pty`
answers 403. The proxy must forward WebSocket upgrades. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3030;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

Rate-limit `/pty` at the proxy. Restarting the server closes all open terminals.

## Security model

- The browser sends the token in the first WebSocket message, or in the
  `Authorization` header for the templates API, never in a URL.
- `/pty` accepts only allowed origins, and no shell starts before the token is
  verified.
- Shells get an allowlisted environment, so `WEBTERM_*` variables do not reach
  them.
- Rejected attempts are logged with reason and IP address, without the token.

## Development

```bash
bun test
bun run typecheck
```

Bun bundles the client itself; there is no separate build step. Architecture
notes are in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)
