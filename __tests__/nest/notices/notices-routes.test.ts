/**
 * Route coverage for the notices tab layout (plus the attachment route's CORP header): the tab and picker shapes in
 * each language, the excluded-reason copy, the cache header, and the published wire.
 *
 * The app boots the notices modules through the production pipeline (buildTestApp). The tabs response runs on the real,
 * committed categories.json, sources.json and exclude-reasons.json; the clock is fixed.
 */

import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import { NoticesAttachmentModule } from "../../../src/notices/attachment/notices-attachment.module";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesTabsModule } from "../../../src/notices/tabs/notices-tabs.module";
import { noticeTabs } from "../../../src/notices/tabs/notices-tabs.wire";
import { RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOW = new Date("2026-04-11T03:00:00.000Z");
const fakeClock: Clock = { now: () => NOW };

let app: NestExpressApplication;
let httpServer: import("http").Server;

beforeAll(async () => {
  app = await buildTestApp({
    imports: [NoticesModule, NoticesTabsModule, NoticesAttachmentModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: new FakeRequestAuthenticator() },
      { provide: Clock, useValue: fakeClock },
    ],
    role: "api",
  });
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  jest.restoreAllMocks();
});

describe("GET /notices/tabs", () => {
  it("returns tab config with schemaVersion and tabs array", async () => {
    // Act
    const res = await request(httpServer).get("/notices/tabs");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.meta).toHaveProperty("lang");
    expect(res.body.data.schemaVersion).toBe(1);
    expect(Array.isArray(res.body.data.tabs)).toBe(true);
    expect(res.body.data.tabs.length).toBeGreaterThan(0);
  });

  it("returns Korean labels by default", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");

    // Act
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Assert
    expect(deptTab.label).toBe("학과");
  });

  it("returns English labels for Accept-Language: en", async () => {
    // Arrange
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "en");

    // Act
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Assert
    expect(deptTab.label).toBe("Department");
  });

  it("falls back to English for unsupported language (zh)", async () => {
    // Arrange
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "zh");

    // Act
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Assert
    expect(deptTab.label).toBe("Department");
  });

  // exclude-reasons.json is the SSOT for reason copy — assert against it
  // instead of literal strings so data-only sync PRs can't break the suite
  // (docs/README.md 값 복사 금지 rule, applied to tests).
  const excludeReasonMap = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../../../src/notices/exclude-reasons.json"),
      "utf8",
    ),
  ) as Record<string, { ko: string; en?: string }>;

  it("unavailable picker sources carry server-resolved excludeReasonText", async () => {
    // Arrange
    // Uses the real committed sources.json: cheme is a retired source.
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const cheme = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cheme",
    );

    // Assert
    expect(cheme.noticeAvailable).toBe(false);
    expect(typeof cheme.excludeReason).toBe("string");
    expect(cheme.excludeReasonText).toBe(
      excludeReasonMap[cheme.excludeReason].ko,
    );
  });

  it("excludeReasonText is localized per response language", async () => {
    // Arrange
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "en");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const cheme = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cheme",
    );

    // Assert
    expect(cheme.excludeReasonText).toBe(
      excludeReasonMap[cheme.excludeReason].en,
    );
  });

  it("available picker sources have null excludeReasonText", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const available = deptTab.picker.sources.find(
      (s: { noticeAvailable: boolean }) => s.noticeAvailable,
    );

    // Assert
    expect(available.excludeReason).toBeNull();
    expect(available.excludeReasonText).toBeNull();
  });

  it("fixed tabs have tagged payload with sourceId, name, campus", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");

    // Act
    const academic = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "academic",
    );

    // Assert
    expect(academic.tabMode).toBe("fixed");
    expect(academic.fixed).toBeDefined();
    expect(academic.fixed.sourceId).toBe("skku-notice02");
    expect(typeof academic.fixed.name).toBe("string");
    expect(academic.fixed).toHaveProperty("campus");
    expect(academic).not.toHaveProperty("picker");
  });

  it("picker tabs have tagged payload with sources, maxSelection, defaultIds", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");

    // Act
    const library = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "library",
    );

    // Assert
    expect(library.tabMode).toBe("picker");
    expect(library.picker).toBeDefined();
    expect(Array.isArray(library.picker.sources)).toBe(true);
    expect(library.picker.sources.length).toBeGreaterThan(0);
    expect(typeof library.picker.maxSelection).toBe("number");
    expect(library.picker.maxSelection).toBeGreaterThanOrEqual(1);
    expect(library.picker.maxSelection).toBeLessThanOrEqual(
      library.picker.sources.length,
    );
    expect(Array.isArray(library.picker.defaultIds)).toBe(true);
    expect(library).not.toHaveProperty("fixed");
  });

  it("picker source entries have id, name, campus", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const first = deptTab.picker.sources[0];

    // Assert
    expect(first).toHaveProperty("id");
    expect(first).toHaveProperty("name");
    expect(first).toHaveProperty("campus");
  });

  it("picker source entries have college, noticeAvailable, excludeReason", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const first = deptTab.picker.sources[0];

    // Assert
    expect(first).toHaveProperty("college");
    expect(typeof first.noticeAvailable).toBe("boolean");
    expect(first).toHaveProperty("excludeReason");
  });

  it("known dept carries its parent college (cse-undergrad → 소프트웨어융합대학)", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Act
    const cse = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cse-undergrad",
    );

    // Assert
    expect(cse).toBeDefined();
    expect(cse.college).toBe("소프트웨어융합대학");
  });

  it("noticeAvailable and excludeReason are biconditional invariants", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");

    // Act
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    // Assert
    for (const s of deptTab.picker.sources) {
      if (s.noticeAvailable) {
        expect(s.excludeReason).toBe(null);
      } else {
        expect(typeof s.excludeReason).toBe("string");
      }
    }
  });

  it("sets Cache-Control private, max-age=3600", async () => {
    // Act
    const res = await request(httpServer).get("/notices/tabs");

    // Assert
    expect(res.headers["cache-control"]).toContain("private");
    expect(res.headers["cache-control"]).toContain("max-age=3600");
  });

  it("tab array order matches categories.json order", async () => {
    // Arrange
    const res = await request(httpServer).get("/notices/tabs");

    // Act
    const keys = res.body.data.tabs.map((t: { key: string }) => t.key);

    // Assert
    expect(keys[0]).toBe("dept");
    expect(keys[1]).toBe("academic");
    expect(keys[keys.length - 1]).toBe("general");
  });
});

describe("GET /notices/proxy/attachment — CORP cross-origin override", () => {
  it("sets Cross-Origin-Resource-Policy: cross-origin on the response", async () => {
    // Act
    const res = await request(httpServer).get("/notices/proxy/attachment");

    // Assert
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});

describe("notices bodies", () => {
  it.each(["ko", "en", "zh"])("GET /notices/tabs parses with the published noticeTabs wire in %s", async (lang) => {
    // Act
    const res = await request(httpServer).get("/notices/tabs").set("Accept-Language", lang);

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeTabs, res.body.data);
  });
});

