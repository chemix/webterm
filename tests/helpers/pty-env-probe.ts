/* Pomocník pro tests/pty-session.test.ts. Spouští se jako samostatný `bun`
   proces, protože kanárky se musí do prostředí dostat *zvenčí* — proměnná
   nastavená v JS přes process.env se dětem nepředává, takže test uvnitř
   jednoho procesu by regresi nikdy nechytil.

   Otevře skutečné PTY, nechá v něm shell vypsat `env` a výstup pošle na
   stdout. Exit 2 = PTY se nepodařilo alokovat (test to bere jako skip). */
import { createPtySession, type PtySession } from "../../src/pty-session";

let output = "";
let exited = false;
let session: PtySession;

try {
  session = createPtySession({
    shell: "/bin/bash",
    cwd: "/tmp",
    cols: 120,
    rows: 40,
    onData: (data) => {
      output += data;
    },
    onExit: () => {
      exited = true;
    },
  });
} catch (err) {
  console.error(`pty-env-probe: spawn failed: ${err}`);
  process.exit(2);
}

session.write("env\nexit\n");

const deadline = Date.now() + 5000;
while (!exited && Date.now() < deadline) {
  await Bun.sleep(50);
}

session.kill();
await Bun.write(Bun.stdout, output);
process.exit(0);
