import { z } from "zod";
import { isAbsoluteHttpsUrl } from "../shared/link-target.util";
import { REGISTRY_ID_RE } from "../shared/registry-id.constants";
import type { StoredGames } from "./games.document";
import { toDuplicateGameIdIssues } from "./games.rules";
import { gameEntry } from "./games.wire";

const gameEntryRaw = gameEntry
  .extend({
    id: z.string().regex(REGISTRY_ID_RE).describe("Never changes: home tiles name it"),
    enabled: gameEntry.shape.enabled.describe("false hides the game everywhere, even in an app that carries its own copy"),
    entryUrl: z.string().refine(isAbsoluteHttpsUrl, "Invalid string: must be an https URL with a host and no userinfo").describe("The game's page, on the address the server's code gives this id; that code is deployed first"),
    minHostProtocol: z.int().positive().describe("The oldest game protocol that can open it; an app below it hides the game"),
  })
  .strict();

export const gamesFile = z.strictObject({ games: z.array(gameEntryRaw) }).superRefine((file, ctx) => {
  for (const { path, message } of toDuplicateGameIdIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type GameEntryRaw = z.output<typeof gameEntryRaw>;

export type GamesFile = z.output<typeof gamesFile>;

export const storedGames = z.object({ revision: z.int().positive(), data: gamesFile }) satisfies z.ZodType<StoredGames>;
