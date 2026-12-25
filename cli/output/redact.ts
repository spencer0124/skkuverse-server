const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g;
const CONNECTION_STRING = /mongodb(?:\+srv)?:\/\/\S*/g;
const REDACTED = "<redacted>";

export const holdsConnectionString = (text: string): boolean => text.search(CONNECTION_STRING) !== -1;

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Takes a connection string's user, password and hosts out of a text. With `mongodb+srv` a driver error names the
 * replica hosts the SRV record resolved to, so every host under the SRV host's parent domain goes too.
 */
export function redactorFor(url: string | undefined, keys: ReadonlyArray<string | undefined> = []): (text: string) => string {
  const secrets = new Set<string>([url, ...keys, ...keys.map((key) => key && decoded(key))].filter((secret) => secret !== undefined));
  const patterns: RegExp[] = [];
  const match = /^mongodb(\+srv)?:\/\/(?:([^@/]*)@)?([^/?#]*)/.exec(url ?? "");
  if (match) {
    const [, srv, credentials = "", hosts = ""] = match;
    const [user = "", ...passwordParts] = credentials.split(":");
    for (const name of new Set([user, decoded(user)].filter(Boolean))) patterns.push(new RegExp(`${escapeRegExp(name)}(?=[:@])`, "g"));
    for (const part of [passwordParts.join(":"), ...passwordParts]) [part, decoded(part)].forEach((each) => secrets.add(each));
    for (const host of hosts.split(",")) [host, host.replace(/:[^:]*$/, "")].forEach((each) => secrets.add(each));
    const parent = srv ? hosts.replace(/:[^:]*$/, "").split(".").slice(1).join(".") : "";
    if (parent.includes(".")) patterns.push(new RegExp(`(?:[A-Za-z0-9-]+\\.)*${escapeRegExp(parent)}(?::\\d+)?`, "gi"));
  }
  const longestFirst = [...secrets].filter((secret) => secret.length > 0).sort((a, b) => b.length - a.length);
  return (text) => {
    const withoutSecrets = longestFirst.reduce((out, secret) => out.split(secret).join(REDACTED), text);
    return patterns.reduce((out, pattern) => out.replace(pattern, REDACTED), withoutSecrets).replace(IPV4, REDACTED).replace(CONNECTION_STRING, REDACTED);
  };
}
