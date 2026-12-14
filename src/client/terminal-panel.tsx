import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import type { ConnectionStatus } from "./App";
import type { Template } from "../template-types";
import { TemplatesModal } from "./templates-modal";
/* Verze balíčku, ze kterého wasm pochází — server ho servíruje s
   `Cache-Control: immutable`, takže upgrade @wterm/core musí změnit URL,
   jinak by prohlížeč držel starý binárku. Relativní cesta schválně:
   @wterm/core svůj package.json v "exports" nemá. */
import { version as wtermCoreVersion } from "../../node_modules/@wterm/core/package.json";

const wasmUrl = `/wterm.wasm?v=${wtermCoreVersion}`;

type ClientMessage =
  | { type: "auth"; token: string }
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "ping" };

type ServerMessage =
  | { type: "output"; data: string }
  | { type: "ready"; cols: number; rows: number; cwd: string }
  | { type: "error"; message: string }
  | { type: "exit"; code: number | null; signal: string | null }
  | { type: "unauthorized" }
  | { type: "pong" };

/* Serverové hlášky chodí anglicky (jsou i v logu), UI je česky. */
const SERVER_ERROR_CS: Record<string, string> = {
  "Too many sessions": "Příliš mnoho otevřených relací",
  "Output buffer overflow": "Výstup terminálu přetekl, relace ukončena",
  "Shell failed to start": "Shell se nepodařilo spustit",
  "Idle timeout": "Relace ukončena kvůli nečinnosti",
  "Maximum session length reached": "Dosažena maximální délka relace",
  "Invalid message": "Neplatná zpráva",
};

function fuzzyScore(template: Template, query: string): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return 1;

  const haystack = [
    template.label,
    template.category,
    template.description,
    template.command,
    template.example,
    ...template.tags,
  ].join(" ").toLowerCase();

  if (haystack.includes(normalized)) return 200 + normalized.length;

  let score = 0;
  let cursor = 0;
  for (const char of normalized) {
    const index = haystack.indexOf(char, cursor);
    if (index === -1) return 0;
    score += Math.max(1, 20 - (index - cursor));
    cursor = index + 1;
  }

  return score;
}

export type TerminalPanelProps = {
  wsUrl: string;
  token: string;
  onStatus: (status: ConnectionStatus, message?: string) => void;
  onReady: (info: { cols: number; rows: number; cwd: string }) => void;
  status: ConnectionStatus;
  statusLabel: string;
  errorMessage: string | null;
  onReconnect: () => void;
  canReconnect: boolean;
};

