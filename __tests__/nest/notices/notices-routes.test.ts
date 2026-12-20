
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
    const res = await request(httpServer).get("/notices/tabs");

    expect(res.status).toBe(200);
    expect(res.body.meta).toHaveProperty("lang");
    expect(res.body.data.schemaVersion).toBe(1);
    expect(Array.isArray(res.body.data.tabs)).toBe(true);
    expect(res.body.data.tabs.length).toBeGreaterThan(0);
  });

  it("returns Korean labels by default", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    expect(deptTab.label).toBe("학과");
  });

  it("returns English labels for Accept-Language: en", async () => {
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "en");

    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    expect(deptTab.label).toBe("Department");
  });

  it("falls back to English for unsupported language (zh)", async () => {
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "zh");

    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    expect(deptTab.label).toBe("Department");
  });

  const excludeReasonMap = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../../../src/notices/exclude-reasons.json"),
      "utf8",
    ),
  ) as Record<string, { ko: string; en?: string }>;

  it("unavailable picker sources carry server-resolved excludeReasonText", async () => {
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const cheme = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cheme",
    );

    expect(cheme.noticeAvailable).toBe(false);
    expect(typeof cheme.excludeReason).toBe("string");
    expect(cheme.excludeReasonText).toBe(
      excludeReasonMap[cheme.excludeReason].ko,
    );
  });

  it("excludeReasonText is localized per response language", async () => {
    const res = await request(httpServer)
      .get("/notices/tabs")
      .set("Accept-Language", "en");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const cheme = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cheme",
    );

    expect(cheme.excludeReasonText).toBe(
      excludeReasonMap[cheme.excludeReason].en,
    );
  });

  it("available picker sources have null excludeReasonText", async () => {
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const available = deptTab.picker.sources.find(
      (s: { noticeAvailable: boolean }) => s.noticeAvailable,
    );

    expect(available.excludeReason).toBeNull();
    expect(available.excludeReasonText).toBeNull();
  });

  it("fixed tabs have tagged payload with sourceId, name, campus", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    const academic = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "academic",
    );

    expect(academic.tabMode).toBe("fixed");
    expect(academic.fixed).toBeDefined();
    expect(academic.fixed.sourceId).toBe("skku-notice02");
    expect(typeof academic.fixed.name).toBe("string");
    expect(academic.fixed).toHaveProperty("campus");
    expect(academic).not.toHaveProperty("picker");
  });

  it("picker tabs have tagged payload with sources, maxSelection, defaultIds", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    const library = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "library",
    );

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
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const first = deptTab.picker.sources[0];

    expect(first).toHaveProperty("id");
    expect(first).toHaveProperty("name");
    expect(first).toHaveProperty("campus");
  });

  it("picker source entries have college, noticeAvailable, excludeReason", async () => {
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const first = deptTab.picker.sources[0];

    expect(first).toHaveProperty("college");
    expect(typeof first.noticeAvailable).toBe("boolean");
    expect(first).toHaveProperty("excludeReason");
  });

  it("known dept carries its parent college (cse-undergrad → 소프트웨어융합대학)", async () => {
    const res = await request(httpServer).get("/notices/tabs");
    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    const cse = deptTab.picker.sources.find(
      (s: { id: string }) => s.id === "cse-undergrad",
    );

    expect(cse).toBeDefined();
    expect(cse.college).toBe("소프트웨어융합대학");
  });

  it("noticeAvailable and excludeReason are biconditional invariants", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    const deptTab = res.body.data.tabs.find(
      (t: { key: string }) => t.key === "dept",
    );

    for (const s of deptTab.picker.sources) {
      if (s.noticeAvailable) {
        expect(s.excludeReason).toBe(null);
      } else {
        expect(typeof s.excludeReason).toBe("string");
      }
    }
  });

  it("sets Cache-Control private, max-age=3600", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    expect(res.headers["cache-control"]).toContain("private");
    expect(res.headers["cache-control"]).toContain("max-age=3600");
  });

  it("tab array order matches categories.json order", async () => {
    const res = await request(httpServer).get("/notices/tabs");

    const keys = res.body.data.tabs.map((t: { key: string }) => t.key);

    expect(keys[0]).toBe("dept");
    expect(keys[1]).toBe("academic");
    expect(keys[keys.length - 1]).toBe("general");
  });
});

describe("GET /notices/proxy/attachment — CORP cross-origin override", () => {
  it("sets Cross-Origin-Resource-Policy: cross-origin on the response", async () => {
    const res = await request(httpServer).get("/notices/proxy/attachment");

    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
  });
});

describe("notices bodies", () => {
  it.each(["ko", "en", "zh"])("GET /notices/tabs parses with the published noticeTabs wire in %s", async (lang) => {
    const res = await request(httpServer).get("/notices/tabs").set("Accept-Language", lang);

    expect(res.status).toBe(200);
    expectWire(noticeTabs, res.body.data);
  });
});

