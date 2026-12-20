/**
 * Pins the production bootstrap wiring, through the pipeline itself (bootstrapHttpApp, via buildTestApp):
 *
 *  1. LangMiddleware runs app-wide as raw Express middleware, ahead of every module's own middleware. Those answer
 *     early (auth, rate limit) and read the response timer it starts, so req.lang and Vary must land on a module
 *     middleware that answers before the handler, as they land on a handler.
 *
 *  2. express.json is the only body parser ({ bodyParser: false } keeps Nest's own off), so a form body reaches no
 *     handler parsed. It decodes gzip, deflate, br and zstd, and a malformed or oversized compressed body is a 4xx
 *     that leaves the process serving.
 *
 * Each case boots a minimal module (no DB / external APIs), so it covers the wiring without the full AppModule's
 * env + Mongo requirements.
 */
import { Controller, Get, Injectable, Module, Post, Req, type MiddlewareConsumer, type NestMiddleware, type NestModule } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type express from "express";
import { brotliCompressSync, gzipSync, zstdCompressSync } from "node:zlib";
import request from "supertest";
import { CORS_METHODS } from "../../src/http/cors.config";
import config from "../../src/infra/config";
import logger from "../../src/infra/logger";
import { WEBVIEW_ORIGIN } from "../../src/shared/webview-origin.constants";
import { OriginTrust } from "../../src/perimeter/perimeter.ports";
import { FakeOriginTrust } from "../helpers/fakes/perimeter/origin-trust.fake";
import { buildTestApp } from "../helpers/nest/build-test-app";

@Controller("ping")
class PingController {
  @Get()
  ping(@Req() req: express.Request): { lang: unknown } {
    return { lang: (req as { lang?: unknown }).lang };
  }
}

@Module({ controllers: [PingController] })
class MiniModule {}

@Injectable()
class EarlyAnswerMiddleware implements NestMiddleware {
  use(req: express.Request, res: express.Response): void {
    res.json({ lang: (req as { lang?: unknown }).lang });
  }
}

@Module({ controllers: [PingController] })
class EarlyAnswerModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(EarlyAnswerMiddleware).forRoutes("ping");
  }
}

describe("bootstrapHttpApp pipeline with a module middleware that answers early", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await buildTestApp({ imports: [EarlyAnswerModule] });
  });

  afterAll(async () => {
    await app.close();
  });

  it("runs the lang middleware before a module's own middleware that answers early: req.lang and Vary", async () => {
    // Act
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Accept-Language", "en-US,en;q=0.9");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ lang: "en" });
    expect(res.headers["vary"]).toMatch(/\bAccept-Language\b/);
  });

  it("defaults req.lang to ko when no Accept-Language header is sent", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/ping");

    // Assert
    expect(res.body).toEqual({ lang: "ko" });
  });
});

