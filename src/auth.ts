export function isAuthorized(url: URL, expectedToken: string | undefined): boolean {
  if (!expectedToken || expectedToken === "change-me") return false;
  return url.searchParams.get("token") === expectedToken;
}
