import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Template, TemplateInput } from "../template-types";

type Props = {
  token: string;
  templates: Template[];
  knownCategories: string[];
  onClose: () => void;
  onChanged: () => void;
};

type FormState = {
  label: string;
  command: string;
  description: string;
  example: string;
  category: string;
  tagsRaw: string;
  shortcut: string;
};

const emptyForm: FormState = {
  label: "",
  command: "",
  description: "",
  example: "",
  category: "",
  tagsRaw: "",
  shortcut: "",
};

function templateToForm(template: Template): FormState {
  return {
    label: template.label,
    command: template.command,
    description: template.description,
    example: template.example,
    category: template.category,
    tagsRaw: template.tags.join(", "),
    shortcut: template.shortcut ?? "",
  };
}

function formToInput(form: FormState): TemplateInput {
  return {
    label: form.label.trim(),
    command: form.command,
    description: form.description.trim(),
    example: form.example.trim(),
    category: form.category.trim(),
    tags: form.tagsRaw
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t.length > 0),
    shortcut: form.shortcut.trim() || null,
  };
}

function tokenizedUrl(path: string, token: string, extras?: Record<string, string>) {
  const url = new URL(path, window.location.origin);
  url.searchParams.set("token", token);
  if (extras) for (const [k, v] of Object.entries(extras)) url.searchParams.set(k, v);
  return url.toString();
}

