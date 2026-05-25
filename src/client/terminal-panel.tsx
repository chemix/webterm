import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import type { ConnectionStatus } from "./App";

type ClientMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "ping" };

type ServerMessage =
  | { type: "output"; data: string }
  | { type: "ready"; cols: number; rows: number; cwd: string }
  | { type: "error"; message: string }
  | { type: "exit"; code: number | null; signal: string | null }
  | { type: "pong" };

type CommandCategory =
  | "WordPress"
  | "Nette"
  | "System performance"
  | "MySQL analytics"
  | "Docker"
  | "Nginx stats";

type CommandTemplate = {
  label: string;
  command: string;
  description: string;
  example: string;
  category: CommandCategory;
  tags: string[];
  shortcut?: string;
};

const commandTemplates: CommandTemplate[] = [
  {
    label: "WP cache flush",
    command: "wp cache flush",
    description: "Vyčistí objektovou cache WordPressu přes WP-CLI.",
    example: "wp cache flush",
    category: "WordPress",
    tags: ["cache", "wp-cli", "safe"],
    shortcut: "⌘1",
  },
  {
    label: "WP transient cleanup",
    command: "wp transient delete --expired",
    description: "Smaže expirované transienty, které často bobtnají v DB.",
    example: "wp transient delete --expired",
    category: "WordPress",
    tags: ["database", "cleanup", "transients"],
  },
  {
    label: "WP plugin list",
    command: "wp plugin list --status=active",
    description: "Vypíše aktivní pluginy a jejich stav.",
    example: "wp plugin list --status=active",
    category: "WordPress",
    tags: ["plugins", "audit", "wp-cli"],
  },
  {
    label: "WP cron events",
    command: "wp cron event list --fields=hook,next_run_relative,recurrence",
    description: "Ukáže naplánované WP-Cron úlohy a jejich další běh.",
    example: "wp cron event list",
    category: "WordPress",
    tags: ["cron", "jobs", "diagnostics"],
  },
  {
    label: "Nette cache purge",
    command: "rm -rf temp/cache/*",
    description: "Vyčistí běžnou Nette cache v aktuálním projektu.",
    example: "rm -rf temp/cache/*",
    category: "Nette",
    tags: ["cache", "temp", "cleanup"],
    shortcut: "⌘2",
  },
  {
    label: "Nette log tail",
    command: "tail -n 120 log/*.log 2>/dev/null || tail -n 120 temp/log/*.log",
    description: "Zobrazí poslední řádky Nette logů.",
    example: "tail -n 120 log/*.log",
    category: "Nette",
    tags: ["logs", "tracy", "errors"],
  },
  {
    label: "Nette permissions",
    command: "find temp log -type d -exec chmod 775 {} + 2>/dev/null; find temp log -type f -exec chmod 664 {} + 2>/dev/null",
    description: "Srovná práva pro zapisovatelné Nette adresáře temp/log.",
    example: "find temp log -type d -exec chmod 775 {} +",
    category: "Nette",
    tags: ["permissions", "deploy", "temp"],
  },
  {
    label: "Load & memory",
    command: "uptime && free -h && ps aux --sort=-%mem | head -n 12",
    description: "Rychlý přehled loadu, RAM a procesů podle paměti.",
    example: "uptime && free -h",
    category: "System performance",
    tags: ["load", "memory", "processes"],
    shortcut: "⌘3",
  },
  {
    label: "Disk usage",
    command: "df -h && du -sh . 2>/dev/null && du -h --max-depth=1 . 2>/dev/null | sort -h | tail -n 12",
    description: "Volné místo a největší složky v aktuálním projektu.",
    example: "df -h && du -sh .",
    category: "System performance",
    tags: ["disk", "du", "storage"],
  },
  {
    label: "CPU hot processes",
    command: "ps aux --sort=-%cpu | head -n 15",
    description: "Procesy s nejvyšším aktuálním vytížením CPU.",
    example: "ps aux --sort=-%cpu | head",
    category: "System performance",
    tags: ["cpu", "processes", "top"],
  },
  {
    label: "MySQL processlist",
    command: "mysql -e 'SHOW FULL PROCESSLIST\\G'",
    description: "Aktuálně běžící MySQL dotazy a jejich stav.",
    example: "mysql -e 'SHOW FULL PROCESSLIST\\G'",
    category: "MySQL analytics",
    tags: ["mysql", "queries", "debug"],
    shortcut: "⌘4",
  },
  {
    label: "MySQL slow queries",
    command: "mysql -e \"SHOW VARIABLES LIKE 'slow_query_log%'; SHOW VARIABLES LIKE 'long_query_time';\"",
    description: "Zkontroluje nastavení slow query logu.",
    example: "mysql -e \"SHOW VARIABLES LIKE 'slow_query_log%';\"",
    category: "MySQL analytics",
    tags: ["slow-log", "performance", "mysql"],
  },
  {
    label: "MySQL table sizes",
    command: "mysql -e \"SELECT table_schema AS db, table_name, ROUND((data_length+index_length)/1024/1024,2) AS mb FROM information_schema.tables WHERE table_schema NOT IN ('mysql','performance_schema','information_schema','sys') ORDER BY mb DESC LIMIT 20;\"",
    description: "Najde největší tabulky napříč aplikačními databázemi.",
    example: "mysql -e \"SELECT table_schema, table_name ...\"",
    category: "MySQL analytics",
    tags: ["tables", "size", "database"],
  },
  {
    label: "Docker ps",
    command: "docker ps --format 'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}'",
    description: "Kompaktní seznam běžících kontejnerů.",
    example: "docker ps --format 'table {{.Names}}\\t{{.Status}}'",
    category: "Docker",
    tags: ["containers", "status", "docker"],
    shortcut: "⌘5",
  },
  {
    label: "Docker compose logs",
    command: "docker compose logs --tail=120",
    description: "Poslední logy aktuálního compose projektu.",
    example: "docker compose logs --tail=120",
    category: "Docker",
    tags: ["logs", "compose", "debug"],
  },
  {
    label: "Docker disk cleanup preview",
    command: "docker system df",
    description: "Ukáže využití Docker storage bez mazání.",
    example: "docker system df",
    category: "Docker",
    tags: ["disk", "cleanup", "safe"],
  },
  {
    label: "Nginx config test",
    command: "sudo nginx -t",
    description: "Ověří syntaxi Nginx konfigurace před reloadem.",
    example: "sudo nginx -t",
    category: "Nginx stats",
    tags: ["config", "safe", "nginx"],
    shortcut: "⌘6",
  },
  {
    label: "Nginx error tail",
    command: "tail -n 120 /var/log/nginx/error.log",
    description: "Poslední chyby z hlavního Nginx error logu.",
    example: "tail -n 120 /var/log/nginx/error.log",
    category: "Nginx stats",
    tags: ["logs", "errors", "nginx"],
  },
  {
    label: "Nginx status hits",
    command: "awk '{print $7}' /var/log/nginx/access.log | sort | uniq -c | sort -nr | head -n 20",
    description: "Nejčastější URL v access logu podle počtu hitů.",
    example: "awk '{print $7}' /var/log/nginx/access.log | sort | uniq -c",
    category: "Nginx stats",
    tags: ["access-log", "traffic", "analytics"],
  },
];

