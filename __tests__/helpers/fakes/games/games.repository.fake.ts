import type { StoredGames } from "../../../../src/games/games.document";
import { GamesRegistryReadError } from "../../../../src/games/games.error";
import type { GamesRepository } from "../../../../src/games/games.repository";
import { storedGames } from "../../../../src/games/games.schema";
import type { PublicOf } from "../public-of";

export class FakeGamesRepository implements PublicOf<GamesRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  static seededWith(data: unknown): FakeGamesRepository {
    const repository = new FakeGamesRepository();
    repository.storeGames(data);
    return repository;
  }

  storeGames(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findGames(): Promise<StoredGames | null> {
    if (this.failWith) throw new GamesRegistryReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedGames.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
