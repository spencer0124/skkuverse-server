export function firstPartyOrigin(startUrl: string, origins: readonly string[]): string | null {
  if (!URL.canParse(startUrl)) return null;
  const { origin } = new URL(startUrl);
  return origins.includes(origin) ? origin : null;
}
