import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { ConfigModule } from "../../../src/config/config.module";
import { Clock } from "../../../src/infra/clock";
import { SchedulingModule } from "../../../src/scheduling/scheduling.module";
import { DATASET_CACHE_TTL_MS } from "../../../src/shared/dataset.constants";
import { TaxiPoolModule } from "../../../src/taxi-pool/taxi-pool.module";
import { TaxiPoolRepository } from "../../../src/taxi-pool/taxi-pool.repository";
import { departureSpotList } from "../../../src/taxi-pool/taxi-pool.wire";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeTaxiPoolRepository } from "../../helpers/fakes/taxi-pool/taxi-pool.repository.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";
import { departureSpotsDataset } from "../../helpers/taxi-pool/departure-spots-fixture";

const CLOCK: Clock = { now: () => new Date("2026-12-22T03:00:00.000Z") };

function bootTaxiPoolApp(repository: FakeTaxiPoolRepository, clock: Clock = CLOCK): Promise<NestExpressApplication> {
  return buildTestApp({
    imports: [ConfigModule, SchedulingModule, TaxiPoolModule],
    overrides: [
      { provide: TaxiPoolRepository, useValue: repository },
      { provide: Clock, useValue: clock },
    ],
    role: "api",
  });
}

let app: NestExpressApplication;
let httpServer: import("http").Server;

beforeAll(async () => {
  app = await bootTaxiPoolApp(FakeTaxiPoolRepository.seededWith(departureSpotsDataset()));
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
});

describe("GET /taxi-pool/departure-spots", () => {
  it("lists the seven spots of both campuses in the dataset's order, in the standard envelope", async () => {
    const res = await request(httpServer).get("/taxi-pool/departure-spots");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ meta: {}, data: departureSpotsDataset() });
    expect(res.body.data.departureSpots.map((spot: { id: string }) => spot.id)).toEqual([
      "hssc-hyehwa-station",
      "hssc-main-gate",
      "hssc-600th-hall",
      "nsc-skku-station",
      "nsc-back-gate",
      "nsc-side-gate",
      "nsc-main-gate",
    ]);
  });

  it("is cacheable by clients and shared caches for five minutes, with an ETag", async () => {
    const res = await request(httpServer).get("/taxi-pool/departure-spots");

    expect(res.headers["cache-control"]).toBe("public, max-age=300");
    expect(res.headers.etag).toMatch(/^W\/"/);
  });

  it("answers a revalidation with the same ETag as 304", async () => {
    const first = await request(httpServer).get("/taxi-pool/departure-spots");

    const res = await request(httpServer).get("/taxi-pool/departure-spots").set("If-None-Match", first.headers.etag!);

    expect(res.status).toBe(304);
  });

  it("serves the same Korean labels in every language", async () => {
    const ko = await request(httpServer).get("/taxi-pool/departure-spots");
    const en = await request(httpServer).get("/taxi-pool/departure-spots").set("Accept-Language", "en");

    expect(en.body).toEqual(ko.body);
    expect(en.body.data.departureSpots[0].label).toBe("혜화역");
  });

  it("requires no auth (succeeds without a Bearer token)", async () => {
    const res = await request(httpServer).get("/taxi-pool/departure-spots");

    expect(res.status).toBe(200);
  });

  it("serves the published list shape", async () => {
    const res = await request(httpServer).get("/taxi-pool/departure-spots");

    expectWire(departureSpotList, res.body.data);
  });
});

describe("GET /taxi-pool/departure-spots on a replica that has never read the dataset", () => {
  let unreadApp: NestExpressApplication;

  beforeAll(async () => {
    const unreachable = new FakeTaxiPoolRepository();
    unreachable.failWith = new Error("server selection timed out");
    unreadApp = await bootTaxiPoolApp(unreachable);
  });

  afterAll(async () => {
    await unreadApp.close();
  });

  it("answers 503 TAXI_POOL_DEPARTURE_SPOTS_UNAVAILABLE, uncached", async () => {
    const res = await request(unreadApp.getHttpServer()).get("/taxi-pool/departure-spots");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: { code: "TAXI_POOL_DEPARTURE_SPOTS_UNAVAILABLE", message: "The taxi-pool departure spots are unavailable" } });
    expect(res.headers["cache-control"]).toBeUndefined();
  });
});

describe("GET /taxi-pool/departure-spots on a database with no dataset", () => {
  let missingApp: NestExpressApplication;

  beforeAll(async () => {
    missingApp = await bootTaxiPoolApp(new FakeTaxiPoolRepository());
  });

  afterAll(async () => {
    await missingApp.close();
  });

  it("answers 503 rather than an empty list", async () => {
    const res = await request(missingApp.getHttpServer()).get("/taxi-pool/departure-spots");

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("TAXI_POOL_DEPARTURE_SPOTS_UNAVAILABLE");
  });
});

describe("a departure spots push while the app runs", () => {
  const T0 = new Date("2026-12-22T03:00:00.000Z");
  let liveApp: NestExpressApplication;
  let repository: FakeTaxiPoolRepository;

  beforeAll(async () => {
    jest.useFakeTimers({ now: T0, doNotFake: ["nextTick", "setImmediate", "setTimeout", "setInterval", "queueMicrotask"] });
    repository = FakeTaxiPoolRepository.seededWith(departureSpotsDataset());
    liveApp = await bootTaxiPoolApp(repository, { now: () => new Date(Date.now()) });
  });

  afterAll(async () => {
    jest.useRealTimers();
    await liveApp.close();
  });

  it("serves a pushed spot within the dataset TTL, with no restart", async () => {
    const before = await request(liveApp.getHttpServer()).get("/taxi-pool/departure-spots");
    const pushed = departureSpotsDataset();
    pushed.departureSpots.push({ id: "nsc-library", campus: "nsc", label: "도서관" });
    repository.storeDepartureSpots(pushed);

    jest.setSystemTime(T0.getTime() + DATASET_CACHE_TTL_MS + 1);
    const after = await request(liveApp.getHttpServer()).get("/taxi-pool/departure-spots");

    expect(before.body.data.departureSpots).toHaveLength(7);
    expect(after.body.data).toEqual(pushed);
  });
});