const commandCategories: Array<"All" | CommandCategory> = [
  "All",
  "WordPress",
  "Nette",
  "System performance",
  "MySQL analytics",
  "Docker",
  "Nginx stats",
];

function fuzzyScore(template: CommandTemplate, query: string): number {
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
  const terminalPanelRef = useRef<HTMLDivElement | null>(null);
  const commandMenuRef = useRef<HTMLElement | null>(null);
  const terminalCardRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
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
  const [selectedCategory, setSelectedCategory] = useState<"All" | CommandCategory>("All");
  const [activeCommandIndex, setActiveCommandIndex] = useState(0);
  const [showStatusLabel, setShowStatusLabel] = useState(true);

  /* Stav "connected" je klidový — popisek po 10 s zmizí a zůstane jen dot.
     Při každé změně statusu se text vrátí; auto-skrytí platí jen pro
     "connected", všechny ostatní stavy popisek drží. */
  useEffect(() => {
    setShowStatusLabel(true);
    if (status !== "connected") return;
    const timer = setTimeout(() => setShowStatusLabel(false), 10_000);
    return () => clearTimeout(timer);
  }, [status]);

  const filteredCommands = useMemo(() => {
    return commandTemplates
      .map((template) => ({ template, score: fuzzyScore(template, commandQuery) }))
      .filter(({ template, score }) => {
        const matchesCategory = selectedCategory === "All" || template.category === selectedCategory;
        return matchesCategory && score > 0;
      })
      .sort((a, b) => b.score - a.score || a.template.label.localeCompare(b.template.label))
      .map(({ template }) => template);
  }, [commandQuery, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<"All" | CommandCategory, number>();
    counts.set("All", commandTemplates.length);
    for (const category of commandCategories) {
      if (category === "All") continue;
      counts.set(category, commandTemplates.filter((template) => template.category === category).length);
    }
    return counts;
  }, []);

  // Send helper that no-ops when not OPEN.
  const send = (msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  useEffect(() => {
    onStatus("connecting");
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    let opened = false;
    let disposed = false;

    ws.onopen = () => {
      if (disposed) return;
      opened = true;
      setIsSocketOpen(true);
      onStatus("connected");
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
          onReady({ cols: msg.cols, rows: msg.rows, cwd: msg.cwd });
          colsRef.current = msg.cols;
          rowsRef.current = msg.rows;
          term.resize(msg.cols, msg.rows);
          term.focus();
          break;
        case "error":
          onStatus("error", msg.message);
          break;
        case "exit":
          onStatus(
            "disconnected",
            `Shell exited (code=${msg.code ?? "?"}${msg.signal ? `, signal=${msg.signal}` : ""})`,
          );
          break;
        case "pong":
          break;
      }
    };

    ws.onerror = () => {
      if (disposed) return;
      setIsSocketOpen(false);
      if (!opened) onStatus("unauthorized", "Could not connect (token?)");
      else onStatus("error", "WebSocket error");
    };

    ws.onclose = (event) => {
      if (disposed) return;
      setIsSocketOpen(false);
      if (!opened) {
        // Browsers close with 1006 on 401 since the upgrade was rejected.
        onStatus("unauthorized", "Connection rejected — check token");
      } else {
        onStatus(
          "disconnected",
          event.reason || `Connection closed (code=${event.code})`,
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
  }, [wsUrl, onStatus, onReady]);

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

      const numericShortcut = Number(event.key);
      if ((event.ctrlKey || event.metaKey) && numericShortcut >= 1 && numericShortcut <= commandCategories.length - 1) {
        event.preventDefault();
        setSelectedCategory(commandCategories[numericShortcut] ?? "All");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCommandPickerOpen, isSocketOpen, term]);

  const insertCommand = (command: string) => {
    // Ctrl+U clears the current shell line first, then inserts the selected template.
    send({ type: "input", data: `\u0015${command}` });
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
              <div className="command-palette__header">
                <div>
                  <strong>Šablony příkazů</strong>
                  <span>Fuzzy hledání • šipky pro výběr • Enter vloží příkaz</span>
                </div>
                <button
                  className="command-palette__close kbd"
                  type="button"
                  aria-label="Zavřít command panel"
                  onClick={() => {
                    setIsCommandPickerOpen(false);
                    term.focus();
                  }}
                >
                  Esc
                </button>
              </div>

              <label className="command-search">
                <span>Hledat příkaz</span>
                <input
                  ref={searchInputRef}
                  value={commandQuery}
                  placeholder="cache, docker logs, mysql slow..."
                  onChange={(event) => setCommandQuery(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  aria-controls="command-results"
                  aria-activedescendant={filteredCommands[activeCommandIndex] ? `command-${activeCommandIndex}` : undefined}
                  className="input input--lg"
                />
              </label>

              <div className="command-categories" aria-label="Kategorie příkazů">
                {commandCategories.map((category, index) => (
                  <button
                    className={category === selectedCategory ? "is-active" : undefined}
                    key={category}
                    type="button"
                    onClick={() => setSelectedCategory(category)}
                  >
                    <span>{category}</span>
                    <em>{categoryCounts.get(category) ?? 0}</em>
                    {index > 0 && <kbd className="kbd">Ctrl {index}</kbd>}
                  </button>
                ))}
              </div>

              <div className="command-results" id="command-results" role="listbox" aria-label="Výsledky příkazů">
                {filteredCommands.length === 0 && (
                  <div className="command-empty">Nic nenalezeno. Zkus třeba “cache”, “nginx” nebo “mysql”.</div>
                )}

                {filteredCommands.map((template, index) => (
                  <button
                    className={`command-option${index === activeCommandIndex ? " is-active" : ""}`}
                    id={`command-${index}`}
                    key={`${template.category}-${template.label}`}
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
                      <span className="command-option__category">{template.category}</span>
                      <span className="command-option__insert">Vložit</span>
                    </span>
                    <span className="command-option__description">{template.description}</span>
                    <span className="command-option__meta">
                      <code>{template.example}</code>
                      <span className="command-tags">
                        {template.tags.map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="status-actions">
          <details className="more-menu">
            <summary aria-label="Více voleb" title="Více voleb">⋮</summary>
            <div className="more-menu__popup" role="menu">
              {canExpandTerminal && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={toggleTerminalHeight}
                  role="menuitem"
                >
                  {isTerminalExpanded ? "Min height" : "Full height"}
                </button>
              )}
              <button
                type="button"
                className="btn btn--ghost"
                onClick={onReconnect}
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
          wasmUrl="/wterm.wasm"
          onData={handleData}
          onResize={handleResize}
          onError={(err) => onStatus("error", String(err))}
          className="terminal"
        />
      </div>

    </div>
  );
}
