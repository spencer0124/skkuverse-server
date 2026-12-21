import { hasUserinfo, isAbsoluteHttpsUrl, isNonEmptyWithoutWhitespace, isRootRelativePath } from "./link-target.util";

describe("isRootRelativePath", () => {
  it.each(["/", "/notices", "/(tabs)/transit", "/eskara/wristband?x=1#top"])("accepts %j", (value) => {
    expect(isRootRelativePath(value)).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["relative", "notices"],
    ["protocol-relative", "//evil.com"],
    ["backslash authority", "/\\evil.com"],
    ["absolute URL", "https://x.test/a"],
    ["trailing newline", "/notices\n"],
    ["inner space", "/a b"],
  ])("refuses %s", (_label, value) => {
    expect(isRootRelativePath(value)).toBe(false);
  });
});

describe("isAbsoluteHttpsUrl", () => {
  it.each(["https://x.test", "https://x.test/a?b=1#c", "https://webview.example/eskara/shuttle"])(
    "accepts %j",
    (value) => {
      expect(isAbsoluteHttpsUrl(value)).toBe(true);
    },
  );

  it.each([
    ["not a string", 42],
    ["empty", ""],
    ["no host", "https://"],
    ["empty host", "https:///a"],
    ["plain http", "http://x.test"],
    ["another scheme", "itms-apps://apps.apple.com/app/id1"],
    ["root-relative", "/notices"],
    ["inner space", "https://x.test/a b"],
    ["trailing newline", "https://x.test/a\n"],
  ])("refuses %s", (_label, value) => {
    expect(isAbsoluteHttpsUrl(value)).toBe(false);
  });
});

describe("isRootRelativePath refuses a backslash or a control character anywhere", () => {
  it.each([
    ["NUL after the slash", "/\u0000x"],
    ["inner backslash", "/a\\b"],
    ["trailing DEL", "/a\u007f"],
    ["unit separator", "/a\u001fb"],
  ])("refuses %s", (_label, value) => {
    expect(isRootRelativePath(value)).toBe(false);
  });
});

describe("isAbsoluteHttpsUrl refuses a backslash, a control character or a URL that does not parse", () => {
  it.each([
    ["a backslash for a host", "https://\\"],
    ["a backslash before the host", "https://\\evil.com"],
    ["a backslash in the path", "https://x.test/a\\b"],
    ["BEL in the path", "https://x.test/a\u0007b"],
    ["NUL at the end", "https://x.test/\u0000"],
    ["DEL in the host", "https://x\u007f.test"],
    ["an authority that does not parse", "https://?x"],
    ["a port out of range", "https://x.test:99999/a"],
  ])("refuses %s", (_label, value) => {
    expect(isAbsoluteHttpsUrl(value)).toBe(false);
  });

  it("accepts only values that parse with a host", () => {
    const corpus = [
      "https://x.test",
      "https://x.test/a?b=1#c",
      "https://u:p@x.test/a",
      "https://%41.test/",
      "https://x.test:8443/a",
      "https://[::1]/a",
      "https://?x",
      "https://#x",
      "https://:443",
      "https://[::1/a",
      "https://x.test:99999/a",
      "https://\\",
      "https://\\evil.com",
    ];

    const accepted = corpus.filter((value) => isAbsoluteHttpsUrl(value));

    expect(accepted.length).toBeGreaterThan(0);
    for (const value of accepted) {
      expect([value, URL.canParse(value) && new URL(value).hostname !== ""]).toEqual([value, true]);
    }
  });
});

describe("isAbsoluteHttpsUrl refuses userinfo or a Unicode format character", () => {
  it.each([
    ["a user before our host", "https://skkuverse.com@evil.com/x"],
    ["a user and password", "https://u:p@x.test/a"],
    ["an empty password", "https://u:@x.test/a"],
    ["a soft hyphen in the host", "https://x­.test/"],
    ["a zero-width space in the path", "https://x.test/a​b"],
    ["a right-to-left override", "https://x.test/‮txt.exe"],
    ["a zero-width joiner", "https://x.test/a‍b"],
  ])("refuses %s", (_label, value) => {
    expect(isAbsoluteHttpsUrl(value)).toBe(false);
  });
});

describe("isRootRelativePath refuses a Unicode format character", () => {
  it.each([
    ["a soft hyphen", "/campus­"],
    ["a zero-width space", "/a​b"],
    ["a right-to-left override", "/‮abc"],
  ])("refuses %s", (_label, value) => {
    expect(isRootRelativePath(value)).toBe(false);
  });
});

describe("isNonEmptyWithoutWhitespace", () => {
  it.each(["a", "/x?y=1", "https://x.test/a", "miniapp/path"])("accepts %j", (value) => {
    expect(isNonEmptyWithoutWhitespace(value)).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["a space", " "],
    ["an inner space", "a b"],
    ["a trailing newline", "a\n"],
    ["a leading tab", "\ta"],
    ["a non-breaking space", "a\u00a0b"],
    ["an ideographic space", "a\u3000b"],
  ])("refuses %s", (_label, value) => {
    expect(isNonEmptyWithoutWhitespace(value)).toBe(false);
  });
});

describe("hasUserinfo", () => {
  it.each([
    ["a user", "https://u@x.test/"],
    ["a user and password", "https://u:p@x.test/"],
    ["an empty password", "https://u:@x.test/"],
    ["a password without a user", "https://:p@x.test/"],
  ])("finds %s", (_label, value) => {
    expect(hasUserinfo(new URL(value))).toBe(true);
  });

  it.each(["https://x.test/", "https://x.test/a@b", "https://x.test/?u=a@b"])("finds none in %s", (value) => {
    expect(hasUserinfo(new URL(value))).toBe(false);
  });
});
