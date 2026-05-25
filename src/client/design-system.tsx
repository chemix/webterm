import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

/**
 * Design-system gallery for WebTerm.
 *
 * Renders every UI primitive the terminal app uses (driven by the classes in
 * styles.css) as a static showcase. No WebSocket, no PTY, no WASM — the goal is
 * a visual reference, so interactive widgets are shown in their resting states.
 */

type ColorToken = {
  name: string;
  value: string;
  note?: string;
};

const colorTokens: ColorToken[] = [
  { name: "--bg", value: "#f4f4f2", note: "App background" },
  { name: "--panel", value: "#fbfbfa", note: "Panels, cards" },
  { name: "--panel-2", value: "#f0f0ed", note: "Inset / menu bar" },
  { name: "--panel-soft", value: "#ffffff", note: "Hover surface" },
  { name: "--line", value: "#c8c8c2", note: "Default border" },
  { name: "--line-soft", value: "#deded9", note: "Subtle border" },
  { name: "--line-strong", value: "#8f928a", note: "Emphasised border" },
  { name: "--text", value: "#171a1f", note: "Primary text" },
  { name: "--muted", value: "#626760", note: "Secondary text" },
  { name: "--accent", value: "#2458a6", note: "Links, focus" },
  { name: "--accent-soft", value: "#e7eefb", note: "Accent fill" },
  { name: "--accent-strong", value: "#1f4c8f", note: "Accent hover" },
  { name: "--danger", value: "#b42318", note: "Errors" },
  { name: "--danger-strong", value: "#991e14", note: "Destructive hover" },
  { name: "--success", value: "#16803c", note: "Connected" },
  { name: "--warning", value: "#a15c00", note: "Connecting / warn" },
  { name: "--on-accent", value: "#ffffff", note: "Text na accent fillu" },
  { name: "--on-danger", value: "#ffffff", note: "Text na danger fillu" },
  { name: "--term-bg", value: "#080b0d", note: "Terminal screen" },
  { name: "--term-line", value: "#252b31", note: "Terminal border" },
];

const radiusTokens: Array<{ name: string; value: string; note: string }> = [
  { name: "--radius-xs", value: "4px", note: "Vnitřní detail — kbd, code, drobné chipy" },
  { name: "--radius-sm", value: "6px", note: "Tlačítka, inputy, trigger ovládací prvky" },
  { name: "--radius-md", value: "8px", note: "Surface kontejnery — panely, dropdowny" },
  { name: "--radius-lg", value: "14px", note: "Velký floating panel (command palette)" },
  { name: "--radius-pill", value: "999px", note: "Pill chips, tagy, status dot" },
];

const shadowTokens: Array<{ name: string; note: string }> = [
  { name: "--shadow-sm", note: "Klidový outline button" },
  { name: "--shadow-md", note: "Filled button (default / destructive)" },
  { name: "--shadow-lg", note: "Dropdown popup" },
];

const motionTokens: Array<{ name: string; note: string }> = [
  { name: "--transition-base", note: "Sdílená kombinace background / border / color, 150ms" },
  { name: "--transition-with-shadow", note: ".btn — base + box-shadow, 150ms" },
];

const statusStates: Array<{ key: string; label: string }> = [
  { key: "idle", label: "Idle" },
  { key: "connecting", label: "Connecting…" },
  { key: "connected", label: "Connected" },
  { key: "disconnected", label: "Disconnected" },
  { key: "unauthorized", label: "Unauthorized" },
  { key: "error", label: "Error" },
];

const sampleCategories = [
  ["All", 19],
  ["WordPress", 4],
  ["Nette", 3],
  ["System performance", 3],
  ["MySQL analytics", 3],
  ["Docker", 3],
  ["Nginx stats", 3],
] as const;

type SectionProps = {
  id: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
};

function Section({ id, title, hint, children }: SectionProps) {
  return (
    <section className="ds-section" id={id}>
      <h2>{title}</h2>
      {hint && <p className="ds-section__hint">{hint}</p>}
      {children}
    </section>
  );
}