describe("CORS policy", () => {
  let app: NestExpressApplication;
  const originTrust = new FakeOriginTrust();
  originTrust.trusted.add(WEBVIEW_ORIGIN);

  beforeAll(async () => {
    app = await buildTestApp({ imports: [MiniModule], overrides: [{ provide: OriginTrust, useValue: originTrust }] });
  });

  afterAll(async () => {
    await app.close();
  });

  it("allows the webview origin to read a GET", async () => {
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", WEBVIEW_ORIGIN);
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe(WEBVIEW_ORIGIN);
  });

  it("answers the preflight instead of 404ing it", async () => {
    const res = await request(app.getHttpServer())
      .options("/ping")
      .set("Origin", WEBVIEW_ORIGIN)
      .set("Access-Control-Request-Method", "GET");
    expect(res.status).toBeLessThan(300);
    expect(res.headers["access-control-allow-origin"]).toBe(WEBVIEW_ORIGIN);
  });

  it("lets a browser cache the preflight for a day", async () => {
    // Act
    const res = await request(app.getHttpServer())
      .options("/ping")
      .set("Origin", WEBVIEW_ORIGIN)
      .set("Access-Control-Request-Method", "GET");

    // Assert
    expect(res.headers["access-control-max-age"]).toBe("86400");
  });

  it("grants nothing to an origin that is not ours", async () => {
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", "https://evil.test");
    // The response still succeeds — CORS is enforced by the browser, not the
    // server — but without the header the browser discards it.
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("does not offer POST, so /internal/* can never be preflighted from a page", async () => {
    expect([...CORS_METHODS]).not.toContain("POST");
    const res = await request(app.getHttpServer())
      .options("/ping")
      .set("Origin", WEBVIEW_ORIGIN)
      .set("Access-Control-Request-Method", "POST");
    expect(res.headers["access-control-allow-methods"] ?? "").not.toContain("POST");
  });

  it("never sends Allow-Credentials — nothing here is per-user", async () => {
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", WEBVIEW_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("exposes the freshness headers the event map clock correction needs", async () => {
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", WEBVIEW_ORIGIN);
    expect(res.headers["access-control-expose-headers"]).toContain("ETag");
  });

  it("still exposes ETag on a 304 revalidation, from the cors setup alone", async () => {
    // Arrange
    const first = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", WEBVIEW_ORIGIN);
    const etag = String(first.headers["etag"]);

    // Act
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", WEBVIEW_ORIGIN)
      .set("If-None-Match", etag);

    // Assert
    expect(first.headers["etag"]).toBeDefined();
    expect(res.status).toBe(304);
    expect(res.headers["access-control-expose-headers"]).toContain("ETag");
  });

  it("varies on Origin for a trusted, a refused and an absent origin, and grants only the trusted one", async () => {
    // Act
    const trusted = await request(app.getHttpServer()).get("/ping").set("Origin", WEBVIEW_ORIGIN);
    const refused = await request(app.getHttpServer()).get("/ping").set("Origin", "https://evil.test");
    const absent = await request(app.getHttpServer()).get("/ping");

    // Assert
    expect(trusted.headers["access-control-allow-origin"]).toBe(WEBVIEW_ORIGIN);
    for (const res of [trusted, refused, absent]) expect(res.headers["vary"]).toMatch(/\bOrigin\b/);
    expect(refused.headers["access-control-allow-origin"]).toBeUndefined();
    expect(absent.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a refused preflight 204, with no grant and Vary: Origin", async () => {
    // Act
    const res = await request(app.getHttpServer())
      .options("/ping")
      .set("Origin", "https://evil.test")
      .set("Access-Control-Request-Method", "GET");

    // Assert
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers["vary"]).toMatch(/\bOrigin\b/);
  });

  it("never asks the port about a request without an Origin header", async () => {
    // Arrange
    const asked = originTrust.asked.length;

    // Act
    await request(app.getHttpServer()).get("/ping");

    // Assert
    expect(originTrust.asked).toHaveLength(asked);
  });

  it("grants nothing to an origin the port does not trust, a loopback one included", async () => {
    const res = await request(app.getHttpServer())
      .get("/ping")
      .set("Origin", "http://localhost:5173");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("CORS policy when ORIGIN_TRUST throws", () => {
  let app: NestExpressApplication;
  const failing = new FakeOriginTrust();
  failing.failure = new Error("origin trust unavailable");

  beforeAll(async () => {
    app = await buildTestApp({ imports: [MiniModule], overrides: [{ provide: OriginTrust, useValue: failing }] });
  });

  afterAll(async () => {
    await app.close();
  });

  it("refuses the origin with Vary: Origin, a preflight still 204, and logs the failure", async () => {
    // Arrange
    const errorLog = jest.spyOn(logger, "error");

    try {
      // Act
      const get = await request(app.getHttpServer()).get("/ping").set("Origin", WEBVIEW_ORIGIN);
      const preflight = await request(app.getHttpServer()).options("/ping").set("Origin", WEBVIEW_ORIGIN).set("Access-Control-Request-Method", "GET");

      // Assert
      expect(get.status).toBe(200);
      expect(get.headers["access-control-allow-origin"]).toBeUndefined();
      expect(get.headers["vary"]).toMatch(/\bOrigin\b/);
      expect(preflight.status).toBe(204);
      expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
      expect(errorLog).toHaveBeenCalledWith(expect.objectContaining({ event: "http.cors.origin_trust_failed", err: failing.failure }), expect.any(String));
    } finally {
      errorLog.mockRestore();
    }
  });
});

@Controller("pipeline")
class PipelineController {
  @Get()
  ip(@Req() req: express.Request): { ip: string | undefined } {
    return { ip: req.ip };
  }

  @Post()
  echo(@Req() req: express.Request): { bodyLength: number } {
    return { bodyLength: JSON.stringify(req.body ?? null).length };
  }
}

@Module({ controllers: [PipelineController] })
class PipelineModule {}

type StackLayer = { name: string };

function layerNames(app: NestExpressApplication): string[] {
  const instance = app.getHttpAdapter().getInstance() as { router: { stack: StackLayer[] } };
  return instance.router.stack.map((layer) => layer.name);
}

/** The first `count` layers: the ones bootstrapHttpApp mounts before Nest adds its own. Express 5 adds none ahead of them. */
function pipelineLayers(app: NestExpressApplication, count: number): string[] {
  return layerNames(app).slice(0, count);
}

describe("bootstrapHttpApp pipeline", () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await buildTestApp({ imports: [PipelineModule] });
  });

  afterAll(async () => {
    await app.close();
  });

  it("mounts helmet, request logging, the JSON parser and the lang middleware in that order", () => {
    // Arrange
    // pino-http's middleware is named `result`; the lang wrapper is an inline arrow.
    const expected = ["helmetMiddleware", "requestContext", "result", "jsonParser", "<anonymous>"];

    // Act
    const layers = pipelineLayers(app, expected.length + 1);

    // Assert
    expect(layers.slice(0, expected.length)).toEqual(expected);
    expect(layers.at(-1)).not.toBe("noStoreMiddleware");
  });

  it("trusts one proxy hop, so req.ip is the rightmost X-Forwarded-For address", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/pipeline").set("X-Forwarded-For", "203.0.113.1, 198.51.100.7");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.ip).toBe("198.51.100.7");
  });

  it("sends helmet's headers", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/pipeline");

    // Assert
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("SAMEORIGIN");
  });

  it("tags each response with an X-Request-Id, echoing a valid one the client sent", async () => {
    // Act
    const generated = await request(app.getHttpServer()).get("/pipeline");
    const echoed = await request(app.getHttpServer()).get("/pipeline").set("X-Request-Id", "req-123");

    // Assert
    expect(generated.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(echoed.headers["x-request-id"]).toBe("req-123");
  });

  it("parses a JSON body up to 100 kB and refuses a larger one", async () => {
    // Arrange
    const under = { text: "x".repeat(90_000) };
    const over = { text: "x".repeat(110_000) };

    // Act
    const accepted = await request(app.getHttpServer()).post("/pipeline").send(under);
    const refused = await request(app.getHttpServer()).post("/pipeline").send(over);

    // Assert
    expect(accepted.status).toBe(201);
    expect(accepted.body.data.bodyLength).toBe(JSON.stringify(under).length);
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.body.data).toBeUndefined();
  });

  it("answers a JSON body over 100 kB with 413 PAYLOAD_TOO_LARGE on any method, and reports no fault", async () => {
    // Arrange
    const over = JSON.stringify({ text: "x".repeat(110_000) });
    const errorLog = jest.spyOn(logger, "error");
    const send = (req: request.Test) => req.set("Content-Type", "application/json").send(over);

    try {
      // Act
      const responses = [
        await send(request(app.getHttpServer()).post("/pipeline")),
        await send(request(app.getHttpServer()).get("/pipeline")),
        await send(request(app.getHttpServer()).put("/nowhere")),
      ];

      // Assert
      for (const res of responses) {
        expect(res.status).toBe(413);
        expect(res.body).toEqual({ error: { code: "PAYLOAD_TOO_LARGE", message: "request entity too large" } });
      }
      expect(errorLog).not.toHaveBeenCalled();
    } finally {
      errorLog.mockRestore();
    }
  });

  it("answers an unsupported JSON charset with 415 HTTP_ERROR, and malformed JSON with 400 HTTP_ERROR", async () => {
    // Act
    const charset = await request(app.getHttpServer())
      .post("/pipeline")
      .set("Content-Type", "application/json; charset=latin1")
      .send("{}");
    const malformed = await request(app.getHttpServer())
      .post("/pipeline")
      .set("Content-Type", "application/json")
      .send("{bad");

    // Assert
    expect(charset.status).toBe(415);
    expect(charset.body).toEqual({ error: { code: "HTTP_ERROR", message: 'unsupported charset "LATIN1"' } });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe("HTTP_ERROR");
  });

  function postCompressed(encoding: string, bytes: Buffer): request.Test {
    // supertest would serialize a Buffer as JSON; the bytes go out as they are.
    return request(app.getHttpServer())
      .post("/pipeline")
      .set({ "Content-Type": "application/json", "Content-Encoding": encoding })
      .serialize((sent: string | Buffer) => sent as unknown as string)
      .send(bytes);
  }

  it("answers a compressed body with an unknown utf- charset with 415 HTTP_ERROR, and keeps serving", async () => {
    // Arrange
    const refused = postCompressed("gzip", Buffer.from("not compressed")).set("Content-Type", "application/json; charset=utf-99");

    // Act
    const res = await refused;
    const next = await request(app.getHttpServer()).get("/pipeline");

    // Assert
    expect(res.status).toBe(415);
    expect(res.body).toEqual({ error: { code: "HTTP_ERROR", message: 'unsupported charset "UTF-99"' } });
    expect(next.status).toBe(200);
  });

  it.each<[string, (bytes: string) => Buffer]>([
    ["gzip", (bytes) => gzipSync(bytes)],
    ["br", (bytes) => brotliCompressSync(bytes)],
    ["zstd", (bytes) => zstdCompressSync(bytes)],
  ])("parses a %s JSON body, refuses one that inflates past 100 kB with 413 and a malformed one with 400", async (encoding, compress) => {
    // Arrange
    const small = JSON.stringify({ a: 1 });
    const bomb = JSON.stringify({ text: "x".repeat(200_000) });

    // Act
    const parsed = await postCompressed(encoding, compress(small));
    const tooLarge = await postCompressed(encoding, compress(bomb));
    const malformed = await postCompressed(encoding, Buffer.from("not compressed"));

    // Assert
    expect([parsed.status, parsed.body.data?.bodyLength]).toEqual([201, small.length]);
    expect([tooLarge.status, tooLarge.body.error?.code]).toEqual([413, "PAYLOAD_TOO_LARGE"]);
    expect([malformed.status, malformed.body.error?.code]).toEqual([400, "HTTP_ERROR"]);
  });

  it("leaves a form body unparsed, so the handler sees no body", async () => {
    // Act
    const res = await request(app.getHttpServer())
      .post("/pipeline")
      .set("Content-Type", "application/x-www-form-urlencoded")
      .send("a=1&b[c]=2");

    // Assert
    expect(res.status).toBe(201);
    expect(res.body.data.bodyLength).toBe(JSON.stringify(null).length);
  });

  it("runs the lang middleware before the handler: meta.lang and Vary", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/pipeline").set("Accept-Language", "en-US,en;q=0.9");

    // Assert
    expect(res.body.meta).toEqual({ lang: "en" });
    expect(res.headers["vary"]).toContain("Accept-Language");
  });

  it("leaves Cache-Control alone while the cache is on", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/pipeline");

    // Assert
    expect(layerNames(app)).not.toContain("noStoreMiddleware");
    expect(res.headers["cache-control"]).toBeUndefined();
  });
});

