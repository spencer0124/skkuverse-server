import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesTabsModule } from "../../../src/notices/tabs/notices-tabs.module";
import { RateLimitPolicy, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { SchedulingModule } from "../../../src/scheduling/scheduling.module";
import { answerByBearer, FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { FakeRateLimitPolicy } from "../../helpers/fakes/perimeter/rate-limit-policy.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

let app: NestExpressApplication;
let httpServer: import("http").Server;
let rateLimitPolicy: FakeRateLimitPolicy;
const authenticator = new FakeRequestAuthenticator();
authenticator.answer = answerByBearer(["bad"]);

beforeEach(async () => {
  rateLimitPolicy = new FakeRateLimitPolicy();
  app = await buildTestApp({
    imports: [SchedulingModule, NoticesModule, NoticesTabsModule],
    overrides: [
      { provide: RateLimitPolicy, useValue: rateLimitPolicy },
      { provide: RequestAuthenticator, useValue: authenticator },
      { provide: Clock, useValue: { now: () => new Date("2026-10-26T03:00:00.000Z") } },
    ],
    role: "api",
  });
  httpServer = app.getHttpServer();
});

afterEach(async () => {
  await app.close();
});

describe("auth runs before the principal-keyed rate limit", () => {
  it("hands the notices limiter a signed-in request with its user already set", async () => {
    // Act
    const res = await request(httpServer).get("/notices/tabs").set("Authorization", "Bearer valid-token");

    // Assert
    expect(res.status).toBe(200);
    expect(rateLimitPolicy.principals).toEqual([{ limitClass: "notices", principal: { kind: "user", uid: "uid-valid-token", signInProvider: "anonymous", emailDomain: null } }]);
  });

  it("answers a rejected credential 401 AUTH_INVALID with every limit count at zero, even with every class refusing", async () => {
    // Arrange
    for (const limitClass of ["general", "notices"] as const) rateLimitPolicy.refused.add(limitClass);

    // Act
    const tabs = await request(httpServer).get("/notices/tabs").set("Authorization", "Bearer bad");

    // Assert
    expect(tabs.status).toBe(401);
    expect(tabs.body).toEqual({ error: { code: "AUTH_INVALID", message: "Invalid auth token" } });
    expect(Object.fromEntries(rateLimitPolicy.counts)).toEqual({ general: 0, notices: 0 });
  });

  it("hands the notices limiter a signed-out request as anonymous, which it keys by IP", async () => {
    // Act
    const res = await request(httpServer).get("/notices/tabs");

    // Assert
    expect(res.status).toBe(200);
    expect(rateLimitPolicy.principals).toEqual([{ limitClass: "notices", principal: { kind: "anonymous" } }]);
  });

  it("answers 429 RATE_LIMIT when the notices class refuses a signed-in request", async () => {
    // Arrange
    rateLimitPolicy.refused.add("notices");

    // Act
    const res = await request(httpServer).get("/notices/tabs").set("Authorization", "Bearer valid-token");

    // Assert
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: { code: "RATE_LIMIT", message: "Too many requests" } });
  });
});
