import { z } from "zod";
import { isAbsoluteHttpsUrl } from "../shared/link-target.util";
import { REGISTRY_ID_RE } from "../shared/registry-id.constants";
import type { StoredGames } from "./games.document";
import { toDuplicateGameIdIssues } from "./games.rules";
import { gameEntry } from "./games.wire";

const gameEntryRaw = gameEntry
  .extend({
    id: z.string().regex(REGISTRY_ID_RE),
    entryUrl: z.string().refine(isAbsoluteHttpsUrl, "Invalid string: must be an https URL with a host and no userinfo"),
    minHostProtocol: z.int().positive(),
  })
  .strict();

export const gamesFile = z.strictObject({ games: z.array(gameEntryRaw) }).superRefine((file, ctx) => {
  for (const { path, message } of toDuplicateGameIdIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type GameEntryRaw = z.output<typeof gameEntryRaw>;

export type GamesFile = z.output<typeof gamesFile>;

export const storedGames = z.object({ revision: z.int().positive(), data: gamesFile }) satisfies z.ZodType<StoredGames>;
