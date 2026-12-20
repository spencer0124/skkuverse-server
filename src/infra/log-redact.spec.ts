import { maskUrl, serializeError } from "./log-redact";
import { UpstreamError } from "./upstream.error";

const FAKE_KEY = "TESTKEY123";

describe("maskUrl", () => {
  it.each([
    [
      "the Seoul subway API",
      `http://swopenapi.seoul.go.kr/api/subway/${FAKE_KEY}/json/realtimePosition/0/400/2%ED%98%B8%EC%84%A0`,
      "http://swopenapi.seoul.go.kr/api/subway/[REDACTED]/json/realtimePosition/0/400/2%ED%98%B8%EC%84%A0",
    ],
    [
      "Seoul open data on port 8088",
      `http://openapi.seoul.go.kr:8088/${FAKE_KEY}/xml/CardSubwayStatsNew/1/5/20261020`,
      "http://openapi.seoul.go.kr:8088/[REDACTED]/xml/CardSubwayStatsNew/1/5/20261020",
    ],
  ])("masks the key %s takes in its path", (_name, url, masked) => {
    const out = maskUrl(url);

    expect(out).toBe(masked);
    expect(out).not.toContain(FAKE_KEY);
  });

  it("leaves the path of any other host alone, response-type segment or not", () => {
    const url = "https://api.skkuverse.com/subway/stations/json/1";

    expect(maskUrl(url)).toBe(url);
  });

  it.each(["serviceKey", "key", "KEY", "apiKey", "appKey", "access_token", "client_secret"])(
    "masks the query parameter %s",
    (name) => {
      const out = maskUrl(`https://apis.data.go.kr/x/getRestDeInfo?${name}=${FAKE_KEY}&solYear=2026`);

      expect(out).toBe(`https://apis.data.go.kr/x/getRestDeInfo?${name}=%5BREDACTED%5D&solYear=2026`);
    },
  );

  it("masks the path key of a relative Seoul URL only when it names the host", () => {
    const relative = `/api/subway/${FAKE_KEY}/json/realtimePosition/0/400/x`;

    expect(maskUrl(relative)).toBe(relative);
  });
});

describe("serializeError", () => {
  it("logs an upstream failure's kind and fields beside the upstream", () => {
    const err = new UpstreamError("example auth (list, 401, unknown key)", "example", { failure: { kind: "auth", status: 401, message: "unknown key" } });

    const logged = serializeError(err);

    expect(logged).toMatchObject({ type: "UpstreamError", message: "example auth (list, 401, unknown key)", upstream: "example" });
    expect((logged as { failure?: unknown }).failure).toEqual({ kind: "auth", status: 401, message: "unknown key" });
  });

  it("logs a plain object with a message as it is, its URL masked and the request config still left out", () => {
    const err = Object.assign(new Error("failed"), {
      config: { url: `https://example.invalid/x?serviceKey=${FAKE_KEY}` },
      refusal: { message: "refused", url: `https://example.invalid/x?serviceKey=${FAKE_KEY}` },
    });

    const logged = serializeError(err) as Record<string, unknown>;

    expect(logged.refusal).toEqual({ message: "refused", url: "https://example.invalid/x?serviceKey=%5BREDACTED%5D" });
    expect(logged).not.toHaveProperty("config");
    expect(JSON.stringify(logged)).not.toContain(FAKE_KEY);
  });

  it("logs the code and message an upstream answered with", () => {
    const err = new UpstreamError("example error code (list)", "example", { headerCd: "7", headerMsg: "refused" });

    const logged = serializeError(err);

    expect(logged).toMatchObject({ upstream: "example", headerCd: "7", headerMsg: "refused" });
    expect(logged).not.toHaveProperty("failure.kind");
  });
});
