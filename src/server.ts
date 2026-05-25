import index from "./client/index.html";
import designSystem from "./client/design-system.html";
import { isAuthorized } from "./auth";
import { createPtySession, type PtySession } from "./pty-session";
import { encodeServerMessage, parseClientMessage } from "./protocol";

const host = Bun.env.WEBTERM_HOST ?? "127.0.0.1";
const port = Number(Bun.env.WEBTERM_PORT ?? "3030");
const idleTimeoutMs =
  Number(Bun.env.WEBTERM_IDLE_TIMEOUT_SECONDS ?? "900") * 1000;
const maxSessionMs =
  Number(Bun.env.WEBTERM_MAX_SESSION_SECONDS ?? "3600") * 1000;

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
    "/design-system": designSystem,
    "/healthz": () => Response.json({ ok: true }),
    "/wterm.wasm": () =>
      new Response(wasmFile, {
        headers: { "content-type": "application/wasm" },
      }),
  },
  fetch(req, server) {
    const url = new URL(req.url);

    if (url.pathname === "/pty") {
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
