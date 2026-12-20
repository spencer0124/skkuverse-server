import { FIRST_PARTY_MINIAPP_ORIGINS } from "../../infra/origins";
import { firstPartyOrigin } from "./miniapps-manifest.rules";

describe("firstPartyOrigin", () => {
  it("accepts a startUrl on a first-party mini-app origin", () => {
    expect(firstPartyOrigin("https://mukja.mini.skkuverse.com/", FIRST_PARTY_MINIAPP_ORIGINS)).toBe(
      "https://mukja.mini.skkuverse.com",
    );
    expect(firstPartyOrigin("https://booth-box.mini.skkuverse.com/some/page", FIRST_PARTY_MINIAPP_ORIGINS)).toBe(
      "https://booth-box.mini.skkuverse.com",
    );
  });

  it("rejects http (https only)", () => {
    expect(firstPartyOrigin("http://mukja.mini.skkuverse.com/", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });

  it("rejects a third-party host", () => {
    expect(firstPartyOrigin("https://student.skku.edu/student/notice2.do", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });

  it("accepts ESKARA's first-party host, whose shape differs (.miniapp., not .mini.)", () => {
    expect(firstPartyOrigin("https://eskara.miniapp.skkuverse.com/eskara", FIRST_PARTY_MINIAPP_ORIGINS)).toBe(
      "https://eskara.miniapp.skkuverse.com",
    );
  });

  it("rejects a *.mini.skkuverse.com host that is not on the list", () => {
    expect(firstPartyOrigin("https://unlisted.mini.skkuverse.com/", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });

  it("rejects the webview SPA, which is not a mini app", () => {
    expect(firstPartyOrigin("https://webview.skkuverse.com/eskara", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });

  it("rejects a host that merely ends with the right suffix", () => {
    expect(firstPartyOrigin("https://mukja.mini.skkuverse.com.evil.com/", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });

  it("rejects a malformed URL", () => {
    expect(firstPartyOrigin("not a url", FIRST_PARTY_MINIAPP_ORIGINS)).toBeNull();
  });
});