export function TerminalPanel({
  wsUrl,
  token,
  onStatus,
  onReady,
  status,
  statusLabel,
  errorMessage,
  onReconnect,
  canReconnect,
}: TerminalPanelProps) {
  const term = useTerminal();
  const wsRef = useRef<WebSocket | null>(null);
  /* Dokud neodešel frame `auth`, nesmí na socket nic jiného — server
     jakýkoli jiný frame před autorizací zavře s 4401. */
  const authSentRef = useRef(false);
  const terminalPanelRef = useRef<HTMLDivElement | null>(null);
  const commandMenuRef = useRef<HTMLElement | null>(null);
  const terminalCardRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const moreMenuRef = useRef<HTMLDetailsElement | null>(null);
  const minTerminalCardHeightRef = useRef(0);
  const collapsedTerminalSizeRef = useRef({ cols: 100, rows: 30 });
  const colsRef = useRef(100);
  const rowsRef = useRef(30);
  const [terminalSize, setTerminalSize] = useState({ cols: 100, rows: 30 });
  const [isSocketOpen, setIsSocketOpen] = useState(false);
  const [isCommandPickerOpen, setIsCommandPickerOpen] = useState(false);
  const [isTerminalExpanded, setIsTerminalExpanded] = useState(false);
  const [canExpandTerminal, setCanExpandTerminal] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [activeCommandIndex, setActiveCommandIndex] = useState(0);
  const [showStatusLabel, setShowStatusLabel] = useState(true);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesLoadError, setTemplatesLoadError] = useState<string | null>(null);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);

  /* Stav "connected" je klidový — popisek po 10 s zmizí a zůstane jen dot.
     Při každé změně statusu se text vrátí; auto-skrytí platí jen pro
     "connected", všechny ostatní stavy popisek drží. */
  useEffect(() => {
    setShowStatusLabel(true);
    if (status !== "connected") return;
    const timer = setTimeout(() => setShowStatusLabel(false), 10_000);
    return () => clearTimeout(timer);
  }, [status]);

  const refreshTemplates = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/templates", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { templates: Template[] };
      setTemplates(body.templates);
      setTemplatesLoadError(null);
    } catch (err) {
      setTemplatesLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [token]);

  useEffect(() => {
    void refreshTemplates();
  }, [refreshTemplates]);

  /* Kategorie odvozujeme z aktuálního obsahu DB. "All" je vždy první,
     zbytek je deduplikovaný seznam v pořadí, v jakém se objevuje v datech —
     drží to stabilní mapování na Ctrl+1..9. */
  const categories = useMemo<string[]>(() => {
    const ordered: string[] = ["All"];
    const seen = new Set<string>(["All"]);
    for (const tpl of templates) {
      if (!tpl.category) continue;
      if (seen.has(tpl.category)) continue;
      seen.add(tpl.category);
      ordered.push(tpl.category);
    }
    return ordered;
  }, [templates]);

  /* Pokud user smaže nebo přejmenuje kategorii, kterou má aktuálně vybranou,
     padáme zpátky na "All". */
  useEffect(() => {
    if (!categories.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [categories, selectedCategory]);

  const filteredCommands = useMemo(() => {
    return templates
      .map((template) => ({ template, score: fuzzyScore(template, commandQuery) }))
      .filter(({ template, score }) => {
        const matchesCategory = selectedCategory === "All" || template.category === selectedCategory;
        return matchesCategory && score > 0;
      })
      .sort((a, b) => b.score - a.score || a.template.label.localeCompare(b.template.label))
      .map(({ template }) => template);
  }, [templates, commandQuery, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set("All", templates.length);
    for (const category of categories) {
      if (category === "All") continue;
      counts.set(category, templates.filter((template) => template.category === category).length);
    }
    return counts;
  }, [categories, templates]);

  // Send helper that no-ops when not OPEN or before the auth frame went out.
  const send = (msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && authSentRef.current) {
      ws.send(JSON.stringify(msg));
    }
  };

  useEffect(() => {
    onStatus("connecting");
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    authSentRef.current = false;
    let opened = false;
    let disposed = false;
    let rejected = false;

    ws.onopen = () => {
      if (disposed) return;
      opened = true;
      /* Autorizační frame jde vždy první; "connected" hlásíme až na `ready`,
         což je potvrzení, že server token přijal a spustil PTY. */
      ws.send(JSON.stringify({ type: "auth", token } satisfies ClientMessage));
      authSentRef.current = true;
    };

    ws.onmessage = (event) => {
      if (disposed) return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case "output":
          term.write(msg.data);
          break;
        case "ready":
          setIsSocketOpen(true);
          onStatus("connected");
          onReady({ cols: msg.cols, rows: msg.rows, cwd: msg.cwd });
          colsRef.current = msg.cols;
          rowsRef.current = msg.rows;
          term.resize(msg.cols, msg.rows);
          term.focus();
          break;
        case "error":
          onStatus("error", SERVER_ERROR_CS[msg.message] ?? msg.message);
          break;
        case "exit":
          onStatus(
            "disconnected",
            `Shell exited (code=${msg.code ?? "?"}${msg.signal ? `, signal=${msg.signal}` : ""})`,
          );
          break;
        case "unauthorized":
          rejected = true;
          setIsSocketOpen(false);
          onStatus("unauthorized", "Server token odmítl");
          break;
        case "pong":
          break;
      }
    };

    ws.onerror = () => {
      if (disposed || rejected) return;
      setIsSocketOpen(false);
      /* Na socket, který se nikdy neotevřel, hned navazuje onclose — a ten
         teprve umí rozlišit plný server od odmítnutého tokenu. Kdybychom
         tady rovnou hlásili "unauthorized", App přepne na obrazovku s
         tokenem, panel se odmountuje a odpověď /healthz už nikdo nepřečte. */
      if (opened) onStatus("error", "Chyba WebSocketu");
    };

    ws.onclose = (event) => {
      if (disposed) return;
      setIsSocketOpen(false);
      /* 4401 = server odmítl token (nebo auth frame vůbec nepřišel).
         Fallback na "nikdy se neotevřel" drží i případ, kdy upgrade skončí
         HTTP chybou (403 na Origin) a prohlížeč hlásí jen 1006. */
      if (event.code === 4401 || rejected) {
        onStatus("unauthorized", "Neautorizováno — zkontroluj token");
      } else if (event.code === 4003) {
        onStatus("error", SERVER_ERROR_CS["Too many sessions"]!);
      } else if (event.code === 4002) {
        onStatus("error", SERVER_ERROR_CS["Output buffer overflow"]!);
      } else if (!opened) {
        /* HTTP odpověď na neúspěšný upgrade prohlížeč neukáže — socket se
           jen „nikdy neotevřel" (1006). Doptáme se tedy /healthz: je
           same-origin, bez tokenu a hlavně bez hlavičky Origin (tu
           prohlížeč na same-origin GET neposílá, takže dotaz na /pty by
           spolehlivě spadl na 403 a jen zaplevelil auth log). */
        void fetch("/healthz")
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (health: { sessions?: number; maxSessions?: number } | null) =>
              typeof health?.sessions === "number" &&
              typeof health.maxSessions === "number" &&
              health.sessions >= health.maxSessions,
          )
          .catch(() => false)
          .then((tooManySessions) => {
            if (disposed) return;
            if (tooManySessions) {
              onStatus("error", SERVER_ERROR_CS["Too many sessions"]!);
            } else {
              onStatus("unauthorized", "Spojení odmítnuto — zkontroluj token");
            }
          });
      } else {
        onStatus(
          "disconnected",
          event.reason || `Spojení ukončeno (kód ${event.code})`,
        );
      }
    };

    // Heartbeat
    const pingInterval = setInterval(() => send({ type: "ping" }), 30_000);

    return () => {
      disposed = true;
      clearInterval(pingInterval);
      setIsSocketOpen(false);
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [wsUrl, token, onStatus, onReady]);

  const handleData = (data: string) => {
    send({ type: "input", data });
  };

  const handleResize = useCallback((cols: number, rows: number) => {
    colsRef.current = cols;
    rowsRef.current = rows;
    setTerminalSize((current) =>
      current.cols === cols && current.rows === rows ? current : { cols, rows },
    );
    send({ type: "resize", cols, rows });
  }, []);

  useEffect(() => {
    const card = terminalCardRef.current;
    if (!card) return;

    let raf = 0;
    const measureAndResize = () => {
      const terminal = term.ref.current?.instance?.element;
      if (!terminal) return;

      const probe = document.createElement("span");
      probe.textContent = "W";
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      probe.style.pointerEvents = "none";
      terminal.appendChild(probe);
      const charWidth = probe.getBoundingClientRect().width;
      probe.remove();

      const style = getComputedStyle(terminal);
      const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const verticalPadding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const rowHeight = parseFloat(style.getPropertyValue("--term-row-height")) ||
        parseFloat(style.lineHeight) ||
        17;

      const cols = Math.max(1, Math.floor((card.clientWidth - horizontalPadding) / charWidth));
      const rows = Math.max(1, Math.floor((card.clientHeight - verticalPadding) / rowHeight));
      if (Number.isFinite(cols) && Number.isFinite(rows) && (cols !== colsRef.current || rows !== rowsRef.current)) {
        term.resize(cols, rows);
        handleResize(cols, rows);
      }
    };

    const scheduleResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measureAndResize);
    };

    const observer = new ResizeObserver(scheduleResize);
    observer.observe(card);
    scheduleResize();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [term, handleResize]);

  useEffect(() => {
    const panel = terminalPanelRef.current;
    const menu = commandMenuRef.current;
    const card = terminalCardRef.current;
    const wrap = panel?.parentElement;
    if (!panel || !menu || !card || !wrap) return;

    const measureExpandableHeight = () => {
      const cardStyle = getComputedStyle(card);
      const cardMargins = parseFloat(cardStyle.marginTop) + parseFloat(cardStyle.marginBottom);
      const availableCardHeight = wrap.clientHeight - menu.offsetHeight - cardMargins;

      if (!isTerminalExpanded) {
        minTerminalCardHeightRef.current = card.offsetHeight;
      }

      const minCardHeight = minTerminalCardHeightRef.current || card.offsetHeight;
      const hasExtraPageHeight = availableCardHeight > minCardHeight + 12;
      setCanExpandTerminal(hasExtraPageHeight);

      if (isTerminalExpanded && !hasExtraPageHeight) {
        restoreCollapsedTerminalSize();
        setIsTerminalExpanded(false);
      }
    };

    const observer = new ResizeObserver(measureExpandableHeight);
    observer.observe(wrap);
    observer.observe(panel);
    observer.observe(menu);
    observer.observe(card);
    measureExpandableHeight();

    return () => observer.disconnect();
  }, [isTerminalExpanded]);

  useEffect(() => {
    if (!isCommandPickerOpen) return;
    setActiveCommandIndex(0);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [isCommandPickerOpen, commandQuery, selectedCategory]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "k") {
        event.preventDefault();
        if (!isSocketOpen) return;
        event.stopPropagation();
        setIsCommandPickerOpen((open) => !open);
        return;
      }

      if (!isCommandPickerOpen) return;

      if (event.key === "Escape") {
        event.preventDefault();
        setIsCommandPickerOpen(false);
        term.focus();
        return;
      }

      if (event.ctrlKey || event.metaKey) {
        if (event.key === "0" || event.key === "`") {
          event.preventDefault();
          setSelectedCategory("All");
          return;
        }
        const numericShortcut = Number(event.key);
        if (numericShortcut >= 1 && numericShortcut <= categories.length - 1) {
          event.preventDefault();
          setSelectedCategory(categories[numericShortcut] ?? "All");
        }
      }
    };

    // wterm stops propagation after encoding terminal input on the textarea.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isCommandPickerOpen, isSocketOpen, term, categories]);

  const insertCommand = (command: string) => {
    // Ctrl+U clears the current shell line first, then inserts the selected template.
    send({ type: "input", data: `${command}` });
    setIsCommandPickerOpen(false);
    setCommandQuery("");
    term.focus();
  };

  const restoreCollapsedTerminalSize = () => {
    const collapsedSize = collapsedTerminalSizeRef.current;
    const applyCollapsedSize = () => {
      term.resize(collapsedSize.cols, collapsedSize.rows);
      handleResize(collapsedSize.cols, collapsedSize.rows);
    };

    applyCollapsedSize();
    requestAnimationFrame(() => requestAnimationFrame(applyCollapsedSize));
  };

  const toggleTerminalHeight = () => {
    if (isTerminalExpanded) {
      restoreCollapsedTerminalSize();
      setIsTerminalExpanded(false);
      return;
    }

    collapsedTerminalSizeRef.current = terminalSize;
    setIsTerminalExpanded(true);
  };

  const closeMoreMenu = () => {
    const menu = moreMenuRef.current;
    if (menu) menu.open = false;
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveCommandIndex((index) => Math.min(index + 1, filteredCommands.length - 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveCommandIndex((index) => Math.max(index - 1, 0));
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const command = filteredCommands[activeCommandIndex];
      if (command) insertCommand(command.command);
    }
  };

  return (
    <div
      className={`terminal-panel${isTerminalExpanded ? " terminal-panel--full-height" : ""}`}
      ref={terminalPanelRef}
    >
      <nav className="command-menu" aria-label="Panel terminálu" ref={commandMenuRef}>
        <div className="panel-title">Terminal</div>
        <div className="status" aria-label={statusLabel}>
          <span className={`dot dot--${status}`} aria-hidden />
          {showStatusLabel && <span aria-hidden>{statusLabel}</span>}
          {errorMessage && (
            <span className="status-error" title={errorMessage}>
              {errorMessage}
            </span>
          )}
          {status === "disconnected" && canReconnect && (
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={onReconnect}
            >
              Reconnect
            </button>
          )}
        </div>
        <div className="command-menu__spacer" aria-hidden />

        <div className="command-picker">
          <button
            className="command-picker__trigger"
            type="button"
            disabled={!isSocketOpen}
            aria-haspopup="dialog"
            aria-expanded={isCommandPickerOpen}
            aria-controls="command-palette"
            title="Otevřít command panel (Ctrl+K)"
            onClick={() => setIsCommandPickerOpen((open) => !open)}
          >
            <span>Commands</span>
            <kbd className="kbd">Ctrl K</kbd>
          </button>

          {isCommandPickerOpen && (
            <div
              className="command-picker__popup"
              id="command-palette"
              role="dialog"
              aria-label="Šablony příkazů pro správu webu"
            >
              <div className="command-search">
                <input
                  ref={searchInputRef}
                  value={commandQuery}
                  placeholder="cache, docker logs, mysql slow..."
                  onChange={(event) => setCommandQuery(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  aria-label="Hledat příkaz"
                  aria-controls="command-results"
                  aria-activedescendant={filteredCommands[activeCommandIndex] ? `command-${activeCommandIndex}` : undefined}
                  className="input input--lg"
                />
                <button
                  className="command-palette__close"
                  type="button"
                  aria-label="Zavřít command panel"
                  title="Zavřít (Esc)"
                  onClick={() => {
                    setIsCommandPickerOpen(false);
                    term.focus();
                  }}
                >
                  <svg viewBox="0 0 16 16" aria-hidden focusable="false">
                    <path
                      d="M4 4 L12 12 M12 4 L4 12"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </svg>
                </button>
              </div>

              <div className="command-categories" aria-label="Kategorie příkazů">
                {categories.map((category, index) => (
                  <button
                    className={category === selectedCategory ? "is-active" : undefined}
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                    title={index > 0 ? `${category} (Ctrl+${index})` : category}
                  >
                    <span>{category}</span>
                    <em>{categoryCounts.get(category) ?? 0}</em>
                  </button>
                ))}
              </div>

              <div className="command-results" id="command-results" role="listbox" aria-label="Výsledky příkazů">
                {templatesLoadError && (
                  <div className="command-empty">Šablony se nepodařilo načíst: {templatesLoadError}</div>
                )}
                {!templatesLoadError && filteredCommands.length === 0 && (
                  <div className="command-empty">Nic nenalezeno. Zkus třeba „cache", „nginx" nebo „mysql".</div>
                )}

                {filteredCommands.map((template, index) => (
                  <button
                    className={`command-option${index === activeCommandIndex ? " is-active" : ""}`}
                    id={`command-${index}`}
                    key={template.id}
                    type="button"
                    role="option"
                    aria-selected={index === activeCommandIndex}
                    onMouseEnter={() => setActiveCommandIndex(index)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      insertCommand(template.command);
                    }}
                    onClick={(event) => {
                      if (event.detail === 0) insertCommand(template.command);
                    }}
                  >
                    <span className="command-option__topline">
                      <span className="command-option__label">{template.label}</span>
                      <span className="command-option__description">{template.description}</span>
                    </span>
                    <span className="command-option__meta">
                      <code>{template.example || template.command}</code>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="status-actions">
          <details className="more-menu" ref={moreMenuRef}>
            <summary aria-label="Více voleb" title="Více voleb">⋮</summary>
            <div className="more-menu__popup" role="menu">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  closeMoreMenu();
                  setIsTemplatesModalOpen(true);
                }}
                role="menuitem"
              >
                Templates
              </button>
              {canExpandTerminal && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    closeMoreMenu();
                    toggleTerminalHeight();
                  }}
                  role="menuitem"
                >
                  {isTerminalExpanded ? "Min height" : "Full height"}
                </button>
              )}
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  closeMoreMenu();
                  onReconnect();
                }}
                disabled={!canReconnect}
                role="menuitem"
              >
                Reconnect
              </button>
            </div>
          </details>
        </div>
      </nav>

      <div className="terminal-card" ref={terminalCardRef}>
        <Terminal
          ref={term.ref}
          cols={terminalSize.cols}
          rows={terminalSize.rows}
          cursorBlink
          wasmUrl={wasmUrl}
          onData={handleData}
          onResize={handleResize}
          onError={(err) => onStatus("error", String(err))}
          className="terminal"
        />
      </div>

      {isTemplatesModalOpen && (
        <TemplatesModal
          token={token}
          templates={templates}
          knownCategories={categories.filter((c) => c !== "All")}
          onClose={() => {
            setIsTemplatesModalOpen(false);
            term.focus();
          }}
          onChanged={() => {
            void refreshTemplates();
          }}
        />
      )}
    </div>
  );
}
