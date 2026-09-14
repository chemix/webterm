import index from "./client/index.html";
import { isAllowedOrigin, isAuthorized, isAuthorizedRequest } from "./auth";
import { createPtySession, type PtySession } from "./pty-session";
import { encodeServerMessage, parseClientMessage } from "./protocol";
import { TemplatesStore, type TemplateInput } from "./templates-store";

const host = Bun.env.WEBTERM_HOST ?? "127.0.0.1";
const port = Number(Bun.env.WEBTERM_PORT ?? "3030");
const idleTimeoutMs =
  Number(Bun.env.WEBTERM_IDLE_TIMEOUT_SECONDS ?? "900") * 1000;
const maxSessionMs =
  Number(Bun.env.WEBTERM_MAX_SESSION_SECONDS ?? "3600") * 1000;
const dbPath = Bun.env.WEBTERM_DB_PATH ?? "./webterm.sqlite";

/* Origin allowlist pro /pty upgrade. Mimo produkci přidáváme loopback na
   aktuálním portu, ať jde dev instance otevřít z prohlížeče bez konfigurace. */
const allowedOrigins = (() => {
  const configured = (
    Bun.env.WEBTERM_ALLOWED_ORIGINS ?? "https://webterm.example.com"
  )
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (Bun.env.NODE_ENV !== "production") {
    configured.push(`http://127.0.0.1:${port}`, `http://localhost:${port}`);
  }

  return configured;
})();

const templatesStore = new TemplatesStore(dbPath);
const seeded = templatesStore.seedIfEmpty();
if (seeded > 0) {
  console.log(`[db] seeded ${seeded} templates into ${dbPath}`);
}

function jsonResponse(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(init.headers ?? {}),
    },
  });
}

function parseTemplateInput(body: unknown): TemplateInput | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.label !== "string" || !b.label.trim()) return null;
  if (typeof b.command !== "string" || !b.command.trim()) return null;
  const tags = Array.isArray(b.tags)
    ? b.tags.filter((t): t is string => typeof t === "string")
    : [];
  return {
    label: b.label.trim(),
    command: b.command,
    description: typeof b.description === "string" ? b.description : "",
    example: typeof b.example === "string" ? b.example : "",
    category: typeof b.category === "string" ? b.category : "",
    tags,
    shortcut:
      typeof b.shortcut === "string" && b.shortcut.trim()
        ? b.shortcut.trim()
        : null,
  };
}

async function handleTemplatesApi(
  req: Request,
  url: URL,
): Promise<Response | null> {
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/templates")) return null;

  if (!isAuthorizedRequest(req, Bun.env.WEBTERM_TOKEN)) {
    return jsonResponse({ error: "Unauthorized" }, { status: 401 });
  }

  const collectionPath = pathname === "/api/templates";
  const itemMatch = pathname.match(/^\/api\/templates\/(\d+)$/);

  if (collectionPath && req.method === "GET") {
    const includeDeleted = url.searchParams.get("include_deleted") === "1";
    return jsonResponse({ templates: templatesStore.list({ includeDeleted }) });
  }

  if (collectionPath && req.method === "POST") {
    const body = await req.json().catch(() => null);
    const input = parseTemplateInput(body);
    if (!input) return jsonResponse({ error: "Invalid body" }, { status: 400 });
    const created = templatesStore.create(input);
    return jsonResponse({ template: created }, { status: 201 });
  }

  if (itemMatch) {
    const id = Number(itemMatch[1]);

    if (req.method === "PATCH" || req.method === "PUT") {
      const body = await req.json().catch(() => null);
      const input = parseTemplateInput(body);
      if (!input)
        return jsonResponse({ error: "Invalid body" }, { status: 400 });
      const updated = templatesStore.update(id, input);
      if (!updated) return jsonResponse({ error: "Not found" }, { status: 404 });
      return jsonResponse({ template: updated });
    }

    if (req.method === "DELETE") {
      const deleted = templatesStore.softDelete(id);
      if (!deleted) return jsonResponse({ error: "Not found" }, { status: 404 });
      return jsonResponse({ template: deleted });
    }

    if (req.method === "POST" && url.searchParams.get("restore") === "1") {
      const restored = templatesStore.restore(id);
      if (!restored) return jsonResponse({ error: "Not found" }, { status: 404 });
      return jsonResponse({ template: restored });
    }
  }

  return jsonResponse({ error: "Method not allowed" }, { status: 405 });
}

type WsData = {
  pty: PtySession | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  maxTimer: ReturnType<typeof setTimeout> | null;
  remote: string;
};

