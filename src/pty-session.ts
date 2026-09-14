import { accessSync, constants, existsSync } from "node:fs";
import { spawn, type IPty } from "bun-pty";

export type PtySession = {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
};

export type PtySessionOptions = {
  shell: string;
  cwd: string;
  cols: number;
  rows: number;
  onData(data: string): void;
  onExit(exit: { exitCode: number; signal?: number | string }): void;
};

/* Proměnné, které smí projít do shellu. Allowlist, ne blocklist: server
   běží pod systemd unitou, jejíž prostředí obsahuje WEBTERM_TOKEN a další
   tajemství, a ta nesmí skončit v `env` uvnitř terminálu. */
const ENV_ALLOWLIST = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LANGUAGE",
  "TZ",
  "TERM",
  "COLORTERM",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "SSH_AUTH_SOCK",
  "DBUS_SESSION_BUS_ADDRESS",
  "EDITOR",
  "VISUAL",
  "PAGER",
  "TMPDIR",
]);

const ENV_ALLOWED_PREFIXES = ["LC_", "XDG_"];

export function sanitizeEnv(
  source: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (typeof v !== "string") continue;
    /* WEBTERM_* padá vždycky, i kdyby se někdy dostalo na allowlist. */
    if (k.startsWith("WEBTERM_")) continue;
    if (
      ENV_ALLOWLIST.has(k) ||
      ENV_ALLOWED_PREFIXES.some((prefix) => k.startsWith(prefix))
    ) {
      out[k] = v;
    }
  }
  out.TERM = "xterm-256color";
  out.COLORTERM ??= "truecolor";
  return out;
}

/* `env` použijeme jako spouštěč shellu (viz createPtySession). Cestu hledáme
   staticky — na této Arch mašině je /usr/bin/env, /bin/env je symlink na
   totéž; poslední možnost je nechat rozhodnutí na PATH. */
const envBin = ["/usr/bin/env", "/bin/env"].find((p) => existsSync(p)) ?? "env";

export function createPtySession(options: PtySessionOptions): PtySession {
  /* Shell si ověříme sami: od chvíle, kdy ho spouští `env`, by nesmyslná
     cesta prošla spawnem a spadla až uvnitř dítěte (exit 127). Takhle
     zůstává "nejde spustit shell" chybou spawnu, na kterou umí server
     odpovědět framem `error` a zavřením 1011. */
  if (options.shell.includes("/")) {
    try {
      accessSync(options.shell, constants.X_OK);
    } catch {
      throw new Error(`Shell is not executable: ${options.shell}`);
    }
  }

  const env = sanitizeEnv(process.env);

  /* bun-pty volbu `env` do zděděného prostředí jen *přimíchá* — nativní část
     ho nenahrazuje, takže samotný allowlist by byl k ničemu a WEBTERM_TOKEN
     by v shellu byl vidět. Shell proto spouštíme přes `env -i`, které
     prostředí opravdu vyprázdní a hned se exekne pryč: v PTY tak zůstane
     přímo bash (stejné chování, stejné exit kódy, stejné cwd). */
  const child: IPty = spawn(
    envBin,
    ["-i", ...Object.entries(env).map(([k, v]) => `${k}=${v}`), options.shell],
    {
      name: "xterm-256color",
      cols: options.cols,
      rows: options.rows,
      cwd: options.cwd,
      // `env` záměrně nepředáváme — `-i` ho stejně zahodí.
    },
  );

  child.onData(options.onData);
  child.onExit(options.onExit);

  return {
    write: (data) => {
      try {
        child.write(data);
      } catch {
        // PTY may already be closed.
      }
    },
    resize: (cols, rows) => {
      try {
        child.resize(cols, rows);
      } catch {
        // PTY may already be closed.
      }
    },
    kill: () => {
      try {
        child.kill();
      } catch {
        // PTY may already be dead.
      }
    },
  };
}
