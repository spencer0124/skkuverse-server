import type { StoredAppPlatformGates } from "../../../../src/app-config/app-config.document";
import { AppConfigPlatformGatesReadError } from "../../../../src/app-config/app-config.error";
import type { AppConfigRepository } from "../../../../src/app-config/app-config.repository";
import { storedAppPlatformGates } from "../../../../src/app-config/app-config.schema";
import type { PublicOf } from "../public-of";

export class FakeAppConfigRepository implements PublicOf<AppConfigRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storePlatformGates(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findPlatformGates(): Promise<StoredAppPlatformGates | null> {
    if (this.failWith) throw new AppConfigPlatformGatesReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedAppPlatformGates.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
