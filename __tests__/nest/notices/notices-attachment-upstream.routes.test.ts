import http from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import * as attachmentConstants from "../../../src/notices/attachment/notices-attachment.constants";
import { NoticesAttachmentModule } from "../../../src/notices/attachment/notices-attachment.module";
import { NoticesModule } from "../../../src/notices/notices.module";
import { OutboundPolicy, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { FakeOutboundPolicy } from "../../helpers/fakes/perimeter/outbound-policy.fake";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";
import { LoopbackServers } from "../../helpers/nest/loopback-servers";

const PROXY = "/notices/proxy/attachment";
const FILE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

// obs-fold, RFC 9112 section 5.2: a line that opens with a space continues the one above it.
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
    const upstream = await servers.serve((req) => req.socket.end(Buffer.concat([Buffer.from(FOLDED_HEADER_BLOCK), FILE])));
    const url = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/upload/Recruit/poster.jpg`;

    const res = await request(httpServer).get(PROXY).query({ url });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["content-disposition"]).toBe("inline");
    expect(Buffer.compare(res.body as Buffer, FILE)).toBe(0);
  });
});

describe("an upstream the proxy stops reading", () => {
  async function stalledUpstream(headers: http.OutgoingHttpHeaders): Promise<{ url: string; closed: Promise<void> }> {
    let markClosed!: () => void;
    const closed = new Promise<void>((resolve) => (markClosed = resolve));
    const upstream = await servers.serve((req, res) => {
      req.socket.once("close", markClosed);
      res.writeHead(200, headers);
      res.write(FILE);
    });
    return { url: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/upload/notice.pdf`, closed };
  }

  function stateWithin(ms: number, closed: Promise<void>): Promise<"closed" | "still open"> {
    return Promise.race([closed.then(() => "closed" as const), delay(ms, undefined, { ref: false }).then(() => "still open" as const)]);
  }

  function fetchRaw(url: string): Promise<{ status: number; complete: boolean }> {
    const { port } = httpServer.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port, path: `${PROXY}?url=${encodeURIComponent(url)}` }, (res) => {
        res.resume();
        res.on("close", () => resolve({ status: res.statusCode ?? 0, complete: res.complete }));
      });
      req.on("error", reject);
    });
  }

  function limit(name: "MAX_ATTACHMENT_BYTES" | "IDLE_TRANSFER_MS" | "MAX_TRANSFER_MS", value: number): void {
    jest.replaceProperty(attachmentConstants, name, value);
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("closes the upstream connection of a file declared over the size cap, unread", async () => {
    const { url, closed } = await stalledUpstream({ "Content-Type": "application/pdf", "Content-Length": String(attachmentConstants.MAX_ATTACHMENT_BYTES + 1) });

    const res = await request(httpServer).get(PROXY).query({ url });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ error: { code: "UPSTREAM_TOO_LARGE", message: "attachment too large" } });
    await expect(stateWithin(2_000, closed)).resolves.toBe("closed");
  });

  it("ends the download and closes the upstream connection when the upstream goes idle", async () => {
    limit("IDLE_TRANSFER_MS", 50);
    const { url, closed } = await stalledUpstream({ "Content-Type": "application/pdf" });

    const res = await Promise.race([fetchRaw(url), delay(2_000, undefined, { ref: false }).then(() => "still downloading" as const)]);

    expect(res).toEqual({ status: 200, complete: false });
    await expect(stateWithin(2_000, closed)).resolves.toBe("closed");
  });
});
