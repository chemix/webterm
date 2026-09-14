import index from "./client/index.html";
import { isAllowedOrigin, isAuthorizedRequest, isValidToken } from "./auth";
import { readIntEnv } from "./env";
import { createPtySession, type PtySession } from "./pty-session";
import { encodeServerMessage, parseClientMessage } from "./protocol";
import { MAX_TEMPLATE_BODY_BYTES, parseTemplateInput } from "./template-input";
import { TemplatesStore } from "./templates-store";

const host = Bun.env.WEBTERM_HOST ?? "127.0.0.1";
/* Číselné limity čte readIntEnv — nesmyslná hodnota shodí start s konkrétní
   hláškou místo toho, aby se tiše přepsala defaultem (viz src/env.ts). */
const port = readIntEnv("WEBTERM_PORT", 3030, { min: 1, max: 65535 });
const idleTimeoutMs =
  readIntEnv("WEBTERM_IDLE_TIMEOUT_SECONDS", 900, { min: 1, max: 86400 }) * 1000;
const maxSessionMs =
  readIntEnv("WEBTERM_MAX_SESSION_SECONDS", 3600, { min: 1, max: 86400 }) * 1000;
const maxSessions = readIntEnv("WEBTERM_MAX_SESSIONS", 5, { min: 1, max: 1000 });
const dbPath = Bun.env.WEBTERM_DB_PATH ?? "./webterm.sqlite";
/* Kolik času má klient na první frame `auth` po otevření WebSocketu. */
const authGraceMs = 5000;
/* Výstup z PTY drží relaci naživu (viz noteOutputActivity), ale idle timer
   kvůli tomu nepřenastavujeme častěji než jednou za tento interval —
   `tail -f` by jinak vytvářel setTimeout na každý řádek.

   Musí se odvozovat od idle timeoutu: pevných 10 s by při
   WEBTERM_IDLE_TIMEOUT_SECONDS < 10 znamenalo, že první povolený reset
   přijde až po vypršení timeru, a nepřetržitý výstup by relaci neudržel
   vůbec. Polovina timeoutu dává jistotu, že mezi dvěma resety je vždycky
   aspoň jedna rezerva navíc. */
const idleResetThrottleMs = Math.min(10_000, Math.floor(idleTimeoutMs / 2));

/* Strop pro data, která čekají ve vlastní frontě, když socket nestíhá.
   Není konfigurovatelný přes env — je to pojistka proti OOM, ne ladicí knob. */
const maxPendingBytes = 4 * 1024 * 1024;

/* Počet běžících PTY. Inkrementuje se až po úspěšném spawnu (tedy po auth),
   dekrementuje se přesně jednou v close() podle příznaku `counted`. */
let activeSessions = 0;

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

/* IP klienta: nginx posílá X-Forwarded-For (první položka je původní klient),
   jinak X-Real-IP, jinak socket. */
function clientIp(req: Request, server: Bun.Server<WsData>): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return server.requestIP(req)?.address ?? "unknown";
}

/* Jediné místo, kde se loguje odmítnutá autorizace. Token ani hlavičku
   Authorization sem nikdy nepředáváme — do logu patří jen důvod, IP a cesta. */
type AuthRejectionReason = "origin" | "token" | "timeout" | "frame-before-auth";

function logAuthRejection(
  reason: AuthRejectionReason,
  ip: string,
  path: string,
): void {
  console.warn(`[auth] rejected reason=${reason} from=${ip} path=${path}`);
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

/* Tělo requestu čteme s limitem: Content-Length (když ho klient pošle)
   odmítneme rovnou, jinak stopneme až po načtení textu. Streamovací kontrolu
   tady nemáme — proti opravdu velkému chunked tělu chrání Bun vlastním
   maxRequestBodySize a nginx client_max_body_size. */
type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; response: Response };

async function readJsonBody(req: Request): Promise<JsonBodyResult> {
  const tooLarge = (): JsonBodyResult => ({
    ok: false,
    response: jsonResponse({ error: "Payload too large" }, { status: 413 }),
  });
  const invalid = (): JsonBodyResult => ({
    ok: false,
    response: jsonResponse({ error: "Invalid body" }, { status: 400 }),
  });

  const declared = req.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > MAX_TEMPLATE_BODY_BYTES) {
      return tooLarge();
    }
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return invalid();
  }
  if (Buffer.byteLength(text) > MAX_TEMPLATE_BODY_BYTES) return tooLarge();

  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return invalid();
  }
}

