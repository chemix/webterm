import { useCallback, useEffect, useMemo, useState } from "react";
import { TerminalPanel } from "./terminal-panel";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "disconnected"
  | "unauthorized"
  | "error";

const TOKEN_KEY = "webterm.token";

/* Token držíme v sessionStorage — přežije reload a nové taby ne, takže
   zavřením prohlížeče zmizí. Starý localStorage klíč jednorázově přeneseme.
   `?token=` v URL ještě čteme kvůli starým záložkám, ale hned ho uklidíme
   z adresního řádku, aby nekončil v historii ani v access logu. */
function getInitialToken(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("token");
    if (fromQuery) {
      sessionStorage.setItem(TOKEN_KEY, fromQuery);
      params.delete("token");
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
      return fromQuery;
    }

    const fromSession = sessionStorage.getItem(TOKEN_KEY);
    if (fromSession) return fromSession;

    const legacy = localStorage.getItem(TOKEN_KEY);
    if (legacy) {
      sessionStorage.setItem(TOKEN_KEY, legacy);
      localStorage.removeItem(TOKEN_KEY);
      return legacy;
    }
  } catch {
    // Storage může být zakázané (private mode) — jedeme bez perzistence.
  }
  return "";
}

export function App() {
  const [token, setToken] = useState(getInitialToken);
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reconnectKey, setReconnectKey] = useState(0);

  useEffect(() => {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // Storage může být zakázané — token pak platí jen do reloadu.
    }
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

  /* Token v URL nikdy není — posílá se až prvním framem `auth` po otevření
     socketu, takže wsUrl nezávisí na tokenu. */
  const wsUrl = useMemo(() => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/pty`;
  }, []);

  const reconnect = useCallback(() => {
    setReconnectKey((k) => k + 1);
  }, []);

  const onSubmitToken = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const value = String(data.get("token") ?? "").trim();
      /* Bez resetu by nový token neprošel — status "unauthorized" má
         v renderu přednost před terminálem. */
      handleStatus("idle");
      setToken(value);
      reconnect();
    },
    [handleStatus, reconnect],
  );

  const statusLabel: Record<ConnectionStatus, string> = {
    idle: "Nečinné",
    connecting: "Připojuji…",
    connected: "Připojeno",
    disconnected: "Odpojeno",
    unauthorized: "Neautorizováno",
    error: "Chyba",
  };

  return (
    <div className="app">
      <main className="terminal-wrap">
        {!token ? (
          <form className="token-form" onSubmit={onSubmitToken}>
            <label htmlFor="token-input">Zadej WebTerm token pro připojení</label>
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
              Připojit
            </button>
            <p className="hint">
              Token se ukládá jen na dobu session prohlížeče — po jeho zavření
              ho zadáš znovu.
            </p>
          </form>
        ) : status === "unauthorized" ? (
          <div className="message">
            <h2>Neautorizováno</h2>
            <p>
              Server zadaný token odmítl. Zkontroluj <code>WEBTERM_TOKEN</code>{" "}
              na serveru, nebo zadej token znovu.
            </p>
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => setToken("")}
            >
              Změnit token
            </button>
          </div>
        ) : (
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
        )}
      </main>
    </div>
  );
}
