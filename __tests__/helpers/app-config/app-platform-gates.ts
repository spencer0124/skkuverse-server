import fs from "fs";
import path from "path";
import type { AppPlatformGates } from "../../../src/app-config/app-config.document";
import { FakeAppConfigRepository } from "../fakes/app-config/app-config.repository.fake";

const FIXTURE = path.join(__dirname, "../../nest/app-config/fixtures/app-platform-gates.dataset.json");

export function appPlatformGatesFixture(): AppPlatformGates {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as AppPlatformGates & { _about?: string };
  delete data._about;
  return data;
}

export function storedPlatformGatesRepository(data: unknown = appPlatformGatesFixture()): FakeAppConfigRepository {
  const repository = new FakeAppConfigRepository();
  repository.storePlatformGates(data);
  return repository;
}
