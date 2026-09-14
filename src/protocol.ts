export type ClientMessage =
  | { type: "auth"; token: string }
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "ping" };

export type ServerMessage =
  | { type: "output"; data: string }
  | { type: "ready"; cols: number; rows: number; cwd: string }
  | { type: "error"; message: string }
  | { type: "exit"; code: number | null; signal: string | null }
  | { type: "unauthorized" }
  | { type: "pong" };

export function parseClientMessage(raw: string): ClientMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;

  if (v.type === "auth" && typeof v.token === "string" && v.token.length > 0) {
    return { type: "auth", token: v.token };
  }
  if (v.type === "input" && typeof v.data === "string") {
    return { type: "input", data: v.data };
  }
  if (
    v.type === "resize" &&
    Number.isInteger(v.cols) &&
    Number.isInteger(v.rows) &&
    (v.cols as number) > 0 &&
    (v.rows as number) > 0
  ) {
    return { type: "resize", cols: v.cols as number, rows: v.rows as number };
  }
  if (v.type === "ping") {
    return { type: "ping" };
  }

  return null;
}

export function encodeServerMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}
