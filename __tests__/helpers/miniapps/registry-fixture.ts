import fs from "fs";
import path from "path";
import type { Clock } from "../../../src/infra/clock";
import { WEB_ORIGIN } from "../../../src/infra/origins";
import { toMiniAppRegistry } from "../../../src/miniapps/miniapps.mapper";
import type { MiniappsRepository } from "../../../src/miniapps/miniapps.repository";
import { checkedRegistry } from "../../../src/miniapps/miniapps.schema";
import { MiniappsService } from "../../../src/miniapps/miniapps.service";
import type { MiniAppRegistry } from "../../../src/miniapps/miniapps.types";
import { FakeMiniappsRepository } from "../fakes/miniapps/miniapps.repository.fake";
import { asReal } from "../fakes/public-of";

const FIXTURE = path.join(__dirname, "../../nest/miniapps/fixtures/miniapps.dataset.json");

export function fixtureRegistry(): { index: { version: number; miniApps: Array<Record<string, unknown>> }; details: Record<string, Record<string, unknown>> } {
  const dataset = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as ReturnType<typeof fixtureRegistry> & { _about?: string };
  delete dataset._about;
  return dataset;
}

export function fixtureMiniAppIds(): string[] {
  return fixtureRegistry().index.miniApps.map((entry) => String(entry.id));
}

const FIXED_CLOCK: Clock = { now: () => new Date("2026-10-20T03:00:00.000Z") };

export function fixtureRegistryRepository(): MiniappsRepository {
  return asReal<MiniappsRepository>(FakeMiniappsRepository.seededWith(fixtureRegistry()));
}

export function fixtureMiniappsService(clock: Clock = FIXED_CLOCK): MiniappsService {
  return new MiniappsService(fixtureRegistryRepository(), clock);
}

export function miniappsServiceOver(repository: FakeMiniappsRepository, clock: Clock = FIXED_CLOCK): MiniappsService {
  return new MiniappsService(asReal<MiniappsRepository>(repository), clock);
}

export function fixtureRegistryWithWaveRun(): ReturnType<typeof fixtureRegistry> {
  const registry = fixtureRegistry();
  registry.index.miniApps.push({ id: "wave-run", name: "Wave Run", order: 50, homeLogo: { kind: "emoji", emoji: "🌊" } });
  registry.details["wave-run"] = { version: 1, id: "wave-run", startUrl: "https://wave-run.example.com/", verified: false, relatedLinks: [] };
  return registry;
}

export function fixtureRegistrySnapshot(): MiniAppRegistry {
  return toMiniAppRegistry(checkedRegistry.parse(fixtureRegistry()), 1, WEB_ORIGIN);
}
