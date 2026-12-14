import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version as wtermVersion } from "../node_modules/@wterm/core/package.json";
import type { ServerMessage } from "../src/protocol";

const token = "integration-test-token";
let base: string;
let origin: string;
let dir: string;
let child: ReturnType<typeof Bun.spawn>;
const sockets = new Set<WebSocket>();

async function until(check: () => boolean | Promise<boolean>, label: string) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await Bun.sleep(20);
  }
  throw new Error(`Timed out: ${label}`);
}

beforeAll(async () => {
  // Ask the OS for a free port; never bind the production or manual QA port.
  const reservation = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = reservation.port!;
  reservation.stop(true);
  base = origin = `http://127.0.0.1:${port}`;
  dir = mkdtempSync(join(tmpdir(), "webterm-integration-"));
  child = Bun.spawn([process.execPath, "src/server.ts"], {
    cwd: join(import.meta.dir, ".."),
    env: {
      ...process.env,
      NODE_ENV: "production",
      WEBTERM_HOST: "127.0.0.1",
      WEBTERM_PORT: String(port),
      WEBTERM_TOKEN: token,
      WEBTERM_ALLOWED_ORIGINS: origin,
      WEBTERM_DB_PATH: join(dir, "templates.sqlite"),
      WEBTERM_CWD: dir,
      WEBTERM_SHELL: "/bin/bash",
      WEBTERM_MAX_SESSIONS: "5",
      WEBTERM_IDLE_TIMEOUT_SECONDS: "60",
      WEBTERM_MAX_SESSION_SECONDS: "60",
    },
    stdout: "ignore",
    stderr: "inherit",
  });
  await until(async () => {
    if (child.exitCode !== null) throw new Error(`Server exited: ${child.exitCode}`);
    return fetch(`${base}/healthz`).then(r => r.ok).catch(() => false);
  }, "server startup");
});

afterAll(async () => {
  for (const ws of sockets) ws.close();
  if (child) {
    child.kill();
    await child.exited;
  }
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function connect() {
  // DOM typings hide Bun's extra constructor overload for request headers.
  const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;
  const ws = new BunWebSocket(base.replace("http:", "ws:") + "/pty", { headers: { Origin: origin } });
  sockets.add(ws);
  const frames: ServerMessage[] = [];
  let closed: number | undefined;
  ws.addEventListener("message", e => frames.push(JSON.parse(String(e.data))));
  ws.addEventListener("close", e => { closed = e.code; sockets.delete(ws); });
  await until(() => ws.readyState === WebSocket.OPEN, "WebSocket open");
  return {
    ws, frames,
    send: (value: unknown) => ws.send(JSON.stringify(value)),
    frame: async (type: ServerMessage["type"]) => {
      await until(() => frames.some(f => f.type === type), `frame ${type}`);
      return frames.find(f => f.type === type)!;
    },
    closed: async () => { await until(() => closed !== undefined, "WebSocket close"); return closed; },
  };
}

test("production HTML bundle, referenced JS/CSS and versioned WASM are served", async () => {
  const page = await fetch(base);
  expect(page.status).toBe(200);
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)].map(m => m[1]!);
  expect(assets.some(a => a.endsWith(".js"))).toBe(true);
  expect(assets.some(a => a.endsWith(".css"))).toBe(true);
  for (const asset of assets) expect((await fetch(new URL(asset, base))).status).toBe(200);
  const wasmPath = `/wterm.wasm?v=${wtermVersion}`;
  const wasm = await fetch(new URL(wasmPath, base));
  expect(wasm.status).toBe(200);
  expect(wasm.headers.get("content-type")).toBe("application/wasm");
  expect(WebAssembly.validate(await wasm.arrayBuffer())).toBe(true);
});

test("templates require Bearer auth and persist create/update/delete/restore", async () => {
  expect((await fetch(`${base}/api/templates`)).status).toBe(401);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const request = (path: string, method: string, body?: unknown) => fetch(`${base}/api/templates${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const created = await request("", "POST", { label: "Update probe", command: "printf test" });
  expect(created.status).toBe(201);
  const { template } = await created.json();
  const path = `/${template.id}`;
  expect((await request(path, "PATCH", { label: "Updated probe", command: "pwd" })).status).toBe(200);
  const listed = await request("", "GET").then(r => r.json());
  expect(listed.templates.find((t: { id: number }) => t.id === template.id).label).toBe("Updated probe");
  expect((await request(path, "DELETE")).status).toBe(200);
  const deleted = await request("", "GET").then(r => r.json());
  expect(deleted.templates.some((t: { id: number }) => t.id === template.id)).toBe(false);
  expect((await request(`${path}?restore=1`, "POST")).status).toBe(200);
  const restored = await request("", "GET").then(r => r.json());
  expect(restored.templates.some((t: { id: number }) => t.id === template.id)).toBe(true);
});

test("PTY rejects disallowed Origin before upgrading", async () => {
  expect((await fetch(`${base}/pty`, { headers: { Origin: "https://invalid.example" } })).status).toBe(403);
});

test("PTY rejects invalid token without allocating a shell", async () => {
  const c = await connect();
  c.send({ type: "auth", token: "wrong" });
  expect(await c.frame("unauthorized")).toEqual({ type: "unauthorized" });
  expect(await c.closed()).toBe(4401);
  expect((await fetch(`${base}/healthz`).then(r => r.json())).sessions).toBe(0);
});

test("PTY rejects input sent before auth", async () => {
  const c = await connect();
  c.send({ type: "input", data: "echo unsafe\n" });
  await c.frame("unauthorized");
  expect(await c.closed()).toBe(4401);
});

test("authenticated PTY handles heartbeat, resize, UTF-8 output and shell exit", async () => {
  const c = await connect();
  c.send({ type: "auth", token });
  expect(await c.frame("ready")).toMatchObject({ cwd: dir });
  expect((await fetch(`${base}/healthz`).then(r => r.json())).sessions).toBe(1);
  c.send({ type: "ping" });
  await c.frame("pong");
  c.send({ type: "resize", cols: 111, rows: 37 });
  // Octal escapes keep the expected output out of the PTY's echoed input.
  c.send({ type: "input", data: "stty size; printf '\\125\\120\\104\\101\\124\\105\\137\\117\\113 česky\\n'\n" });
  await until(() => c.frames.filter(f => f.type === "output").map(f => f.data).join("").includes("UPDATE_OK česky"), "shell UTF-8 output");
  expect(c.frames.filter(f => f.type === "output").map(f => f.data).join("")).toContain("37 111");
  c.send({ type: "input", data: "exit 7\n" });
  expect(await c.frame("exit")).toMatchObject({ code: 7 });
  expect(await c.closed()).toBe(1000);
  await until(async () => (await fetch(`${base}/healthz`).then(r => r.json())).sessions === 0, "session cleanup");
});
