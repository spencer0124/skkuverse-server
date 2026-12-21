import type { SenderCredentials } from "../perimeter/perimeter.ports";
import { parseMiniAppTarget } from "../shared/miniapp-target.util";
import { isKnownMiniAppTarget, isSingleEmoji } from "./miniapps.rules";
import type { MiniAppDetailRaw, MiniAppIndexEntryRaw, MiniAppLogoRaw, RegistryFile } from "./miniapps.schema";
import type { MiniAppRegistry } from "./miniapps.types";
import type { MiniAppIndexEntry, MiniAppLogo } from "./miniapps.wire";

const NOT_A_SENDER: SenderCredentials = Object.freeze({ status: "pending", scopes: Object.freeze([]), signingKeys: Object.freeze([]) });

function toSenderCredentials({ sender }: Readonly<MiniAppDetailRaw>): SenderCredentials {
  if (sender === undefined) return NOT_A_SENDER;
  return Object.freeze({ status: sender.status, scopes: Object.freeze([...sender.scopes]), signingKeys: Object.freeze([...sender.signingKeys]) });
}

export function resolveLogo(logo: MiniAppLogoRaw, webOrigin: string): MiniAppLogo {
  switch (logo.kind) {
    case "emoji":
      return { kind: "emoji", emoji: logo.emoji };
    case "media":
      return { kind: "remote", uri: logo.url };
    case "remote":
      return { kind: "remote", uri: `${webOrigin}${logo.path}` };
  }
}

export function toIndexEntry(entry: MiniAppIndexEntryRaw, webOrigin: string): Readonly<MiniAppIndexEntry> {
  return Object.freeze({
    id: entry.id,
    name: entry.name,
    ...(entry.shortName !== undefined ? { shortName: entry.shortName } : {}),
    order: entry.order,
    homeLogo: Object.freeze(resolveLogo(entry.homeLogo, webOrigin)),
    shellLogo: Object.freeze(resolveLogo(entry.shellLogo, webOrigin)),
    ...(entry.hidden !== undefined ? { hidden: entry.hidden } : {}),
  });
}

export function toMiniAppRegistry({ index, details }: RegistryFile, revision: number, webOrigin: string): MiniAppRegistry {
  const detailsById: ReadonlyMap<string, Readonly<MiniAppDetailRaw>> = new Map(Object.entries(details).map(([id, detail]) => [id, Object.freeze(detail)]));
  const credentialsById = new Map([...detailsById].map(([id, detail]) => [id, toSenderCredentials(detail)]));
  const indexEntries = [...index.miniApps].sort((a, b) => a.order - b.order).map((entry) => toIndexEntry(entry, webOrigin));
  return Object.freeze({
    revision,
    version: index.version,
    indexEntries: Object.freeze(indexEntries),
    detailsById,
    isRegistered: (id: string) => detailsById.has(id),
    detailOf: (id: string) => detailsById.get(id),
    senderCredentialsOf: (id: string) => credentialsById.get(id) ?? null,
    isKnownMiniAppTarget: (value: unknown) => isKnownMiniAppTarget(value, detailsById),
    parseTarget: parseMiniAppTarget,
    isSingleEmoji,
  });
}
