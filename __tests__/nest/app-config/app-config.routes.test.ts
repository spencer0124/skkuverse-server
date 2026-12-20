import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { BRIDGE_ORIGINS, GAME_ID_BY_FIRST_PARTY_ORIGIN, WEB_ORIGIN } from "../../../src/infra/origins";
import { WEBVIEW_ORIGIN } from "../../../src/shared/webview-origin.constants";
import { ConfigModule } from "../../../src/config/config.module";
import { AppConfigModule } from "../../../src/app-config/app-config.module";
import { buildTestApp } from "../../helpers/nest/build-test-app";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { appClientConfig } from "../../../src/app-config/app-config.wire";
import { AppConfigRepository } from "../../../src/app-config/app-config.repository";
import { Clock } from "../../../src/infra/clock";
import { appPlatformGatesFixture, storedPlatformGatesRepository } from "../../helpers/app-config/app-platform-gates";
import { FakeAppConfigRepository } from "../../helpers/fakes/app-config/app-config.repository.fake";

const CLOCK: Clock = { now: () => new Date("2026-10-25T03:00:00.000Z") };

function bootAppConfig(repository: FakeAppConfigRepository = storedPlatformGatesRepository()): Promise<NestExpressApplication> {
  return buildTestApp({
    imports: [ConfigModule, AppConfigModule],
    overrides: [
      { provide: AppConfigRepository, useValue: repository },
      { provide: Clock, useValue: CLOCK },
    ],
  });
}

let app: NestExpressApplication;
let httpServer: import("http").Server;

beforeAll(async () => {
  app = await bootAppConfig();
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
});

describe("GET /app/config", () => {
  it("returns { ios, android } in the standard envelope", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({});
    expect(res.body.data).toHaveProperty("ios");
    expect(res.body.data).toHaveProperty("android");
    expect(res.body.data.ios).toHaveProperty("minVersion");
    expect(res.body.data.ios).toHaveProperty("updateUrl");
    expect(res.body.data.android).toHaveProperty("minVersion");
    expect(res.body.data.android).toHaveProperty("updateUrl");
  });

  it("is cacheable by clients and shared caches: boot-time, language-independent", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
  });

  it("publishes webview.bridgeOrigins derived from infra/origins", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.webview.bridgeOrigins).toEqual([...BRIDGE_ORIGINS]);
    expect(res.body.data.webview.bridgeOrigins).toContain(WEBVIEW_ORIGIN);
  });

  it("grants the bridge to exactly these hosts, spelled out", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    const origins = res.body.data.webview.bridgeOrigins as string[];
    expect(origins).toEqual([
      "https://webview.skkuverse.com",
      "https://mukja.mini.skkuverse.com",
      "https://playlist.mini.skkuverse.com",
      "https://booth-box.mini.skkuverse.com",
      "https://inja.mini.skkuverse.com",
      "https://timetable.mini.skkuverse.com",
    ]);
  });

  it("maps each first-party mini-app origin to its mini app, spelled out", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.body.data.miniapps.origins).toEqual({
      "https://eskara.miniapp.skkuverse.com": "eskara-2026",
      "https://mukja.mini.skkuverse.com": "mukja",
      "https://playlist.mini.skkuverse.com": "playlist",
      "https://booth-box.mini.skkuverse.com": "booth-box",
      "https://inja.mini.skkuverse.com": "inja",
      "https://timetable.mini.skkuverse.com": "timetable",
    });
  });

  it("maps each first-party game origin to its game, spelled out", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.body.data.games.origins).toEqual({
      "https://apple-game.game.skkuverse.com": "apple-game",
      "https://suika-game.game.skkuverse.com": "suika-game",
      "https://wave-run.game.skkuverse.com": "wave-run",
      "https://subway-typing.game.skkuverse.com": "subway-typing",
      "https://building-stack.game.skkuverse.com": "building-stack",
      "https://bigger-building.game.skkuverse.com": "bigger-building",
    });
  });

  it("grants no first-party game origin the bridge or a mini app's shell", async () => {
    // Arrange
    const gameOrigins = Object.keys(GAME_ID_BY_FIRST_PARTY_ORIGIN);

    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(gameOrigins.length).toBeGreaterThan(0);
    expect((res.body.data.webview.bridgeOrigins as string[]).filter((origin) => gameOrigins.includes(origin))).toEqual([]);
    expect(Object.keys(res.body.data.miniapps.origins as Record<string, string>).filter((origin) => gameOrigins.includes(origin))).toEqual([]);
  });

  it("lists only absolute https origins in bridgeOrigins", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    for (const origin of res.body.data.webview.bridgeOrigins as string[]) {
      expect(origin).toMatch(/^https:\/\//);
      expect(new URL(origin).origin).toBe(origin);
    }
  });

  it("publishes web.origin so the client needn't hardcode the launcher host", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.body.data.web.origin).toBe(WEB_ORIGIN);
    expect(new URL(res.body.data.web.origin).origin).toBe(WEB_ORIGIN);
  });

  it("requires no auth (succeeds without a Bearer token)", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
  });

  it("serves the same body for every language and names none in meta, since the edge cache keeps one copy", async () => {
    // Act
    const ko = await request(httpServer).get("/app/config");
    const en = await request(httpServer)
      .get("/app/config")
      .set("Accept-Language", "en");

    // Assert
    expect(en.status).toBe(200);
    expect(en.body.meta).toEqual({});
    expect(en.body).toEqual(ko.body);
  });
});

