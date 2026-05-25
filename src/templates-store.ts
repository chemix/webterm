import { Database } from "bun:sqlite";
import { seedTemplates } from "./seed-templates";
import type { Template, TemplateInput } from "./template-types";

export type { Template, TemplateInput } from "./template-types";

type Row = {
  id: number;
  label: string;
  command: string;
  description: string;
  example: string;
  category: string;
  tags: string;
  shortcut: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

function rowToTemplate(row: Row): Template {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags);
    if (Array.isArray(parsed)) tags = parsed.filter((t) => typeof t === "string");
  } catch {
    // Tag column is a defensively-typed JSON string; keep an empty array on
    // corruption rather than crashing the whole list endpoint.
  }
  return {
    id: row.id,
    label: row.label,
    command: row.command,
    description: row.description,
    example: row.example,
    category: row.category,
    tags,
    shortcut: row.shortcut,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export class TemplatesStore {
  private db: Database;

  constructor(path: string) {
    this.db = new Database(path, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        command TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        example TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        shortcut TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
      );
    `);
  }

  seedIfEmpty(): number {
    const row = this.db
      .query<{ count: number }, []>("SELECT COUNT(*) AS count FROM templates")
      .get();
    if (row && row.count > 0) return 0;

    const now = Math.floor(Date.now() / 1000);
    const stmt = this.db.prepare(`
      INSERT INTO templates (label, command, description, example, category, tags, shortcut, created_at, updated_at)
      VALUES ($label, $command, $description, $example, $category, $tags, $shortcut, $createdAt, $updatedAt)
    `);
    const insertMany = this.db.transaction((items: typeof seedTemplates) => {
      for (const item of items) {
        stmt.run({
          $label: item.label,
          $command: item.command,
          $description: item.description,
          $example: item.example,
          $category: item.category,
          $tags: JSON.stringify(item.tags),
          $shortcut: item.shortcut ?? null,
          $createdAt: now,
          $updatedAt: now,
        });
      }
    });
    insertMany(seedTemplates);
    return seedTemplates.length;
  }

  list(options: { includeDeleted?: boolean } = {}): Template[] {
    const sql = options.includeDeleted
      ? "SELECT * FROM templates ORDER BY id ASC"
      : "SELECT * FROM templates WHERE deleted_at IS NULL ORDER BY id ASC";
    return this.db.query<Row, []>(sql).all().map(rowToTemplate);
  }

  get(id: number): Template | null {
    const row = this.db
      .query<Row, [number]>("SELECT * FROM templates WHERE id = ?")
      .get(id);
    return row ? rowToTemplate(row) : null;
  }

  create(input: TemplateInput): Template {
    const now = Math.floor(Date.now() / 1000);
    const result = this.db
      .prepare(
        `INSERT INTO templates (label, command, description, example, category, tags, shortcut, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.label,
        input.command,
        input.description ?? "",
        input.example ?? "",
        input.category ?? "",
        JSON.stringify(input.tags ?? []),
        input.shortcut ?? null,
        now,
        now,
      );
    const id = Number(result.lastInsertRowid);
    const created = this.get(id);
    if (!created) throw new Error("Insert succeeded but template not found");
    return created;
  }

  update(id: number, input: TemplateInput): Template | null {
    const existing = this.get(id);
    if (!existing) return null;
    const now = Math.floor(Date.now() / 1000);
    this.db
      .prepare(
        `UPDATE templates
         SET label = ?, command = ?, description = ?, example = ?, category = ?, tags = ?, shortcut = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.label,
        input.command,
        input.description ?? "",
        input.example ?? "",
        input.category ?? "",
        JSON.stringify(input.tags ?? []),
        input.shortcut ?? null,
        now,
        id,
      );
    return this.get(id);
  }

  softDelete(id: number): Template | null {
    const existing = this.get(id);
    if (!existing) return null;
    const now = Math.floor(Date.now() / 1000);
    this.db
      .prepare("UPDATE templates SET deleted_at = ?, updated_at = ? WHERE id = ?")
      .run(now, now, id);
    return this.get(id);
  }

  restore(id: number): Template | null {
    const existing = this.get(id);
    if (!existing) return null;
    const now = Math.floor(Date.now() / 1000);
    this.db
      .prepare("UPDATE templates SET deleted_at = NULL, updated_at = ? WHERE id = ?")
      .run(now, id);
    return this.get(id);
  }
}
