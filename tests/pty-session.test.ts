import { describe, expect, test } from "bun:test";
import { sanitizeEnv } from "../src/pty-session";

describe("sanitizeEnv", () => {
  test("strips WEBTERM_TOKEN and every other WEBTERM_* variable", () => {
    const env = sanitizeEnv({
      WEBTERM_TOKEN: "super-secret",
      WEBTERM_ALLOWED_ORIGINS: "https://example.test",
      WEBTERM_DB_PATH: "/var/lib/webterm.sqlite",
      WEBTERM_SHELL: "/bin/bash",
      PATH: "/usr/bin",
    });

    expect(env.WEBTERM_TOKEN).toBeUndefined();
    expect(env.WEBTERM_ALLOWED_ORIGINS).toBeUndefined();
    expect(env.WEBTERM_DB_PATH).toBeUndefined();
    expect(env.WEBTERM_SHELL).toBeUndefined();
    expect(Object.keys(env).some((k) => k.startsWith("WEBTERM_"))).toBe(false);
  });

  test("passes allowlisted keys through unchanged", () => {
    const env = sanitizeEnv({
      PATH: "/usr/bin:/bin",
      HOME: "/home/user",
      USER: "user",
      LOGNAME: "user",
      SHELL: "/bin/bash",
      LANG: "cs_CZ.UTF-8",
      LANGUAGE: "cs",
      TZ: "Europe/Prague",
      DISPLAY: ":0",
      WAYLAND_DISPLAY: "wayland-1",
      SSH_AUTH_SOCK: "/run/user/1000/keyring/ssh",
      DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus",
      EDITOR: "nvim",
      VISUAL: "nvim",
      PAGER: "less",
      TMPDIR: "/tmp",
    });

    expect(env.PATH).toBe("/usr/bin:/bin");
    expect(env.HOME).toBe("/home/user");
    expect(env.USER).toBe("user");
    expect(env.LOGNAME).toBe("user");
    expect(env.SHELL).toBe("/bin/bash");
    expect(env.LANG).toBe("cs_CZ.UTF-8");
    expect(env.LANGUAGE).toBe("cs");
    expect(env.TZ).toBe("Europe/Prague");
    expect(env.DISPLAY).toBe(":0");
    expect(env.WAYLAND_DISPLAY).toBe("wayland-1");
    expect(env.SSH_AUTH_SOCK).toBe("/run/user/1000/keyring/ssh");
    expect(env.DBUS_SESSION_BUS_ADDRESS).toBe("unix:path=/run/user/1000/bus");
    expect(env.EDITOR).toBe("nvim");
    expect(env.VISUAL).toBe("nvim");
    expect(env.PAGER).toBe("less");
    expect(env.TMPDIR).toBe("/tmp");
  });

  test("passes LC_* and XDG_* through by prefix", () => {
    const env = sanitizeEnv({
      LC_ALL: "cs_CZ.UTF-8",
      LC_TIME: "cs_CZ.UTF-8",
      XDG_RUNTIME_DIR: "/run/user/1000",
      XDG_CONFIG_HOME: "/home/user/.config",
    });

    expect(env.LC_ALL).toBe("cs_CZ.UTF-8");
    expect(env.LC_TIME).toBe("cs_CZ.UTF-8");
    expect(env.XDG_RUNTIME_DIR).toBe("/run/user/1000");
    expect(env.XDG_CONFIG_HOME).toBe("/home/user/.config");
  });

  test("drops everything else", () => {
    const env = sanitizeEnv({
      AWS_SECRET_ACCESS_KEY: "nope",
      NODE_ENV: "production",
      GITHUB_TOKEN: "ghp_x",
      DATABASE_URL: "postgres://user:pass@localhost/db",
      PATH: "/usr/bin",
    });

    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.NODE_ENV).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
    expect(Object.keys(env).sort()).toEqual(["COLORTERM", "PATH", "TERM"]);
  });

  test("forces TERM and defaults COLORTERM, keeping an inherited COLORTERM", () => {
    expect(sanitizeEnv({ TERM: "dumb" }).TERM).toBe("xterm-256color");
    expect(sanitizeEnv({}).COLORTERM).toBe("truecolor");
    expect(sanitizeEnv({ COLORTERM: "24bit" }).COLORTERM).toBe("24bit");
  });

  test("ignores undefined values", () => {
    const env = sanitizeEnv({ HOME: undefined, PATH: "/usr/bin" });
    expect("HOME" in env).toBe(false);
  });
});

/* Integrační test: sanitizeEnv sám o sobě nestačí (starší bun-pty zděděné
   prostředí jen doplňovalo), takže se ptáme skutečného shellu v PTY, co vidí.

   Musí to běžet v odděleném `bun` procesu: kanárky nastavené uvnitř testu
   přes process.env Bun dětem neexportuje, takže by test prošel i po návratu
   k děravé variantě. Tady jdou do prostředí potomka přes spawnSync({ env }),
   což je přesně ta cesta, kterou v produkci jede systemd env soubor. */
describe("createPtySession env isolation", () => {
  test("spawned shell sees neither WEBTERM_* nor unrelated secrets", () => {
    const probe = Bun.spawnSync(
      [process.execPath, "run", `${import.meta.dir}/helpers/pty-env-probe.ts`],
      {
        cwd: import.meta.dir,
        env: {
          ...process.env,
          WEBTERM_TOKEN: "canary-secret",
          WEBTERM_DB_PATH: "/canary/db.sqlite",
          MY_CANARY: "leaked-canary",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );

    if (probe.exitCode === 2) {
      console.warn(
        `[skip] PTY se v tomto prostředí nepodařilo alokovat, test přeskočen: ${probe.stderr.toString()}`,
      );
      return;
    }

    expect(probe.exitCode).toBe(0);
    const output = probe.stdout.toString();

    /* Kontrola, že shell opravdu doběhl a vypsal prostředí. */
    expect(output).toContain("HOME=");
    expect(output).toContain("TERM=xterm-256color");

    expect(output).not.toContain("canary-secret");
    expect(output).not.toContain("MY_CANARY");
    expect(output).not.toContain("leaked-canary");
    expect(output).not.toContain("WEBTERM_TOKEN");
    expect(output).not.toContain("WEBTERM_DB_PATH");
  }, 30_000);
});
