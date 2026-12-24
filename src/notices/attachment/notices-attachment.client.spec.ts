jest.mock("axios", () => ({ get: jest.fn() }));

import { Readable } from "stream";
import axios from "axios";
import { FakeOutboundPolicy, FakeOutboundRefusal } from "../../../__tests__/helpers/fakes/perimeter/outbound-policy.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import type { OutboundPolicy } from "../../perimeter/perimeter.ports";
import { NoticesAttachmentClient } from "./notices-attachment.client";

const get = axios.get as unknown as jest.Mock;
let nowMs = Date.parse("2026-10-14T00:00:00Z");
const clock: Clock = { now: () => new Date(nowMs) };
const outbound = new FakeOutboundPolicy();
outbound.config = { proxy: false, maxRedirects: 5 };

function session(id: string) {
  return { headers: { "set-cookie": [`PHPSESSID=${id}; path=/`] }, data: Readable.from([]) };
}

let client: NoticesAttachmentClient;

beforeEach(() => {
  get.mockReset();
  client = new NoticesAttachmentClient(clock, asReal<OutboundPolicy>(outbound));
});

afterEach(() => client.onModuleDestroy());

describe("NoticesAttachmentClient.fetchSessionId", () => {
  it("fetches through the policy's request config and caches the session per host for its TTL", async () => {
    get.mockResolvedValueOnce(session("first")).mockResolvedValueOnce(session("second"));

    const first = await client.fetchSessionId("https://nano.skku.edu/board?no=1");
    const cached = await client.fetchSessionId("https://nano.skku.edu/board?no=2");
    nowMs += 5 * 60 * 1000;
    const expired = await client.fetchSessionId("https://nano.skku.edu/board?no=3");

    expect([first, cached, expired]).toEqual(["first", "first", "second"]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0][1]).toMatchObject({ proxy: false, maxRedirects: 5, timeout: 10_000, responseType: "stream" });
  });

  it("refetches on a fresh request even inside the TTL", async () => {
    get.mockResolvedValueOnce(session("first")).mockResolvedValueOnce(session("fresh"));
    await client.fetchSessionId("https://nano.skku.edu/board");

    const fresh = await client.fetchSessionId("https://nano.skku.edu/board", { fresh: true });

    expect(fresh).toBe("fresh");
  });

  it("closes the board page unread once it has the cookie", async () => {
    const page = session("first");
    get.mockResolvedValueOnce(page);

    await client.fetchSessionId("https://nano.skku.edu/board");

    expect(page.data.destroyed).toBe(true);
  });
});

describe("NoticesAttachmentClient.fetchAttachment", () => {
  it("translates the upstream's content type, declared length and stream", async () => {
    const data = Readable.from([Buffer.from("%PDF")]);
    get.mockResolvedValueOnce({ headers: { "content-type": "application/pdf", "content-length": "4" }, data });

    const upstream = await client.fetchAttachment("https://www.skku.edu/a.pdf", { "User-Agent": "Mozilla/5.0" });

    expect(upstream).toEqual({ contentType: "application/pdf", contentLength: 4, body: data });
    expect(get.mock.calls[0][1]).toMatchObject({ headers: { "User-Agent": "Mozilla/5.0" }, timeout: 15_000, proxy: false });
  });

  it.each([
    ["no headers", {}, { contentType: undefined, contentLength: undefined }],
    ["an unreadable length", { "content-length": "lots" }, { contentType: undefined, contentLength: undefined }],
    ["a non-string type", { "content-type": ["a", "b"] }, { contentType: undefined, contentLength: undefined }],
  ])("leaves out what the upstream does not declare: %s", async (_label, headers, expected) => {
    get.mockResolvedValueOnce({ headers, data: Readable.from([]) });

    const upstream = await client.fetchAttachment("https://www.skku.edu/a.pdf", {});

    expect(upstream).toMatchObject(expected);
  });

  it.each([
    ["a policy rejection", new FakeOutboundRefusal("blocked"), { code: "FORBIDDEN", httpStatus: 403 }],
    ["a non-2xx", Object.assign(new Error("404"), { response: { status: 404 } }), { code: "UPSTREAM_ERROR", httpStatus: 502 }],
    ["a timeout", Object.assign(new Error("timeout"), { code: "ECONNABORTED" }), { code: "UPSTREAM_ERROR", httpStatus: 502 }],
  ])("maps %s", async (_label, err, expected) => {
    get.mockRejectedValueOnce(err);

    await expect(client.fetchAttachment("https://www.skku.edu/a.pdf", {})).rejects.toMatchObject(expected);
  });

  it("rethrows an error that is neither, as a bug", async () => {
    get.mockRejectedValueOnce(new TypeError("bug"));

    await expect(client.fetchAttachment("https://www.skku.edu/a.pdf", {})).rejects.toThrow(TypeError);
  });
});
