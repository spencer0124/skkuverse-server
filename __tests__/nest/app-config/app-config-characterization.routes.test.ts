// docs/decisions/0011-test-strategy.md (D6)
// docs/decisions/0023-perimeter-ports.md
// docs/decisions/0013-runtime-data-in-mongodb.md

import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { AppConfigRepository } from "../../../src/app-config/app-config.repository";
import { Clock } from "../../../src/infra/clock";
import { storedPlatformGatesRepository } from "../../helpers/app-config/app-platform-gates";
import { appModulesUnder } from "../../helpers/nest/app-modules";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const CAPTURED = {
  text: '{"meta":{},"data":{"ios":{"minVersion":"3.5.0","updateUrl":"https://apps.apple.com/app/id6446813434"},"android":{"minVersion":"3.5.0","updateUrl":"https://play.google.com/store/apps/details?id=com.zoyoong.skkubus"},"webview":{"bridgeOrigins":["https://webview.skkuverse.com","https://eskara.miniapp.skkuverse.com","https://mukja.mini.skkuverse.com","https://playlist.mini.skkuverse.com","https://booth-box.mini.skkuverse.com","https://inja.mini.skkuverse.com","https://timetable.mini.skkuverse.com"]},"web":{"origin":"https://skkuverse.com"},"miniapps":{"origins":{"https://eskara.miniapp.skkuverse.com":"eskara-2026","https://mukja.mini.skkuverse.com":"mukja","https://playlist.mini.skkuverse.com":"playlist","https://booth-box.mini.skkuverse.com":"booth-box","https://inja.mini.skkuverse.com":"inja","https://timetable.mini.skkuverse.com":"timetable"}}}}',
  etag: 'W/"358-V1DWkp7H40DqGJ/5tyN+zeHk/MQ"',
};

const GAMES_KEY =
  '"games":{"origins":{"https://apple-game.game.skkuverse.com":"apple-game","https://suika-game.game.skkuverse.com":"suika-game","https://wave-run.game.skkuverse.com":"wave-run","https://subway-typing.game.skkuverse.com":"subway-typing","https://building-stack.game.skkuverse.com":"building-stack","https://bigger-building.game.skkuverse.com":"bigger-building"}}';

const MIN_OS_VERSION_KEY = { ios: '"minOsVersion":"16.4"', android: '"minOsVersion":"24"' };

const KEPT_TEXT = CAPTURED.text.replace('"https://webview.skkuverse.com","https://eskara.miniapp.skkuverse.com",', '"https://webview.skkuverse.com",');

const SERVED = {
  text: `${KEPT_TEXT
    .replace('id6446813434"}', `id6446813434",${MIN_OS_VERSION_KEY.ios}}`)
    .replace('com.zoyoong.skkubus"}', `com.zoyoong.skkubus",${MIN_OS_VERSION_KEY.android}}`)
    .slice(0, -2)},${GAMES_KEY}}}`,
  etag: 'W/"4c3-jDkQ9sOCfztXlTXMcBPDf/kdV2Q"',
};

let app: NestExpressApplication;

beforeAll(async () => {
  app = await buildTestApp({
    imports: appModulesUnder("src/config/", "src/app-config/"),
    overrides: [
      { provide: AppConfigRepository, useValue: storedPlatformGatesRepository() },
      { provide: Clock, useValue: { now: () => new Date("2026-10-25T03:00:00.000Z") } },
    ],
    role: "api",
  });
});

afterAll(async () => {
  await app?.close();
});

describe("GET /app/config at the production capture", () => {
  it("answers the bytes production served with minOsVersion and games appended, cacheable by shared caches", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/app/config");

    // Assert
    expect(res.status).toBe(200);
    expect(res.text).toBe(SERVED.text);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    expect(res.headers.vary).toBe("Accept-Language, Origin");
    expect(res.headers.etag).toBe(SERVED.etag);
  });

  it("keeps every key production served byte for byte, in its place", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/app/config");

    // Assert
    const { games, ...captured } = res.body.data as Record<string, Record<string, unknown>>;
    expect(games).toBeDefined();
    for (const platform of ["ios", "android"]) {
      expect(captured[platform]!.minOsVersion).toBeDefined();
      delete captured[platform]!.minOsVersion;
    }
    expect(KEPT_TEXT).not.toBe(CAPTURED.text);
    expect(JSON.stringify({ meta: res.body.meta, data: captured })).toBe(KEPT_TEXT);
  });

  it("answers the same bytes in every language", async () => {
    // Act
    const en = await request(app.getHttpServer()).get("/app/config").set("Accept-Language", "en");
    const zh = await request(app.getHttpServer()).get("/app/config").set("Accept-Language", "zh");

    // Assert
    expect(en.text).toBe(SERVED.text);
    expect(zh.headers.etag).toBe(SERVED.etag);
  });
});
