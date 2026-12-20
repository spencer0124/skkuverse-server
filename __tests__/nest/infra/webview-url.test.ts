import { WEBVIEW_ORIGIN } from "../../../src/shared/webview-origin.constants";
import { isOnWebviewOrigin, toWebviewUrl } from "../../../src/shared/webview-url.util";

const O = WEBVIEW_ORIGIN;

describe("toWebviewUrl — accepts", () => {
  const cases: [string, string][] = [
    ["a root-relative path, joined onto the origin", "/eskara/entry"],
    ["a deep path", "/a/b/c"],
    ["a query string, which addresses a real page", "/eskara/entry?day=1"],
    ["an absolute URL on our own origin", `${O}/eskara/entry`],
    // URL.origin drops the default port and lowercases the host.
    ["the default port spelled out", `${O}:443/x`],
    ["an uppercase host", "https://WEBVIEW.SKKUVERSE.COM/x"],
  ];

  for (const [name, value] of cases) {
    it(name, () => {
      // Act & Assert
      expect(toWebviewUrl(value)).not.toBeNull();
    });
  }

  it("joins the relative form and leaves the absolute form untouched", () => {
    // Act & Assert
    expect(toWebviewUrl("/eskara/entry")).toBe(`${O}/eskara/entry`);
    expect(toWebviewUrl(`${O}/eskara/entry`)).toBe(`${O}/eskara/entry`);
  });
});

describe("toWebviewUrl — rejects", () => {
  const cases: [string, string][] = [
    ["a hash route at the root", `${O}/#/eskara/entry`],
    ["a hash route after a real path", `${O}/eskara#/entry`],
    ["a hash route after a trailing slash", `${O}/eskara/#/entry`],
    ["the relative spelling of the same thing", "/eskara#/entry"],
    ["an ordinary anchor on a real page", `${O}/eskara/entry#tickets`],
    ["the bare origin", O],
    ["the origin with a trailing slash", `${O}/`],
    ["a trailing empty fragment", `${O}/#`],
    ["the root, relative", "/"],

    ["userinfo pointing elsewhere", `${O}@evil.com/x`],
    ["our host as a domain prefix", "https://webview.skkuverse.com.evil.com/x"],
    ["a non-default port, which is a different origin", `${O}:8443/x`],
    ["a trailing-dot host, which is also a different origin", "https://webview.skkuverse.com./x"],
    ["the retired legacy host", "https://webview.skkuuniverse.com/eskara/entry"],
    ["an unrelated host", "https://evil.com/x"],
    ["http rather than https", "http://webview.skkuverse.com/x"],

    ["a protocol-relative URL wearing a path's clothes", "//evil.com"],
    ["the same escape with a backslash", "/\\evil.com"],
    ["a non-URL", "javascript:alert(1)"],
    ["an empty string", ""],

    ["a trailing newline, as a spreadsheet paste produces", `${O}/x\n`],
    ["a leading space", `  ${O}/x`],
    ["an inner space", `${O}/a b`],
  ];

  for (const [name, value] of cases) {
    it(name, () => {
      // Act & Assert
      expect(toWebviewUrl(value)).toBeNull();
    });
  }
});

describe("isOnWebviewOrigin", () => {
  it("recognises our own host regardless of path, port or case", () => {
    // Act & Assert
    expect(isOnWebviewOrigin(`${O}/eskara`)).toBe(true);
    expect(isOnWebviewOrigin(`${O}/`)).toBe(true);
    expect(isOnWebviewOrigin(`${O}:443/x`)).toBe(true);
    expect(isOnWebviewOrigin("https://WEBVIEW.SKKUVERSE.COM/x")).toBe(true);
  });

  it("does not claim a third-party host", () => {
    // Act & Assert
    expect(isOnWebviewOrigin("https://www.skkuw.com/")).toBe(false);
    expect(isOnWebviewOrigin("https://student.skku.edu/student/notice2.do")).toBe(false);
    expect(isOnWebviewOrigin("https://webview.skkuuniverse.com/x")).toBe(false);
    expect(isOnWebviewOrigin(`${O}@evil.com/x`)).toBe(false);
  });

  it("is false rather than throwing for something unparseable", () => {
    // Act & Assert
    expect(isOnWebviewOrigin("not a url")).toBe(false);
    expect(isOnWebviewOrigin("/eskara/entry")).toBe(false);
  });
});
