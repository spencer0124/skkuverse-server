import type { BusCacheEntry, BusCacheKey, BusCacheValueByKey } from "../../../../src/bus/cache/bus-cache.document";
import type { BusCacheRepository } from "../../../../src/bus/cache/bus-cache.repository";
import { isKeyExpired } from "../../../../src/bus/cache/bus-cache.rules";
import type { Clock } from "../../../../src/infra/clock";
import type { PublicOf } from "../public-of";

export class FakeBusCacheRepository implements PublicOf<BusCacheRepository> {
  values = new Map<BusCacheKey, BusCacheValueByKey[BusCacheKey]>();
  updatedAtByKey = new Map<BusCacheKey, Date>();
  writtenAt: Date;
  failWith: Error | null = null;

  constructor(private readonly clock?: Clock) {
    this.writtenAt = clock?.now() ?? new Date("2026-10-20T01:00:00Z");
  }

  async onModuleInit(): Promise<void> {}

  async upsert<K extends BusCacheKey>(key: K, value: BusCacheValueByKey[K]): Promise<void> {
    this.fail();
    this.values.set(key, value);
    this.updatedAtByKey.set(key, this.writtenAt);
  }

  async findValue<K extends BusCacheKey>(key: K): Promise<BusCacheValueByKey[K] | null> {
    return (await this.findEntry(key))?.value ?? null;
  }

  async findEntry<K extends BusCacheKey>(key: K): Promise<BusCacheEntry<K> | null> {
    this.fail();
    const value = this.values.get(key) as BusCacheValueByKey[K] | undefined;
    if (value === undefined) return null;
    const updatedAt = this.updatedAtByKey.get(key) ?? this.writtenAt;
    return this.clock && isKeyExpired(updatedAt, this.clock.now()) ? null : { value, updatedAt };
  }

  private fail(): void {
    if (this.failWith) throw this.failWith;
  }
}