function clearTimers(data: WsData) {
  if (data.idleTimer) {
    clearTimeout(data.idleTimer);
    data.idleTimer = null;
  }
  if (data.maxTimer) {
    clearTimeout(data.maxTimer);
    data.maxTimer = null;
  }
}

const wasmFile = Bun.file("node_modules/@wterm/core/wasm/wterm.wasm");

const server = Bun.serve<WsData>({
  hostname: host,
  port,
  routes: {
    "/": index,
    "/healthz": () => Response.json({ ok: true }),
    "/wterm.wasm": () =>
      new Response(wasmFile, {
        headers: { "content-type": "application/wasm" },
      }),
  },
  async fetch(req, server) {
    const url = new URL(req.url);

    const apiResponse = await handleTemplatesApi(req, url);
    if (apiResponse) return apiResponse;

    if (url.pathname === "/pty") {
      if (!isAllowedOrigin(req.headers.get("origin"), allowedOrigins)) {
        return new Response("Forbidden", { status: 403 });
      }

      if (!isAuthorized(url, Bun.env.WEBTERM_TOKEN)) {
        return new Response("Unauthorized", { status: 401 });
      }

      const upgraded = server.upgrade(req, {
        data: {
          pty: null,
          idleTimer: null,
          maxTimer: null,
          remote: req.headers.get("x-forwarded-for") ?? "local",
        } satisfies WsData,
      });
      return upgraded
        ? undefined
        : new Response("Upgrade failed", { status: 400 });
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      const cwd = Bun.env.WEBTERM_CWD ?? process.cwd();
      const shell = Bun.env.WEBTERM_SHELL ?? "/bin/bash";
      const cols = 100;
      const rows = 30;

      console.log(`[pty] open from=${ws.data.remote} shell=${shell} cwd=${cwd}`);

      const resetIdle = () => {
        if (ws.data.idleTimer) clearTimeout(ws.data.idleTimer);
        ws.data.idleTimer = setTimeout(() => {
          console.log("[pty] idle timeout reached, closing session");
          ws.send(
            encodeServerMessage({ type: "error", message: "Idle timeout" }),
          );
          ws.close(4000, "idle timeout");
        }, idleTimeoutMs);
      };

      ws.data.pty = createPtySession({
        shell,
        cwd,
        cols,
        rows,
        onData: (data) =>
          ws.send(encodeServerMessage({ type: "output", data })),
        onExit: ({ exitCode, signal }) => {
          ws.send(
            encodeServerMessage({
              type: "exit",
              code: exitCode ?? null,
              signal: signal != null ? String(signal) : null,
            }),
          );
          try {
            ws.close(1000, "pty exited");
          } catch {
            // ws may already be closed
          }
        },
      });

      ws.data.maxTimer = setTimeout(() => {
        console.log("[pty] max session reached, closing");
        ws.send(
          encodeServerMessage({
            type: "error",
            message: "Maximum session length reached",
          }),
        );
        ws.close(4001, "max session");
      }, maxSessionMs);

      resetIdle();
      ws.send(encodeServerMessage({ type: "ready", cols, rows, cwd }));
    },
    message(ws, raw) {
      const message = parseClientMessage(typeof raw === "string" ? raw : raw.toString());
      if (!message) {
        ws.send(
          encodeServerMessage({ type: "error", message: "Invalid message" }),
        );
        return;
      }

      if (message.type === "ping") {
        ws.send(encodeServerMessage({ type: "pong" }));
        return;
      }

      if (ws.data.idleTimer) {
        clearTimeout(ws.data.idleTimer);
        ws.data.idleTimer = setTimeout(() => {
          ws.send(
            encodeServerMessage({ type: "error", message: "Idle timeout" }),
          );
          ws.close(4000, "idle timeout");
        }, idleTimeoutMs);
      }

      if (message.type === "input") ws.data.pty?.write(message.data);
      if (message.type === "resize")
        ws.data.pty?.resize(message.cols, message.rows);
    },
    close(ws, code, reason) {
      console.log(
        `[pty] close from=${ws.data.remote} code=${code} reason=${reason || "(none)"}`,
      );
      clearTimers(ws.data);
      ws.data.pty?.kill();
      ws.data.pty = null;
    },
  },
});

console.log(`WebTerm listening on http://${server.hostname}:${server.port}`);
if (!Bun.env.WEBTERM_TOKEN || Bun.env.WEBTERM_TOKEN === "change-me") {
  console.warn(
    "[warn] WEBTERM_TOKEN is unset or default — /pty endpoint will reject all connections.",
  );
}
