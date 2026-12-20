import type { GamesFile } from "./games.schema";

export interface GamesDatasetDoc {
  _id: string;
  revision: number;
  data: GamesFile;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredGames = Pick<GamesDatasetDoc, "revision" | "data">;
