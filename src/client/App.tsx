import { useCallback, useEffect, useMemo, useState } from "react";
import { TerminalPanel } from "./terminal-panel";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "disconnected"
  | "unauthorized"
  | "error";

function getInitialToken(): string {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get("token");
  if (fromQuery) return fromQuery;
  return localStorage.getItem("webterm.token") ?? "";
}

export function App() {
  const [token, setToken] = useState(getInitialToken);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reconnectKey, setReconnectKey] = useState(0);

  useEffect(() => {
    if (token) localStorage.setItem("webterm.token", token);
  }, [token]);

  const handleStatus = useCallback(
    (next: ConnectionStatus, message?: string) => {
      setStatus(next);
      setErrorMessage(message ?? null);
    },
    [],
  );

  const handleReady = useCallback(
    (_info: { cols: number; rows: number; cwd: string }) => {
      // Ready payload is kept for the terminal handshake; no footer metadata is rendered.
    },
    [],
  );

  const wsUrl = useMemo(() => {
    if (!token) return null;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const u = new URL(`${proto}//${window.location.host}/pty`);
    u.searchParams.set("token", token);
    return u.toString();
  }, [token]);

  const reconnect = useCallback(() => {
    setReconnectKey((k) => k + 1);
  }, []);

  const onSubmitToken = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const value = String(data.get("token") ?? "").trim();
      setToken(value);
      reconnect();
    },
    [reconnect],
  );

  const statusLabel: Record<ConnectionStatus, string> = {
    idle: "Idle",
    connecting: "Connecting…",
    connected: "Connected",
    disconnected: "Disconnected",
    unauthorized: "Unauthorized",
    error: "Error",
  };

  return (
    <div className="app">
      <main className="terminal-wrap">
        {!token ? (
          <form className="token-form" onSubmit={onSubmitToken}>
            <label htmlFor="token-input">Enter WebTerm token to connect</label>
            <input
              id="token-input"
              name="token"
              type="password"
              placeholder="WEBTERM_TOKEN"
              autoComplete="off"
              autoFocus
              className="input input--lg"
            />
            <button type="submit" className="btn btn--default">
              Connect
            </button>
            <p className="hint">
              Token is stored in localStorage. Append <code>?token=…</code> to
              the URL to seed it from a query parameter.
            </p>
          </form>
        ) : status === "unauthorized" ? (
          <div className="message">
            <h2>Unauthorized</h2>
            <p>
              The server rejected the provided token. Update{" "}
              <code>WEBTERM_TOKEN</code> on the server or replace your token
              below.
            </p>
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => setToken("")}
            >
              Change token
            </button>
          </div>
        ) : (
          wsUrl && (
            <TerminalPanel
              key={reconnectKey}
              wsUrl={wsUrl}
              token={token}
              onStatus={handleStatus}
              onReady={handleReady}
              status={status}
              statusLabel={statusLabel[status]}
              errorMessage={errorMessage}
              onReconnect={reconnect}
              canReconnect={Boolean(token) && status !== "connecting"}
            />
          )
        )}
      </main>
    </div>
  );
}