describe("bootstrapHttpApp pipeline with PERIMETER_MODE=local-dev", () => {
  let app: NestExpressApplication;
  let mode: jest.ReplaceProperty<typeof config.perimeter.mode>;

  beforeAll(async () => {
    mode = jest.replaceProperty(config.perimeter, "mode", "local-dev");
    const originTrust = new FakeOriginTrust();
    originTrust.trusted.add("http://localhost:5173");
    app = await buildTestApp({ imports: [PipelineModule], overrides: [{ provide: OriginTrust, useValue: originTrust }] });
  });

  afterAll(async () => {
    await app.close();
    mode.restore();
  });

  it("mounts the local-dev request filter first, before helmet", () => {
    // Act
    const layers = pipelineLayers(app, 2);

    // Assert
    expect(layers).toEqual(["localDevRequestFilter", "helmetMiddleware"]);
  });

  it("answers a loopback request and refuses a forwarded one or one for another host", async () => {
    // Act
    const direct = await request(app.getHttpServer()).get("/pipeline");
    const forwarded = await request(app.getHttpServer()).get("/pipeline").set("X-Forwarded-For", "203.0.113.1");
    const rebound = await request(app.getHttpServer()).get("/pipeline").set("Host", "rebind.example:3000");

    // Assert
    expect(direct.status).toBe(200);
    expect(forwarded.status).toBe(403);
    expect(forwarded.body).toEqual({ error: { code: "LOCAL_DEV_ONLY", message: "A local-development server answers requests from this machine only" } });
    expect(rebound.status).toBe(403);
  });

  it("refuses a cross-site simple POST and keeps a loopback origin's", async () => {
    // Act
    const crossSite = await request(app.getHttpServer())
      .post("/pipeline")
      .set("Origin", "https://evil.example")
      .set("Sec-Fetch-Site", "cross-site")
      .set("Content-Type", "text/plain")
      .send("{}");
    const loopback = await request(app.getHttpServer()).get("/pipeline").set("Origin", "http://localhost:5173");

    // Assert
    expect(crossSite.status).toBe(403);
    expect(crossSite.body).toEqual({ error: { code: "LOCAL_DEV_ONLY", message: "A local-development server answers requests from this machine only" } });
    expect(loopback.status).toBe(200);
  });
});

describe("bootstrapHttpApp pipeline with CACHE=off", () => {
  let app: NestExpressApplication;
  let cacheEnabled: jest.ReplaceProperty<boolean>;

  beforeAll(async () => {
    cacheEnabled = jest.replaceProperty(config.cache, "enabled", false);
    app = await buildTestApp({ imports: [PipelineModule] });
  });

  afterAll(async () => {
    await app.close();
    cacheEnabled.restore();
  });

  it("mounts the no-store middleware last, after the lang middleware", () => {
    // Act
    const layers = pipelineLayers(app, 6);

    // Assert
    expect(layers).toEqual(["helmetMiddleware", "requestContext", "result", "jsonParser", "<anonymous>", "noStoreMiddleware"]);
  });

  it("answers every response with Cache-Control: no-store", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/pipeline");

    // Assert
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});
