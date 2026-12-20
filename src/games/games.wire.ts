import { z } from "zod";

export const gameEntry = z.object({
  id: z.string(),
  entryUrl: z.string(),
  /** False hides the game, even from a build that bundles a copy of it. */
  enabled: z.boolean(),
  /** The lowest game protocol a host must speak to open the page; an older host hides the game. */
  minHostProtocol: z.number(),
});

/** Lists every entry, disabled ones too: a listed id is never opened from a bundled copy. */
export const gameIndex = z.object({
  games: z.array(gameEntry),
});

export type GameEntry = z.input<typeof gameEntry>;

export type GameIndex = z.input<typeof gameIndex>;
