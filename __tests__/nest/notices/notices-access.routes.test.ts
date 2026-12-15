/**
 * Which notices routes ask ACCESS_POLICY, and for which class (ADR 0023): the list routes ask for `notices-list`,
 * the detail, calendar and places routes for `notices-item`, and the tab layout, the attachment proxy, the two
 * share routes and the internal dispatch ask for none. A refusal answers 401 `UNAUTHORIZED` or 403 `FORBIDDEN` before the handler runs, and
 * a rejected token still answers 401 `AUTH_INVALID` with no decision asked. Which principal a class admits is policy,
 * tested beside the implementation that holds it.
 *
 * The app boots every notices module through the production pipeline (buildTestApp). The repositories, the dispatch
 * client and the clock are fakes, and so are the perimeter ports the routes reach.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { BuildingRepository } from "../../../src/building/building.repository";
import { BuildingPlaceRepository } from "../../../src/building/place/building-place.repository";
import { Clock } from "../../../src/infra/clock";
import { NoticesAttachmentModule } from "../../../src/notices/attachment/notices-attachment.module";
import { NoticesDetailModule } from "../../../src/notices/detail/notices-detail.module";
import { NoticesDetailRepository } from "../../../src/notices/detail/notices-detail.repository";
import { NoticesDispatchClient } from "../../../src/notices/dispatch/notices-dispatch.client";
import { NoticesDispatchModule } from "../../../src/notices/dispatch/notices-dispatch.module";
import { NoticesDispatchRepository } from "../../../src/notices/dispatch/notices-dispatch.repository";
import { NoticesLinkPreviewsRepository } from "../../../src/notices/link-previews/notices-link-previews.repository";
import { NoticesListModule } from "../../../src/notices/list/notices-list.module";
import { NoticesListRepository } from "../../../src/notices/list/notices-list.repository";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesOverviewModule } from "../../../src/notices/overview/notices-overview.module";
import { NoticesTabsModule } from "../../../src/notices/tabs/notices-tabs.module";
import { NoticesV2DetailModule } from "../../../src/notices/v2/detail/notices-v2-detail.module";
import { NoticesV2ListModule } from "../../../src/notices/v2/list/notices-v2-list.module";
import { NoticesV2Module } from "../../../src/notices/v2/notices-v2.module";
import { NoticesV2PlacesModule } from "../../../src/notices/v2/places/notices-v2-places.module";
import { NoticesV2PlacesRepository } from "../../../src/notices/v2/places/notices-v2-places.repository";
import { AccessPolicy, InternalAuthorizer, OutboundPolicy, RequestAuthenticator, type AccessClass } from "../../../src/perimeter/perimeter.ports";
import { SchedulingModule } from "../../../src/scheduling/scheduling.module";
import { FakeBuildingPlaceRepository } from "../../helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../helpers/fakes/notices/notices-detail.repository.fake";
import { FakeNoticesDispatchClient } from "../../helpers/fakes/notices/notices-dispatch.client.fake";
import { FakeNoticesDispatchRepository } from "../../helpers/fakes/notices/notices-dispatch.repository.fake";
import { FakeNoticesLinkPreviewsRepository } from "../../helpers/fakes/notices/notices-link-previews.repository.fake";
import { FakeNoticesListRepository } from "../../helpers/fakes/notices/notices-list.repository.fake";
import { FakeNoticesV2PlacesRepository } from "../../helpers/fakes/notices/notices-v2-places.repository.fake";
import { FakeAccessPolicy } from "../../helpers/fakes/perimeter/access-policy.fake";
import { FakeInternalAuthorizer } from "../../helpers/fakes/perimeter/internal-authorizer.fake";
import { FakeOutboundPolicy } from "../../helpers/fakes/perimeter/outbound-policy.fake";
import { answerByBearer, FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOTICE = "skku-notice02/1001";
const ROUTES: ReadonlyArray<readonly [AccessClass, string]> = [
  ["notices-list", "/notices"],
  ["notices-list", "/notices/source/skku-notice02"],
  ["notices-list", "/notices/overview?sourceIds=skku-notice02&q=scholarship"],
  ["notices-list", "/v2/notices"],
  ["notices-list", "/v2/notices/source/skku-notice02"],
  ["notices-item", `/notices/${NOTICE}`],
  ["notices-item", `/notices/${NOTICE}/schedule.ics`],
  ["notices-item", `/v2/notices/${NOTICE}`],
  ["notices-item", `/v2/notices/${NOTICE}/schedule.ics`],
  ["notices-item", "/v2/notices/places"],
];

const accessPolicy = new FakeAccessPolicy();
const authenticator = new FakeRequestAuthenticator();
const internalAuthorizer = new FakeInternalAuthorizer();
let app: NestExpressApplication;
let httpServer: import("http").Server;

beforeAll(async () => {
  app = await buildTestApp({
    imports: [
      SchedulingModule,
      NoticesModule,
      NoticesTabsModule,
      NoticesListModule,
      NoticesOverviewModule,
      NoticesAttachmentModule,
      NoticesDetailModule,
      NoticesDispatchModule,
      NoticesV2Module,
      NoticesV2ListModule,
      NoticesV2PlacesModule,
      NoticesV2DetailModule,
    ],
    overrides: [
      { provide: AccessPolicy, useValue: accessPolicy },
      { provide: RequestAuthenticator, useValue: authenticator },
      { provide: InternalAuthorizer, useValue: internalAuthorizer },
      { provide: OutboundPolicy, useValue: new FakeOutboundPolicy() },
      { provide: NoticesListRepository, useValue: new FakeNoticesListRepository() },
      { provide: NoticesDetailRepository, useValue: new FakeNoticesDetailRepository() },
      { provide: NoticesLinkPreviewsRepository, useValue: new FakeNoticesLinkPreviewsRepository() },
      { provide: NoticesV2PlacesRepository, useValue: new FakeNoticesV2PlacesRepository() },
      { provide: NoticesDispatchRepository, useValue: new FakeNoticesDispatchRepository() },
      { provide: NoticesDispatchClient, useValue: new FakeNoticesDispatchClient() },
      { provide: BuildingRepository, useValue: new FakeBuildingRepository() },
      { provide: BuildingPlaceRepository, useValue: new FakeBuildingPlaceRepository() },
      { provide: Clock, useValue: { now: () => new Date("2026-12-14T03:00:00.000Z") } },
    ],
    role: "api",
  });
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  accessPolicy.decision = { allowed: true };
  accessPolicy.calls.length = 0;
  authenticator.answer = answerByBearer(["bad"]);
  internalAuthorizer.allowed = true;
});

describe("AccessRoute on the notices routes", () => {
  it.each(ROUTES)("asks for %s once on GET %s, with the principal and the request as received", async (accessClass, target) => {
    // Act
    await request(httpServer).get(target);
    await request(httpServer).get(target).set("Authorization", "Bearer valid");

    // Assert
    expect(accessPolicy.calls.map(({ accessClass: asked, principal, request: seen }) => [asked, principal, seen.method, seen.target])).toEqual([
      [accessClass, { kind: "anonymous" }, "GET", target],
      [accessClass, { kind: "user", uid: "uid-valid", signInProvider: "anonymous", emailDomain: null }, "GET", target],
    ]);
  });

  it.each([
    ["unauthenticated", 401, { error: { code: "UNAUTHORIZED", message: "authentication required" } }],
    ["forbidden", 403, { error: { code: "FORBIDDEN", message: "access denied" } }],
  ] as const)("answers the %s refusal %i on every route, before the handler runs", async (reason, status, body) => {
    // Arrange
    accessPolicy.decision = { allowed: false, reason };

    // Act
    const answers = await Promise.all(ROUTES.map(([, target]) => request(httpServer).get(target)));

    // Assert
    expect(answers.map((res) => [res.status, res.body])).toEqual(ROUTES.map(() => [status, body]));
  });

  it.each(ROUTES)("answers a rejected token on GET %s 401 AUTH_INVALID with no decision asked, even when every decision refuses", async (_accessClass, target) => {
    // Arrange
    accessPolicy.decision = { allowed: false, reason: "forbidden" };

    // Act
    const res = await request(httpServer).get(target).set("Authorization", "Bearer bad");

    // Assert
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: "AUTH_INVALID", message: "Invalid auth token" } });
    expect(accessPolicy.calls).toEqual([]);
  });

  it("asks for no class on the tab layout, the attachment proxy and the internal dispatch, and answers them as before when every decision refuses", async () => {
    // Arrange
    accessPolicy.decision = { allowed: false, reason: "unauthenticated" };

    // Act
    const tabs = await request(httpServer).get("/notices/tabs");
    const attachment = await request(httpServer).get("/notices/proxy/attachment");
    const dispatch = await request(httpServer).post("/internal/notices/dispatch-pending").send({ source: "test" });

    // Assert
    expect([tabs.status, attachment.status, dispatch.status]).toEqual([200, 400, 200]);
    expect(accessPolicy.calls).toEqual([]);
  });

  it("asks for no class on the share routes, and answers them as before when every decision refuses", async () => {
    // Arrange
    accessPolicy.decision = { allowed: false, reason: "unauthenticated" };

    // Act
    const byCode = await request(httpServer).get("/v2/notices/share/code0001");
    const byArticle = await request(httpServer).get(`/v2/notices/${NOTICE}/public`);

    // Assert
    expect([byCode.status, byArticle.status]).toEqual([404, 404]);
    expect(accessPolicy.calls).toEqual([]);
  });
});
