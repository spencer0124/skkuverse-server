/**
 * The fields an authentication result carries reach the request's access line (ADR 0023, D1). A bare Express app runs
 * the production request logging and the production RequestAuthenticationMiddleware over a scripted authenticator, on
 * the access line of a 200 and of a 401. A route that does not run the middleware logs none of the fields, the
 * request's other log lines never carry them, and a field never replaces one the access line already has. A field
 * named like a key the logger writes itself (level, time, the base fields, the request id) is dropped, so no key is
 * written twice.
 */
import express from "express";
import pino from "pino";
import request from "supertest";
import { loggerOptions } from "../../../src/infra/logger-options";
import { mountRequestLogging } from "../../../src/infra/http-logging";
import { RequestAuthenticationMiddleware } from "../../../src/http/request-authentication.middleware";
import type { Authentication, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { asReal } from "../../helpers/fakes/public-of";
import { LoopbackServers } from "../../helpers/nest/loopback-servers";

type Line = Record<string, unknown>;

function capture(): { logger: pino.Logger; raw: string[]; lines: Line[] } {
  const raw: string[] = [];
  const logger = pino({ ...loggerOptions(), level: "debug" }, { write: (chunk: string) => void raw.push(chunk) });
  return {
    logger,
    raw,
    get lines() {
      return raw.map((l) => JSON.parse(l) as Line);
    },
  };
}

/** Lets pino-http's `finish` listener write the access line. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const FIELDS = { sample_kind: "member", sample_ref: "ref-1" } as const;

function authenticatorAnswering(answer: Authentication): FakeRequestAuthenticator {
  const authenticator = new FakeRequestAuthenticator();
  authenticator.answer = (r) => (r.header("authorization") === "Bearer bad" ? { kind: "rejected", accessLogFields: { sample_kind: "denied" } } : answer);
  return authenticator;
}

function buildApp(logger: pino.Logger, authenticator: FakeRequestAuthenticator) {
  const app = express();
  mountRequestLogging(app, logger);
  const authenticate = new RequestAuthenticationMiddleware(asReal<RequestAuthenticator>(authenticator));
  app.get("/guarded/:id", (req, res, next) => void authenticate.use(req, res, next), (req, res) => {
    req.log.info({ event: "test.handler" }, "handler line");
    res.json({ ok: true });
  });
  app.get("/guarded-fail", (req, res, next) => void authenticate.use(req, res, next), (_req, res) => void res.status(500).json({}));
  app.get("/open", (_req, res) => void res.json({ ok: true }));
  return app;
}

describe("access line fields from an authentication", () => {
  const servers = new LoopbackServers();
  afterEach(() => servers.closeAll());

  const accessLineFor = (lines: Line[], url: string) => lines.find((l) => l.msg !== "handler line" && (l.req as { url?: string } | undefined)?.url === url);

  it("adds them to the access line of a 200, beside the route", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: FIELDS })));

    // Act
    await request(server).get("/guarded/7").expect(200);
    await settle();

    // Assert
    expect(accessLineFor(out.lines, "/guarded/7")).toMatchObject({ ...FIELDS, route: "/guarded/:id", res: { statusCode: 200 } });
  });

  it("adds them to the access line of a 401, which the middleware answers itself", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: FIELDS })));

    // Act
    await request(server).get("/guarded/7").set("Authorization", "Bearer bad").expect(401);
    await settle();

    // Assert
    expect(accessLineFor(out.lines, "/guarded/7")).toMatchObject({ sample_kind: "denied", route: "/guarded/:id", res: { statusCode: 401 } });
    expect(accessLineFor(out.lines, "/guarded/7")).not.toHaveProperty("sample_ref");
  });

  it("adds them to the access line of a 5xx, which pino-http writes through its error object", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: FIELDS })));

    // Act
    await request(server).get("/guarded-fail").expect(500);
    await settle();

    // Assert
    expect(accessLineFor(out.lines, "/guarded-fail")).toMatchObject({ ...FIELDS, msg: "request errored", route: "/guarded-fail", res: { statusCode: 500 } });
  });

  it("adds none when the authentication carries none", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous" })));

    // Act
    await request(server).get("/guarded/7").expect(200);
    await settle();

    // Assert
    const access = accessLineFor(out.lines, "/guarded/7");
    expect(access).toBeDefined();
    expect(access).not.toHaveProperty("sample_kind");
    expect(access).not.toHaveProperty("sample_ref");
  });

  it("adds none to a route that does not run the middleware", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: FIELDS })));

    // Act
    await request(server).get("/open").expect(200);
    await settle();

    // Assert
    const access = accessLineFor(out.lines, "/open");
    expect(access).toMatchObject({ route: "/open", res: { statusCode: 200 } });
    expect(access).not.toHaveProperty("sample_kind");
    expect(access).not.toHaveProperty("sample_ref");
  });

  it("keeps them off the request's other log lines", async () => {
    // Arrange
    const out = capture();
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: FIELDS })));

    // Act
    await request(server).get("/guarded/7").expect(200);
    await settle();

    // Assert
    const handlerLine = out.lines.find((l) => l.event === "test.handler");
    expect(handlerLine).toBeDefined();
    expect(handlerLine).not.toHaveProperty("sample_kind");
    expect(handlerLine).not.toHaveProperty("sample_ref");
  });

  it("never replaces a field the access line already has", async () => {
    // Arrange
    const out = capture();
    const spoofing = { route: "/spoofed", responseTime: "never", res: "never", sample_kind: "member" };
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: spoofing })));

    // Act
    await request(server).get("/guarded/7").expect(200);
    await settle();

    // Assert
    const access = accessLineFor(out.lines, "/guarded/7");
    expect(access).toMatchObject({ sample_kind: "member", route: "/guarded/:id", res: { statusCode: 200 } });
    expect(typeof access?.responseTime).toBe("number");
  });

  it("drops a field named like a key the logger writes itself, and keeps the others", async () => {
    // Arrange
    const out = capture();
    const loggerKeys = ["level", "time", "msg", ...Object.keys(loggerOptions().base ?? {}), "reqId", "appVersion", "platform", "req", "res", "responseTime", "err", "route"];
    const spoofing = Object.fromEntries(loggerKeys.map((key) => [key, "spoofed"]));
    const server = await servers.serve(buildApp(out.logger, authenticatorAnswering({ kind: "anonymous", accessLogFields: { ...spoofing, sample_kind: "member" } })));

    // Act
    await request(server).get("/guarded/7").expect(200);
    await settle();

    // Assert
    const raw = out.raw.find((l) => l.includes('"msg":"request completed"')) ?? "";
    // A JSON reader keeps the last of two equal keys, so a key written twice would let the field win.
    expect(loggerKeys.filter((key) => raw.split(`"${key}":`).length > 2)).toEqual([]);
    expect(raw).not.toContain('"spoofed"');
    expect(accessLineFor(out.lines, "/guarded/7")).toMatchObject({ sample_kind: "member", level: "info" });
  });
});
