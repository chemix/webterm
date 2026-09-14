/* Čtení číselných proměnných prostředí. Nečitelná hodnota není důvod tiše
   spadnout na default — to jenom skryje překlep v systemd env souboru a limit
   pak platí jiný, než si člověk myslí. Proto se při startu rovnou vyhodí
   výjimka s konkrétní hláškou. */

export type IntEnvRange = {
  min: number;
  max: number;
};

/* Pure: zdroj proměnných je parametr, takže se to dá testovat bez
   sahání na Bun.env. Nenastavená proměnná (undefined) → default;
   nastavená, ale nesmyslná (prázdná, nečíselná, desetinná, mimo rozsah)
   → Error. */
export function readIntEnv(
  name: string,
  defaultValue: number,
  range: IntEnvRange,
  env: Record<string, string | undefined> = Bun.env,
): number {
  const raw = env[name];
  if (raw === undefined) return defaultValue;

  const reject = (): never => {
    throw new Error(
      `${name} must be an integer between ${range.min} and ${range.max}, got ${JSON.stringify(raw)}`,
    );
  };

  /* Number() sám o sobě bere i "0x10", "1e3", "3.0", "+5" nebo " 12\n" —
     v konfiguračním souboru je každá taková hodnota spíš překlep než záměr,
     takže povolujeme jen čistě desítkový zápis (volitelné minus). Okolní
     bílé znaky tolerujeme (systemd env soubory je snadno zavlečou) a vedoucí
     nuly taky, protože "007" nemá žádné jiné rozumné čtení než 7. */
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) reject();

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed)) reject();
  if (parsed < range.min || parsed > range.max) reject();

  return parsed;
}
