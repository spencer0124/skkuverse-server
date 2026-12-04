/**
 * GET /notices/proxy/attachment against a loopback upstream that answers raw bytes, through the real attachment
 * client and axios: a file whose header block a browser accepts is served, even where it breaks HTTP's strict
 * grammar. OUTBOUND_POLICY is FakeOutboundPolicy with an empty request config, so the request may reach 127.0.0.1;
 * the address checks are tested beside src/shared/outbound-guard.util.ts.
 */
import type { AddressInfo } from "node:net";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import { NoticesAttachmentModule } from "../../../src/notices/attachment/notices-attachment.module";
import { NoticesModule } from "../../../src/notices/notices.module";
import { OutboundPolicy, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { FakeOutboundPolicy } from "../../helpers/fakes/perimeter/outbound-policy.fake";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";
import { LoopbackServers } from "../../helpers/nest/loopback-servers";

const PROXY = "/notices/proxy/attachment";
const FILE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

// The header block job.skku.edu answered for a poster on 2026-12-04, without its dates, ETag and CSP. The line that
// opens with a space continues the one above it (obs-fold, RFC 9112 section 5.2): curl and browsers show the file.
const FOLDED_HEADER_BLOCK = [
  "HTTP/1.1 200 OK",
  "Content-Type: image/jpeg",
  "Accept-Ranges: bytes",
  "X-UA-Compatible: IE=Edge",
  "X-Frame-Options: SAMEORIGIN",
  " X-Content-Type-Options: nosniff",
  "Referrer-Policy: strict-origin-when-cross-origin",
  "X-Content-Type-Options: nosniff",
  `Content-Length: ${FILE.length}`,
  "",
  "",
].join("\r\n");

const servers = new LoopbackServers();
let app: NestExpressApplication;
let httpServer: import("http").Server;

beforeAll(async () => {
  app = await buildTestApp({
    imports: [NoticesModule, NoticesAttachmentModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: new FakeRequestAuthenticator() },
      { provide: Clock, useValue: { now: () => new Date("2026-12-04T05:46:00Z") } },
      { provide: OutboundPolicy, useValue: new FakeOutboundPolicy() },
    ],
    role: "api",
  });
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await servers.closeAll();
  await app.close();
});

describe("an upstream whose header block folds a line", () => {
  it("serves the file with its type, as a browser shows it", async () => {
    // Arrange
    const upstream = await servers.serve((req) => req.socket.end(Buffer.concat([Buffer.from(FOLDED_HEADER_BLOCK), FILE])));
    const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/upload/Recruit/poster.jpg`;

    // Act
    const res = await request(httpServer).get(PROXY).query({ url });

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["content-disposition"]).toBe("inline");
    expect(Buffer.compare(res.body as Buffer, FILE)).toBe(0);
  });
});