describe("GET /app/config platform gates", () => {
  let other: NestExpressApplication | undefined;

  afterEach(async () => {
    await other?.close();
    other = undefined;
  });

  it("serves each platform's gate as the dataset stores it", async () => {
    // Arrange
    const gates = {
      ios: { minOsVersion: "17.0", minVersion: "4.1.0", updateUrl: "https://apps.apple.com/app/id6446813434" },
      android: { minOsVersion: "26", minVersion: "4.2.0", updateUrl: "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus" },
    };
    other = await bootAppConfig(storedPlatformGatesRepository(gates));

    // Act
    const res = await request(other.getHttpServer()).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.ios).toEqual({ minVersion: "4.1.0", updateUrl: "https://apps.apple.com/app/id6446813434", minOsVersion: "17.0" });
    expect(res.body.data.android).toEqual({ minVersion: "4.2.0", updateUrl: "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus", minOsVersion: "26" });
    expect(Object.keys(res.body.data.ios)).toEqual(["minVersion", "updateUrl", "minOsVersion"]);
    expect(Object.keys(res.body.data.android)).toEqual(["minVersion", "updateUrl", "minOsVersion"]);
    expectWire(appClientConfig, res.body.data);
  });

  it("Dataset never pushed: answers 503 APP_PLATFORM_GATES_UNAVAILABLE, with no gate and no shared caching", async () => {
    // Arrange
    other = await bootAppConfig(new FakeAppConfigRepository());

    // Act
    const res = await request(other.getHttpServer()).get("/app/config");

    // Assert
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: { code: "APP_PLATFORM_GATES_UNAVAILABLE", message: "The app platform gates are unavailable" } });
    expect(res.headers["cache-control"] ?? "").not.toMatch(/public|max-age|s-maxage/);
  });

  it("Only an invalid revision stored: answers 503, never a permissive gate", async () => {
    // Arrange
    const gates = appPlatformGatesFixture() as unknown as Record<string, Record<string, unknown>>;
    delete gates.ios!.minVersion;
    other = await bootAppConfig(storedPlatformGatesRepository(gates));

    // Act
    const res = await request(other.getHttpServer()).get("/app/config");

    // Assert
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("APP_PLATFORM_GATES_UNAVAILABLE");
  });
});

describe("/app/config body against its wire schema", () => {
  it("serves /app/config as appClientConfig declares", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expectWire(appClientConfig, res.body.data);
  });
});

describe("GET /app/config without features", () => {
  it("serves no features key, ending the body at games", async () => {
    // Act
    const res = await request(httpServer).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data)).toEqual(["ios", "android", "webview", "web", "miniapps", "games"]);
    expectWire(appClientConfig, res.body.data);
  });
});