async function handleTemplatesApi(
  req: Request,
  url: URL,
  server: Bun.Server<WsData>,
): Promise<Response | null> {
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/templates")) return null;

  if (!isAuthorizedRequest(req, Bun.env.WEBTERM_TOKEN)) {
    logAuthRejection("token", clientIp(req, server), pathname);
    return jsonResponse({ error: "Unauthorized" }, { status: 401 });
  }

  const collectionPath = pathname === "/api/templates";
  const itemMatch = pathname.match(/^\/api\/templates\/(\d+)$/);

  try {
    return await routeTemplatesApi(req, url, collectionPath, itemMatch);
  } catch (err) {
    /* Detail chyby SQLite patří do logu, ne do odpovědi. */
    console.error(`[db] templates API failed ${req.method} ${pathname}`, err);
    return jsonResponse({ error: "Internal error" }, { status: 500 });
  }
}

async function routeTemplatesApi(
  req: Request,
  url: URL,
  collectionPath: boolean,
  itemMatch: RegExpMatchArray | null,
): Promise<Response> {
  if (collectionPath && req.method === "GET") {
    const includeDeleted = url.searchParams.get("include_deleted") === "1";
    return jsonResponse({ templates: templatesStore.list({ includeDeleted }) });
  }

  if (collectionPath && req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body.ok) return body.response;
    const input = parseTemplateInput(body.value);
    if (!input) return jsonResponse({ error: "Invalid body" }, { status: 400 });
    const created = templatesStore.create(input);
    return jsonResponse({ template: created }, { status: 201 });
  }

  if (itemMatch) {
    const id = Number(itemMatch[1]);

    if (req.method === "PATCH" || req.method === "PUT") {
      const body = await readJsonBody(req);
      if (!body.ok) return body.response;
      const input = parseTemplateInput(body.value);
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
  authTimer: ReturnType<typeof setTimeout> | null;
  authed: boolean;
  /* true mezi úspěšným spawnem a close() — brání dvojímu dekrementu. */
  counted: boolean;
  /* Fronta výstupu, která se nevešla do socketu (viz sendOutput/drain). */
  pending: string[];
  pendingBytes: number;
  backpressured: boolean;
  /* Date.now() posledního přenastavení idle timeru — škrtí resety z výstupu. */
  lastIdleResetAt: number;
  remote: string;
  path: string;
};

function newWsData(remote: string, path: string): WsData {
  return {
    pty: null,
    idleTimer: null,
    maxTimer: null,
    authTimer: null,
    authed: false,
    counted: false,
    pending: [],
    pendingBytes: 0,
    backpressured: false,
    lastIdleResetAt: 0,
    remote,
    path,
  };
}

/* Jediné místo, kde se zapíná idle timer — volá ho startSession(), příchozí
   frame v message() i výstup z PTY. */
function resetIdle(ws: Bun.ServerWebSocket<WsData>): void {
  const data = ws.data;
  if (data.idleTimer) clearTimeout(data.idleTimer);
  data.lastIdleResetAt = Date.now();
  data.idleTimer = setTimeout(() => {
    console.log("[pty] idle timeout reached, closing session");
    ws.send(encodeServerMessage({ type: "error", message: "Idle timeout" }));
    ws.close(4000, "idle timeout");
  }, idleTimeoutMs);
}

/* "Idle" znamená bez vstupu *i* bez výstupu: dlouhý build nebo `tail -f`
   relaci drží naživu. Aby to neznamenalo nový setTimeout na každý chunk,
   timer se z výstupu přenastaví nejvýš jednou za idleResetThrottleMs.

   lastIdleResetAt posouvá *každý* reset (start relace i příchozí frame), takže
   po delším tichu je rozdíl vždycky větší než okno a první chunk timer
   přenastaví okamžitě. Před spawnem je idleTimer null a nulová počáteční
   hodnota se tím pádem nikdy neporovnává. */
function noteOutputActivity(ws: Bun.ServerWebSocket<WsData>): void {
  const data = ws.data;
  if (!data.idleTimer) return;
  if (Date.now() - data.lastIdleResetAt < idleResetThrottleMs) return;
  resetIdle(ws);
}

/* Výstup z PTY neposíláme naslepo: Bun vrací -1 (zpráva zařazena kvůli
   backpressure) nebo 0 (zahozena). Od první takové odpovědi jdou další chunky
   do vlastní fronty, kterou vyprázdní websocket.drain(). Když fronta přeteče,
   relaci ukončíme — radši zavřený terminál než OOM serveru. */
function sendOutput(ws: Bun.ServerWebSocket<WsData>, payload: string): void {
  const data = ws.data;

  if (!data.backpressured) {
    const result = ws.send(payload);
    if (result > 0) return;
    data.backpressured = true;
    /* -1 = Bun si zprávu podržel sám, do fronty ji už nedáváme (jinak by
       se odeslala dvakrát). 0 = zahozena, ta do fronty patří. */
    if (result === -1) return;
  }

  data.pending.push(payload);
  data.pendingBytes += Buffer.byteLength(payload);

  if (data.pendingBytes > maxPendingBytes) {
    console.warn(
      `[ws] output buffer overflow from=${data.remote} bytes=${data.pendingBytes}, closing`,
    );
    data.pending.length = 0;
    data.pendingBytes = 0;
    try {
      ws.send(
        encodeServerMessage({ type: "error", message: "Output buffer overflow" }),
      );
    } catch {
      // best effort — socket už nemusí brát data
    }
    /* Zavřít dřív než zabít PTY: kill() spustí onExit, který by socket
       stihl zavřít s 1000 a klient by důvod 4002 nikdy neviděl.
       PTY pak stejně ukončí close handler, kill() je jen pojistka. */
    ws.close(4002, "output buffer overflow");
    data.pty?.kill();
  }
}

function clearTimers(data: WsData) {
  if (data.idleTimer) {
    clearTimeout(data.idleTimer);
    data.idleTimer = null;
  }
  if (data.maxTimer) {
    clearTimeout(data.maxTimer);
    data.maxTimer = null;
  }
  if (data.authTimer) {
    clearTimeout(data.authTimer);
    data.authTimer = null;
  }
}

/* Odmítnutí WS spojení: klientovi pošleme `unauthorized` a zavřeme 4401. */
function rejectSocket(
  ws: Bun.ServerWebSocket<WsData>,
  reason: AuthRejectionReason,
): void {
  logAuthRejection(reason, ws.data.remote, ws.data.path);
  try {
    ws.send(encodeServerMessage({ type: "unauthorized" }));
  } catch {
    // socket už může být zavřený
  }
  ws.close(4401, "unauthorized");
}

/* Spuštění PTY relace. Volá se až po úspěšné autorizaci prvním framem. */
function startSession(ws: Bun.ServerWebSocket<WsData>): void {
  const cwd = Bun.env.WEBTERM_CWD ?? process.cwd();
  const shell = Bun.env.WEBTERM_SHELL ?? "/bin/bash";
  const cols = 100;
  const rows = 30;

  /* Kontrola v fetch() je z principu závodivá (PTY vzniká až po auth),
     takže strop ověřujeme ještě jednou těsně před spawnem. */
  if (activeSessions >= maxSessions) {
    console.warn(
      `[pty] session cap reached (${activeSessions}/${maxSessions}) from=${ws.data.remote}`,
    );
    try {
      ws.send(encodeServerMessage({ type: "error", message: "Too many sessions" }));
    } catch {
      // best effort
    }
    ws.close(4003, "too many sessions");
    return;
  }

  console.log(`[pty] open from=${ws.data.remote} shell=${shell} cwd=${cwd}`);

  /* Spawn může selhat (neexistující shell, vyčerpané PTY, chybějící cwd).
     Socket pak zůstane bez PTY a `counted` se nenastaví, takže close()
     nemá co uklízet ani co dekrementovat. */
  try {
    ws.data.pty = createPtySession({
      shell,
      cwd,
      cols,
      rows,
      onData: (data) => {
        noteOutputActivity(ws);
        sendOutput(ws, encodeServerMessage({ type: "output", data }));
      },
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
  } catch (err) {
    console.error("[pty] spawn failed", err);
    ws.data.pty = null;
    try {
      ws.send(
        encodeServerMessage({ type: "error", message: "Shell failed to start" }),
      );
    } catch {
      // best effort
    }
    ws.close(1011, "shell failed");
    return;
  }

  activeSessions += 1;
  ws.data.counted = true;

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

  resetIdle(ws);
  ws.send(encodeServerMessage({ type: "ready", cols, rows, cwd }));
}

const wasmFile = Bun.file("node_modules/@wterm/core/wasm/wterm.wasm");

const server = Bun.serve<WsData>({
  hostname: host,
  port,
  development: Bun.env.NODE_ENV !== "production",
  error(err) {
    console.error(err);
    return new Response("Internal error", { status: 500 });
  },
  routes: {
    "/": index,
    /* maxSessions je tu kvůli klientovi: neúspěšný upgrade prohlížeč hlásí
       jen jako "socket se neotevřel", tohle je jediný bezpečný způsob, jak
       pozná plný server od odmítnutého tokenu. */
    "/healthz": () =>
      Response.json({ ok: true, sessions: activeSessions, maxSessions }),
    /* Obsah wasm se mění jen s upgradem @wterm/core, a klient si na URL
       věší ?v=<verze balíčku> (viz terminal-panel.tsx), takže se smí
       cachovat natrvalo. Query string cestu routy neovlivňuje. */
    "/wterm.wasm": () =>
      new Response(wasmFile, {
        headers: {
          "content-type": "application/wasm",
          "cache-control": "public, max-age=31536000, immutable",
        },
      }),
  },
  async fetch(req, server) {
    const url = new URL(req.url);

    const apiResponse = await handleTemplatesApi(req, url, server);
    if (apiResponse) return apiResponse;

    if (url.pathname === "/pty") {
      const ip = clientIp(req, server);

      if (!isAllowedOrigin(req.headers.get("origin"), allowedOrigins)) {
        logAuthRejection("origin", ip, url.pathname);
        return new Response("Forbidden", { status: 403 });
      }

      /* Strop relací kontrolujeme ještě před upgradem, ať se plný server
         pozná i obyčejným GETem (klient to tak rozlišuje od odmítnutého
         tokenu). Definitivní kontrola je pak v startSession(). */
      if (activeSessions >= maxSessions) {
        console.warn(
          `[pty] upgrade refused, session cap ${activeSessions}/${maxSessions} from=${ip}`,
        );
        return new Response("Too many sessions", { status: 503 });
      }

      /* Token se tady nekontroluje — autorizuje až první frame `auth`
         na otevřeném socketu (viz websocket.open / websocket.message). */
      const upgraded = server.upgrade(req, {
        data: newWsData(ip, url.pathname),
      });
      return upgraded
        ? undefined
        : new Response("Upgrade failed", { status: 400 });
    }

    return new Response("Not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      /* PTY se nespouští dřív, než dorazí platný frame `auth`. Do té doby
         běží jen krátký authTimer — nepřihlášený socket nesmí držet shell. */
      ws.data.authTimer = setTimeout(() => {
        ws.data.authTimer = null;
        rejectSocket(ws, "timeout");
      }, authGraceMs);
    },
    message(ws, raw) {
      const text = typeof raw === "string" ? raw : raw.toString();
      const message = parseClientMessage(text);

      if (!ws.data.authed) {
        if (!message || message.type !== "auth") {
          rejectSocket(ws, "frame-before-auth");
          return;
        }
        if (!isValidToken(message.token, Bun.env.WEBTERM_TOKEN)) {
          rejectSocket(ws, "token");
          return;
        }
        if (ws.data.authTimer) {
          clearTimeout(ws.data.authTimer);
          ws.data.authTimer = null;
        }
        ws.data.authed = true;
        startSession(ws);
        return;
      }

      if (!message) {
        ws.send(
          encodeServerMessage({ type: "error", message: "Invalid message" }),
        );
        return;
      }

      // Opakovaný `auth` na už autorizovaném socketu ignorujeme.
      if (message.type === "auth") return;

      if (message.type === "ping") {
        ws.send(encodeServerMessage({ type: "pong" }));
        return;
      }

      /* Jen když už relace běží — socket bez PTY nemá co držet naživu. */
      if (ws.data.idleTimer) resetIdle(ws);

      if (message.type === "input") ws.data.pty?.write(message.data);
      if (message.type === "resize")
        ws.data.pty?.resize(message.cols, message.rows);
    },
    /* Socket se vyprázdnil — dopošleme, co čekalo ve frontě. */
    drain(ws) {
      const data = ws.data;
      while (data.pending.length > 0) {
        const chunk = data.pending[0]!;
        const result = ws.send(chunk);
        if (result === 0) return; // pořád nejde odeslat, zkusíme příště
        data.pending.shift();
        data.pendingBytes -= Buffer.byteLength(chunk);
        if (result === -1) return; // Bun ji přijal, ale backpressure trvá
      }
      data.pendingBytes = 0;
      data.backpressured = false;
    },
    close(ws, code, reason) {
      /* Sockety, které nikdy nedostaly PTY (odmítnutý token, timeout,
         plný server), logujeme pod [ws] — [pty] close znamená shell. */
      const prefix = ws.data.pty ? "[pty]" : "[ws]";
      console.log(
        `${prefix} close from=${ws.data.remote} code=${code} reason=${reason || "(none)"}`,
      );
      if (ws.data.counted) {
        ws.data.counted = false;
        activeSessions = Math.max(0, activeSessions - 1);
      }
      clearTimers(ws.data);
      ws.data.pending.length = 0;
      ws.data.pendingBytes = 0;
      ws.data.pty?.kill();
      ws.data.pty = null;
    },
  }
});

console.log(`WebTerm listening on http://${server.hostname}:${server.port}`);
if (!Bun.env.WEBTERM_TOKEN || Bun.env.WEBTERM_TOKEN === "change-me") {
  console.warn(
    "[warn] WEBTERM_TOKEN is unset or default — /pty endpoint will reject all connections.",
  );
}
