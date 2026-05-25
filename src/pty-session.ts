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

function sanitizeEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === "string") out[k] = v;
  }
  out.TERM = "xterm-256color";
  return out;
}

export function createPtySession(options: PtySessionOptions): PtySession {
  const child: IPty = spawn(options.shell, [], {
    name: "xterm-256color",
    cols: options.cols,
    rows: options.rows,
    cwd: options.cwd,
    env: sanitizeEnv(process.env),
  });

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
