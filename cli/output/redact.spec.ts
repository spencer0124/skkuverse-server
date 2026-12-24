import { redactorFor } from "./redact";

const HOST = "cluster0.abcde.example.net";
const [USER, SECRET] = ["reader", ["s3", "cr", "et"].join("/")];
const redact = redactorFor(`mongodb+srv://${USER}:${encodeURIComponent(SECRET)}@${HOST}/?retryWrites=true`);

describe("redactorFor", () => {
  it.each([
    ["the whole string", `cannot use mongodb+srv://${USER}:${encodeURIComponent(SECRET)}@${HOST}/`],
    ["the password, encoded or not", `bad ${SECRET} and ${encodeURIComponent(SECRET)}`],
    ["the host", `no answer from ${HOST}`],
    ["a replica host the SRV name resolves to", "connection to ac-1-shard-00-01.abcde.example.net:27017 closed"],
    ["an address", "connect ECONNREFUSED 10.0.12.34:27017"],
    ["another connection string", "mongodb://a:b@elsewhere/"],
  ])("takes out %s", (_label, text) => {
    const said = redact(text);

    expect(said).toContain("<redacted>");
    for (const secret of [SECRET, encodeURIComponent(SECRET), "abcde.example.net", "10.0.12.34", "elsewhere"]) expect(said).not.toContain(secret);
  });

  it("leaves everything else as it is, a word that is also the user's name included", () => {
    expect(redact("the reader sees version 3.7.0 at 37.365922, 127.107774")).toBe("the reader sees version 3.7.0 at 37.365922, 127.107774");
  });

  it("still takes out addresses when there is no connection string", () => {
    expect(redactorFor(undefined)("read ECONNRESET from 52.79.1.2")).toBe("read ECONNRESET from <redacted>");
  });
});