export function TemplatesModal({ token, templates: liveTemplates, knownCategories, onClose, onChanged }: Props) {
  const [allTemplates, setAllTemplates] = useState<Template[]>(liveTemplates);
  const [selectedId, setSelectedId] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const refreshList = useCallback(async () => {
    try {
      const res = await fetch(tokenizedUrl("/api/templates", token));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { templates: Template[] };
      setAllTemplates(body.templates);
      return body.templates;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, [token]);

  /* Když se v parent komponentě obnoví seznam šablon, převezmeme ho —
     drží to modal v sync s command palette mezi save/delete cykly. */
  useEffect(() => {
    setAllTemplates(liveTemplates);
  }, [liveTemplates]);

  const visibleTemplates = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return allTemplates.filter((tpl) => {
      if (tpl.deletedAt) return false;
      if (!q) return true;
      return (
        tpl.label.toLowerCase().includes(q) ||
        tpl.command.toLowerCase().includes(q) ||
        tpl.category.toLowerCase().includes(q) ||
        tpl.tags.join(" ").toLowerCase().includes(q)
      );
    });
  }, [allTemplates, filter]);

  const beginNew = () => {
    setSelectedId("new");
    setForm(emptyForm);
    setError(null);
    requestAnimationFrame(() => labelInputRef.current?.focus());
  };

  const beginEdit = (template: Template) => {
    setSelectedId(template.id);
    setForm(templateToForm(template));
    setError(null);
  };

  /* ESC zavře. Klik mimo dialog taky. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleOverlayMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === overlayRef.current) onClose();
  };

  const handleSave = async () => {
    const input = formToInput(form);
    if (!input.label || !input.command) {
      setError("Label i příkaz musí být vyplněné.");
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const isNew = selectedId === "new" || selectedId === null;
      const url = isNew
        ? tokenizedUrl("/api/templates", token)
        : tokenizedUrl(`/api/templates/${selectedId}`, token);
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      const body = (await res.json()) as { template: Template };
      const refreshed = await refreshList();
      setSelectedId(body.template.id);
      if (refreshed) {
        const fresh = refreshed.find((t) => t.id === body.template.id);
        if (fresh) setForm(templateToForm(fresh));
      }
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSoftDelete = async () => {
    if (selectedId === null || selectedId === "new") return;
    setIsSaving(true);
    setError(null);
    try {
      const res = await fetch(tokenizedUrl(`/api/templates/${selectedId}`, token), {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await refreshList();
      setSelectedId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  };

  const isEditingNew = selectedId === "new";

  return (
    <div
      className="templates-modal__overlay"
      ref={overlayRef}
      onMouseDown={handleOverlayMouseDown}
      role="dialog"
      aria-modal="true"
      aria-label="Správa šablon"
    >
      <div className="templates-modal">
        <header className="templates-modal__header">
          <h2>Templates</h2>
          <button
            type="button"
            className="templates-modal__close"
            onClick={onClose}
            aria-label="Zavřít"
            title="Zavřít (Esc)"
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
        </header>

        <div className="templates-modal__body">
          <aside className="templates-modal__list">
            <div className="templates-modal__list-tools">
              <input
                className="input"
                type="search"
                placeholder="Filtruj šablony"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Filtr šablon"
              />
              <button type="button" className="btn btn--outline btn--sm" onClick={beginNew}>
                + Nová
              </button>
            </div>

            <div className="templates-modal__items" role="listbox" aria-label="Seznam šablon">
              {visibleTemplates.length === 0 && (
                <div className="templates-modal__empty">Žádné šablony</div>
              )}
              {visibleTemplates.map((tpl) => {
                const isActive = selectedId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`templates-modal__item${isActive ? " is-active" : ""}`}
                    onClick={() => beginEdit(tpl)}
                  >
                    <span className="templates-modal__item-label">{tpl.label}</span>
                    <span className="templates-modal__item-meta">
                      {tpl.category && <em>{tpl.category}</em>}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="templates-modal__editor">
            {selectedId === null ? (
              <div className="templates-modal__placeholder">
                <p>Vyber šablonu vlevo nebo přidej novou.</p>
                <button type="button" className="btn btn--default" onClick={beginNew}>
                  + Nová šablona
                </button>
              </div>
            ) : (
              <form
                className="templates-modal__form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSave();
                }}
              >
                <datalist id="templates-modal__categories">
                  {knownCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>

                <label className="templates-modal__field">
                  <span>Label *</span>
                  <input
                    ref={labelInputRef}
                    className="input"
                    value={form.label}
                    onChange={(e) => setForm({ ...form, label: e.target.value })}
                    required
                  />
                </label>

                <label className="templates-modal__field">
                  <span>Příkaz *</span>
                  <textarea
                    className="input templates-modal__textarea"
                    value={form.command}
                    onChange={(e) => setForm({ ...form, command: e.target.value })}
                    rows={3}
                    required
                  />
                </label>

                <label className="templates-modal__field">
                  <span>Popis</span>
                  <input
                    className="input"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </label>

                <label className="templates-modal__field">
                  <span>Zobrazený příklad</span>
                  <input
                    className="input"
                    placeholder="Zkrácený příkaz pro náhled v paletě"
                    value={form.example}
                    onChange={(e) => setForm({ ...form, example: e.target.value })}
                  />
                </label>

                <div className="templates-modal__row">
                  <label className="templates-modal__field">
                    <span>Kategorie</span>
                    <input
                      className="input"
                      list="templates-modal__categories"
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                    />
                  </label>
                  <label className="templates-modal__field">
                    <span>Klávesová zkratka</span>
                    <input
                      className="input"
                      placeholder="např. ⌘1"
                      value={form.shortcut}
                      onChange={(e) => setForm({ ...form, shortcut: e.target.value })}
                    />
                  </label>
                </div>

                <label className="templates-modal__field">
                  <span>Tagy <em className="templates-modal__hint">(oddělené čárkou)</em></span>
                  <input
                    className="input"
                    value={form.tagsRaw}
                    onChange={(e) => setForm({ ...form, tagsRaw: e.target.value })}
                  />
                </label>

                {error && <div className="templates-modal__error">{error}</div>}

                <div className="templates-modal__actions">
                  <button
                    type="submit"
                    className="btn btn--default"
                    disabled={isSaving}
                  >
                    {isEditingNew ? "Vytvořit" : "Uložit"}
                  </button>
                  {!isEditingNew && (
                    <button
                      type="button"
                      className="btn btn--outline templates-modal__danger"
                      onClick={() => void handleSoftDelete()}
                      disabled={isSaving}
                    >
                      Smazat
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