function Block({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ds-block">
      <p className="ds-block__label">{label}</p>
      {children}
    </div>
  );
}

/* Inline icons for the button showcase — sized to 1rem via `.btn > svg`. */
const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function IconRefresh() {
  return (
    <svg {...iconProps}>
      <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
      <path d="M3 21v-5h5" />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg {...iconProps}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function IconChevronDown() {
  return (
    <svg {...iconProps}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

const toc: Array<[string, string]> = [
  ["colors", "Colors"],
  ["radii", "Radii"],
  ["shadows", "Shadows"],
  ["typography", "Typography"],
  ["motion", "Motion"],
  ["buttons", "Buttons"],
  ["inputs", "Inputs"],
  ["status", "Status"],
  ["forms", "Forms & messages"],
  ["command-menu", "Command menu"],
  ["command-palette", "Command palette"],
  ["command-option", "Command options"],
  ["terminal", "Terminal screen"],
  ["legacy", "Topbar & footer"],
];

function DesignSystem() {
  return (
    <div className="ds-page">
      <header className="ds-header">
        <h1>WebTerm — Design System</h1>
        <p>
          Vizuální přehled všech komponent terminálu. Zdroj stylů je{" "}
          <code>styles.css</code>. <a href="/">← Zpět do terminálu</a>
        </p>
        <p>
          Tato stránka respektuje <code>prefers-color-scheme</code>. Pro
          otestování dark verze přepni systémový motiv nebo Chrome devtools →
          Rendering → Emulate CSS prefers-color-scheme.
        </p>
        <ul className="ds-toc">
          {toc.map(([id, label]) => (
            <li key={id}>
              <a href={`#${id}`}>{label}</a>
            </li>
          ))}
        </ul>
      </header>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="colors"
        title="Colors"
        hint="CSS custom properties z :root. Hodnoty platí pro světlé schéma; color-scheme je light dark."
      >
        <div className="ds-swatches">
          {colorTokens.map((token) => (
            <div className="ds-swatch" key={token.name}>
              <div
                className="ds-swatch__chip"
                style={{ background: `var(${token.name})` }}
              />
              <div className="ds-swatch__meta">
                <div className="ds-swatch__name">{token.name}</div>
                <div className="ds-swatch__value">
                  {token.value}
                  {token.note ? ` · ${token.note}` : ""}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="radii"
        title="Radii"
        hint="Pětistupňová škála od interního detailu po pill."
      >
        <div className="ds-stage ds-row">
          {radiusTokens.map((token) => (
            <div
              key={token.name}
              style={{
                display: "grid",
                gap: "0.4rem",
                minWidth: "11rem",
              }}
            >
              <div
                aria-hidden
                style={{
                  background: "var(--accent-soft)",
                  border: "1px solid var(--accent-border-soft)",
                  borderRadius: `var(${token.name})`,
                  height: "3.4rem",
                }}
              />
              <div>
                <div className="ds-swatch__name">{token.name}</div>
                <div className="ds-swatch__value">
                  {token.value} · {token.note}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="shadows"
        title="Shadows"
        hint="Tří stupně elevace — od jemného outline buttonu po zvednutý dropdown."
      >
        <div className="ds-stage ds-row">
          {shadowTokens.map((token) => (
            <div
              key={token.name}
              style={{
                display: "grid",
                gap: "0.4rem",
                minWidth: "11rem",
              }}
            >
              <div
                aria-hidden
                style={{
                  background: "var(--panel)",
                  borderRadius: "var(--radius-md)",
                  boxShadow: `var(${token.name})`,
                  height: "3.4rem",
                }}
              />
              <div>
                <div className="ds-swatch__name">{token.name}</div>
                <div className="ds-swatch__value">{token.note}</div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="typography"
        title="Typography"
        hint="Font stacks (--font-sans / --font-mono), nadpis panelu, inline kód a klávesy."
      >
        <div className="ds-stage" style={{ display: "grid", gap: "1.1rem" }}>
          <Block label="--font-sans">
            <p
              style={{
                margin: 0,
                fontFamily: "var(--font-sans)",
                fontSize: "0.95rem",
              }}
            >
              Sans-serif: rozhraní, popisky, tlačítka. The quick brown fox
              jumps over the lazy dog. 0123456789.
            </p>
          </Block>
          <Block label="--font-mono">
            <p
              style={{
                margin: 0,
                fontFamily: "var(--font-mono)",
                fontSize: "0.95rem",
              }}
            >
              ui-monospace: <code>panel-title</code>, <code>code</code>,{" "}
              <code>.kbd</code>, footer. fn() =&gt; 42;
            </p>
          </Block>
          <Block label="Panel title + inline code">
            <div className="ds-row">
              <div className="panel-title">Terminal</div>
              <p style={{ margin: 0 }}>
                Inline kód jako <code>wp cache flush</code> nebo{" "}
                <code>?token=…</code> v běžném textu.
              </p>
            </div>
          </Block>
          <Block label="Keys (.kbd)">
            <p style={{ margin: 0 }}>
              <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">K</kbd>{" "}
              otevře command palette,{" "}
              <kbd className="kbd">Esc</kbd> ji zavře.
            </p>
          </Block>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="motion"
        title="Motion"
        hint="Sdílené přechody — 150ms ease pro běžné stavové změny."
      >
        <div className="ds-stage">
          <ul style={{ margin: 0, paddingLeft: "1.2rem", display: "grid", gap: "0.4rem" }}>
            {motionTokens.map((token) => (
              <li key={token.name}>
                <code>{token.name}</code> — {token.note}
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="buttons"
        title="Buttons"
        hint="Komponenta .btn inspirovaná shadcn/ui — 6 variant, velikosti sm/default/lg, ikonková tlačítka a Button Group. Focus zobrazí prstenec, disabled ztlumí na 50 %."
      >
        <div className="ds-stage">
          <Block label="Variants">
            <div className="ds-row">
              <button className="btn btn--default" type="button">
                Default
              </button>
              <button className="btn btn--secondary" type="button">
                Secondary
              </button>
              <button className="btn btn--destructive" type="button">
                Destructive
              </button>
              <button className="btn btn--outline" type="button">
                Outline
              </button>
              <button className="btn btn--ghost" type="button">
                Ghost
              </button>
              <button className="btn btn--link" type="button">
                Link
              </button>
            </div>
          </Block>

          <Block label="Sizes">
            <div className="ds-row" style={{ alignItems: "center" }}>
              <button className="btn btn--outline btn--sm" type="button">
                Small
              </button>
              <button className="btn btn--outline" type="button">
                Default
              </button>
              <button className="btn btn--outline btn--lg" type="button">
                Large
              </button>
            </div>
          </Block>

          <Block label="With icon">
            <div className="ds-row" style={{ alignItems: "center" }}>
              <button className="btn btn--default" type="button">
                <IconPlus />
                Nový příkaz
              </button>
              <button className="btn btn--outline" type="button">
                <IconRefresh />
                Reconnect
              </button>
              <button className="btn btn--ghost" type="button">
                Možnosti
                <IconChevronDown />
              </button>
            </div>
          </Block>

          <Block label="Icon only">
            <div className="ds-row" style={{ alignItems: "center" }}>
              <button
                className="btn btn--outline btn--icon btn--sm"
                type="button"
                aria-label="Obnovit"
              >
                <IconRefresh />
              </button>
              <button
                className="btn btn--outline btn--icon"
                type="button"
                aria-label="Obnovit"
              >
                <IconRefresh />
              </button>
              <button
                className="btn btn--outline btn--icon btn--lg"
                type="button"
                aria-label="Obnovit"
              >
                <IconRefresh />
              </button>
              <button
                className="btn btn--default btn--icon"
                type="button"
                aria-label="Přidat"
              >
                <IconPlus />
              </button>
              <button
                className="btn btn--ghost btn--icon"
                type="button"
                aria-label="Přidat"
              >
                <IconPlus />
              </button>
            </div>
          </Block>

          <Block label="Disabled">
            <div className="ds-row">
              <button className="btn btn--default" type="button" disabled>
                Default
              </button>
              <button className="btn btn--outline" type="button" disabled>
                Outline
              </button>
              <button className="btn btn--ghost" type="button" disabled>
                Ghost
              </button>
            </div>
          </Block>

          <Block label="Button group — sousedící tlačítka sdílí okraj">
            <div className="ds-row">
              <div className="btn-group" role="group" aria-label="Rozsah">
                <button className="btn btn--outline" type="button">
                  Den
                </button>
                <button className="btn btn--outline" type="button">
                  Týden
                </button>
                <button className="btn btn--outline" type="button">
                  Měsíc
                </button>
              </div>
            </div>
          </Block>

          <Block label="Split button">
            <div className="ds-row">
              <div className="btn-group" role="group" aria-label="Akce">
                <button className="btn btn--default" type="button">
                  <IconRefresh />
                  Reconnect
                </button>
                <button
                  className="btn btn--default btn--icon"
                  type="button"
                  aria-label="Další akce"
                >
                  <IconChevronDown />
                </button>
              </div>
            </div>
          </Block>

          <Block label="Toolbar — ghost tlačítka s oddělovači">
            <div className="ds-row">
              <div className="btn-group" role="group" aria-label="Nástroje">
                <button className="btn btn--ghost btn--sm" type="button">
                  Kopírovat
                </button>
                <span className="btn-group__separator" aria-hidden />
                <button className="btn btn--ghost btn--sm" type="button">
                  Vložit
                </button>
                <span className="btn-group__separator" aria-hidden />
                <button className="btn btn--ghost btn--sm" type="button">
                  Vymazat
                </button>
              </div>
            </div>
          </Block>

          <Block label="Vertical group">
            <div className="ds-row">
              <div
                className="btn-group btn-group--vertical"
                role="group"
                aria-label="Navigace"
              >
                <button className="btn btn--outline" type="button">
                  Nahoru
                </button>
                <button className="btn btn--outline" type="button">
                  Doprostřed
                </button>
                <button className="btn btn--outline" type="button">
                  Dolů
                </button>
              </div>
            </div>
          </Block>

          <Block label="Menu (details/summary)">
            <div className="status-actions">
              <details className="more-menu" open>
                <summary aria-label="Více voleb">⋮</summary>
                <div className="more-menu__popup" role="menu">
                  <button className="btn btn--ghost" type="button" role="menuitem">
                    Reconnect
                  </button>
                </div>
              </details>
            </div>
          </Block>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="inputs"
        title="Inputs"
        hint="Komponenta .input inspirovaná shadcn/ui — slim border, accent focus ring. Velikosti sm/default/lg."
      >
        <div className="ds-stage" style={{ display: "grid", gap: "0.9rem", maxWidth: "32rem" }}>
          <Block label="Sizes">
            <input className="input input--sm" placeholder="Small input" defaultValue="" />
          </Block>
          <Block label="Default">
            <input className="input" placeholder="Default input" defaultValue="" />
          </Block>
          <Block label="Large">
            <input className="input input--lg" placeholder="Large input" defaultValue="" />
          </Block>
          <Block label="Focused (autofokus pro ukázku prstence)">
            <input className="input input--lg" placeholder="Focus state" autoFocus defaultValue="" />
          </Block>
          <Block label="Disabled">
            <input className="input" placeholder="Disabled" disabled defaultValue="" />
          </Block>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="status"
        title="Status indicators"
        hint="Stavová tečka mění barvu podle stavu spojení; connecting navíc pulzuje."
      >
        <div className="ds-stage">
          <div style={{ display: "grid", gap: "0.6rem" }}>
            {statusStates.map((state) => (
              <div className="status" key={state.key}>
                <span className={`dot dot--${state.key}`} aria-hidden />
                <span>{state.label}</span>
              </div>
            ))}
            <div className="status">
              <span className="dot dot--error" aria-hidden />
              <span>Error</span>
              <span className="status-error" title="Idle timeout">
                Idle timeout — připojení uzavřeno serverem
              </span>
            </div>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="forms"
        title="Forms & messages"
        hint="Vstupní obrazovka pro token a chybové hlášky."
      >
        <div className="ds-stage ds-row">
          <form className="token-form" onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="ds-token">Enter WebTerm token to connect</label>
            <input
              id="ds-token"
              name="token"
              type="password"
              placeholder="WEBTERM_TOKEN"
              autoComplete="off"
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

          <div className="message">
            <h2>Unauthorized</h2>
            <p>
              The server rejected the provided token. Update{" "}
              <code>WEBTERM_TOKEN</code> on the server or replace your token
              below.
            </p>
            <button type="button" className="btn btn--outline">
              Change token
            </button>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="command-menu"
        title="Command menu bar"
        hint="Horní lišta panelu terminálu: titulek, command trigger, stavová lišta a akce."
      >
        <div className="ds-stage">
          <div className="terminal-panel">
            <nav className="command-menu" aria-label="Panel terminálu">
              <div className="panel-title">Terminal</div>
              <div className="command-menu__spacer" aria-hidden />
              <div className="command-picker">
                <button className="command-picker__trigger" type="button">
                  <span>Commands</span>
                  <kbd className="kbd">Ctrl K</kbd>
                </button>
              </div>
              <div className="panel-statusbar">
                <div className="status">
                  <span className="dot dot--connected" aria-hidden />
                  <span>Connected</span>
                </div>
                <div className="status-actions">
                  <button
                    className="btn btn--outline btn--sm terminal-height-toggle"
                    type="button"
                  >
                    Full height
                  </button>
                  <details className="more-menu">
                    <summary aria-label="Více voleb">⋮</summary>
                  </details>
                </div>
              </div>
            </nav>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="command-palette"
        title="Command palette"
        hint="Vyskakovací panel se šablonami příkazů (Ctrl+K). Zde vykreslen napevno otevřený."
      >
        <div className="ds-stage">
          <div className="command-picker ds-popup-host">
            <div
              className="command-picker__popup"
              role="dialog"
              aria-label="Šablony příkazů pro správu webu"
            >
              <div className="command-palette__header">
                <div>
                  <strong>Šablony příkazů</strong>
                  <span>Fuzzy hledání • šipky pro výběr • Enter vloží příkaz</span>
                </div>
                <button className="command-palette__close kbd" type="button">
                  Esc
                </button>
              </div>

              <label className="command-search">
                <span>Hledat příkaz</span>
                <input
                  defaultValue=""
                  placeholder="cache, docker logs, mysql slow..."
                />
              </label>

              <div className="command-categories" aria-label="Kategorie příkazů">
                {sampleCategories.map(([name, count], index) => (
                  <button
                    key={name}
                    type="button"
                    className={name === "WordPress" ? "is-active" : undefined}
                  >
                    <span>{name}</span>
                    <em>{count}</em>
                    {index > 0 && <kbd className="kbd">Ctrl {index}</kbd>}
                  </button>
                ))}
              </div>

              <div className="command-results" role="listbox">
                <button className="command-option is-active" type="button" role="option">
                  <span className="command-option__topline">
                    <span className="command-option__label">WP cache flush</span>
                    <span className="command-option__category">WordPress</span>
                    <span className="command-option__insert">Vložit</span>
                  </span>
                  <span className="command-option__description">
                    Vyčistí objektovou cache WordPressu přes WP-CLI.
                  </span>
                  <span className="command-option__meta">
                    <code>wp cache flush</code>
                    <span className="command-tags">
                      <span>cache</span>
                      <span>wp-cli</span>
                      <span>safe</span>
                    </span>
                  </span>
                </button>
                <button className="command-option" type="button" role="option">
                  <span className="command-option__topline">
                    <span className="command-option__label">Docker ps</span>
                    <span className="command-option__category">Docker</span>
                    <span className="command-option__insert">Vložit</span>
                  </span>
                  <span className="command-option__description">
                    Kompaktní seznam běžících kontejnerů.
                  </span>
                  <span className="command-option__meta">
                    <code>docker ps --format 'table &#123;&#123;.Names&#125;&#125;'</code>
                    <span className="command-tags">
                      <span>containers</span>
                      <span>status</span>
                      <span>docker</span>
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          <Block label="Empty state">
            <div className="command-picker ds-popup-host">
              <div className="command-results" style={{ background: "var(--panel)" }}>
                <div className="command-empty">
                  Nic nenalezeno. Zkus třeba “cache”, “nginx” nebo “mysql”.
                </div>
              </div>
            </div>
          </Block>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="command-option"
        title="Command option states"
        hint="Jedna položka výsledku: výchozí vs. aktivní (zvýrazněná šipkami nebo myší)."
      >
        <div className="ds-stage">
          <div className="command-picker">
            <div className="command-results" style={{ background: "var(--panel)" }}>
              <Block label="Default">
                <button className="command-option" type="button">
                  <span className="command-option__topline">
                    <span className="command-option__label">MySQL processlist</span>
                    <span className="command-option__category">MySQL analytics</span>
                    <span className="command-option__insert">Vložit</span>
                  </span>
                  <span className="command-option__description">
                    Aktuálně běžící MySQL dotazy a jejich stav.
                  </span>
                  <span className="command-option__meta">
                    <code>mysql -e 'SHOW FULL PROCESSLIST\G'</code>
                    <span className="command-tags">
                      <span>mysql</span>
                      <span>queries</span>
                      <span>debug</span>
                    </span>
                  </span>
                </button>
              </Block>
              <Block label="Active / focused">
                <button className="command-option is-active" type="button">
                  <span className="command-option__topline">
                    <span className="command-option__label">Nginx config test</span>
                    <span className="command-option__category">Nginx stats</span>
                    <span className="command-option__insert">Vložit</span>
                  </span>
                  <span className="command-option__description">
                    Ověří syntaxi Nginx konfigurace před reloadem.
                  </span>
                  <span className="command-option__meta">
                    <code>sudo nginx -t</code>
                    <span className="command-tags">
                      <span>config</span>
                      <span>safe</span>
                      <span>nginx</span>
                    </span>
                  </span>
                </button>
              </Block>
            </div>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="terminal"
        title="Terminal screen"
        hint="Živý terminál vykresluje <Terminal/> z @wterm/react přes WASM a WebSocket. Zde je statická ukázka barev plochy (--term-bg / --term-line)."
      >
        <div className="ds-stage">
          <div className="terminal-card">
            <div className="ds-term">
              <span className="ds-term__prompt">user@host</span>
              <span className="ds-term__path"> ~/webterm</span> $ wp cache flush{"\n"}
              Success: The cache was flushed.{"\n"}
              <span className="ds-term__prompt">user@host</span>
              <span className="ds-term__path"> ~/webterm</span> $ docker ps{"\n"}
              NAMES        STATUS         PORTS{"\n"}
              webterm      Up 2 hours     127.0.0.1:3030-&gt;3030/tcp{"\n"}
              <span className="ds-term__prompt">user@host</span>
              <span className="ds-term__path"> ~/webterm</span> ${" "}
              <span className="ds-term__cursor">&nbsp;</span>
            </div>
          </div>
        </div>
      </Section>

      {/* ---------------------------------------------------------------- */}
      <Section
        id="legacy"
        title="Topbar & footer"
        hint="Tyto bloky jsou nadefinované v styles.css, ale aktuální App.tsx je nemontuje. Uvedeno pro úplnost."
      >
        <div className="ds-stage" style={{ display: "grid", gap: "1rem" }}>
          <div className="topbar">
            <div className="brand">
              <span className="logo">$_</span>
              <span>WebTerm</span>
            </div>
            <div className="actions">
              <details className="actions-menu">
                <summary>⋮</summary>
              </details>
            </div>
          </div>
          <div className="footer">
            <span>shell: /bin/bash</span>
            <span>cwd: /srv/webterm</span>
            <span>100×30</span>
            <span className="warn">Idle timeout 15 min</span>
          </div>
        </div>
      </Section>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <DesignSystem />
  </StrictMode>,
);
