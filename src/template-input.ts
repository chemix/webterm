import type { TemplateInput } from "./template-types";

/* Limity pro vstup šablon. Nejsou to bezpečnostní hranice v pravém slova
   smyslu (API je za tokenem), ale zabraňují tomu, aby si někdo omylem nebo
   naschvál uložil do SQLite megabajtový "label" a rozbil tím paletu. */
export const TEMPLATE_LIMITS = {
  label: 120,
  command: 4000,
  description: 2000,
  example: 2000,
  category: 60,
  tagCount: 20,
  tagLength: 40,
  shortcut: 20,
} as const;

/* Strop pro celé tělo requestu na /api/templates. Kontroluje se ještě před
   JSON.parse (viz readJsonBody v server.ts) → 413. */
export const MAX_TEMPLATE_BODY_BYTES = 64 * 1024;

function tooLong(value: string, limit: number): boolean {
  return value.length > limit;
}

/* Parser vstupu šablony. Přísný: cokoli mimo limity vrací null, což server
   překládá na HTTP 400. Délky se měří na hodnotě, která se opravdu ukládá
   (tedy po trim) — v UTF-16 code units, to na praktické limity stačí.
   Neznámá pole se ignorují (historické chování, zamčené testem). */
export function parseTemplateInput(body: unknown): TemplateInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;

  if (typeof b.label !== "string") return null;
  const label = b.label.trim();
  if (!label || tooLong(label, TEMPLATE_LIMITS.label)) return null;

  if (typeof b.command !== "string") return null;
  const command = b.command;
  if (!command.trim() || tooLong(command, TEMPLATE_LIMITS.command)) return null;

  const description = typeof b.description === "string" ? b.description : "";
  if (tooLong(description, TEMPLATE_LIMITS.description)) return null;

  const example = typeof b.example === "string" ? b.example : "";
  if (tooLong(example, TEMPLATE_LIMITS.example)) return null;

  const category = typeof b.category === "string" ? b.category : "";
  if (tooLong(category, TEMPLATE_LIMITS.category)) return null;

  /* tags: buď chybí, nebo je to pole samých neprázdných stringů. Dřív se
     non-string položky tiše zahazovaly; teď je to 400, ať klient ví, že
     poslal nesmysl. */
  let tags: string[] = [];
  if (b.tags !== undefined) {
    if (!Array.isArray(b.tags)) return null;
    if (b.tags.length > TEMPLATE_LIMITS.tagCount) return null;
    for (const tag of b.tags) {
      if (typeof tag !== "string") return null;
      if (!tag.trim()) return null;
      if (tooLong(tag, TEMPLATE_LIMITS.tagLength)) return null;
    }
    tags = b.tags as string[];
  }

  let shortcut: string | null = null;
  if (typeof b.shortcut === "string" && b.shortcut.trim()) {
    shortcut = b.shortcut.trim();
    if (tooLong(shortcut, TEMPLATE_LIMITS.shortcut)) return null;
  }

  return { label, command, description, example, category, tags, shortcut };
}
