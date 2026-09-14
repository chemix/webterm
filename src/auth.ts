/* Jediné místo, kde se rozhoduje o platnosti tokenu. Placeholder "change-me"
   je vždycky neplatný — i když je WEBTERM_TOKEN nastavený právě na něj —
   a nenastavený / prázdný očekávaný token odmítá všechno. */
export function isValidToken(
  presented: string | null | undefined,
  expected: string | undefined,
): boolean {
  if (!expected || expected === "change-me") return false;
  if (!presented || presented === "change-me") return false;
  return presented === expected;
}

export function isAuthorized(url: URL, expectedToken: string | undefined): boolean {
  return isValidToken(url.searchParams.get("token"), expectedToken);
}

/* Token z hlavičky `Authorization: Bearer <token>`. Schéma je case-insensitive,
   ale musí ho od tokenu dělit právě jedna mezera a token nesmí být prázdný. */
export function isAuthorizedRequest(
  req: Request,
  expected: string | undefined,
): boolean {
  const header = req.headers.get("authorization");
  if (!header) return false;

  const spaceAt = header.indexOf(" ");
  if (spaceAt < 0) return false;

  const scheme = header.slice(0, spaceAt);
  const token = header.slice(spaceAt + 1);
  if (scheme.toLowerCase() !== "bearer") return false;
  if (token.startsWith(" ")) return false;

  return isValidToken(token, expected);
}

/* Origin porovnáváme přesně (case-sensitive), jen s tolerancí jednoho
   koncového lomítka na obou stranách. Chybějící origin i doslovné "null"
   (sandboxed iframe, file://) jsou vždy odmítnuté. */
function normalizeOrigin(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

export function isAllowedOrigin(
  origin: string | null | undefined,
  allowlist: readonly string[],
): boolean {
  if (!origin) return false;
  const candidate = normalizeOrigin(origin.trim());
  if (!candidate || candidate === "null") return false;
  return allowlist.some((entry) => normalizeOrigin(entry.trim()) === candidate);
}
