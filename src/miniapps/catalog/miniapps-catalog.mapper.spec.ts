import { DEFAULT_SHELL } from "@skkuverse/miniapp/protocol";
import type { MiniAppDetailRaw } from "../miniapps.schema";
import { parseManifest, toDetailResponse } from "./miniapps-catalog.mapper";

describe("parseManifest", () => {
  it("fills every field from DEFAULT_SHELL when there is nothing to read", () => {
    expect(parseManifest(null)).toEqual({ shell: DEFAULT_SHELL });
    expect(parseManifest(undefined)).toEqual({ shell: DEFAULT_SHELL });
    expect(parseManifest("not an object")).toEqual({ shell: DEFAULT_SHELL });
    expect(parseManifest({})).toEqual({ shell: DEFAULT_SHELL });
  });

  it("keeps valid fields and drops invalid ones, upper-casing a valid hex background", () => {
    expect(
      parseManifest({
        shell: { bar: "top", header: "sideways", statusBar: "light", background: "#0a0b0c", x: 1 },
      }),
    ).toEqual({ shell: { ...DEFAULT_SHELL, bar: "top", statusBar: "light", background: "#0A0B0C" } });
  });
});

describe("toDetailResponse", () => {
  const detail: MiniAppDetailRaw = {
    version: 1,
    id: "a",
    startUrl: "https://a.test/",
    verified: true,
    relatedLinks: [],
  };

  it("serves the registry detail with the complete default shell when neither the registry nor a manifest sets one", () => {
    expect(toDetailResponse(detail, {})).toEqual({ ...detail, shell: DEFAULT_SHELL });
  });

  it("puts the manifest's fields over the registry's, upper-casing the registry's background", () => {
    const response = toDetailResponse({ ...detail, shell: { bar: "top", background: "#0a0b0c" } }, { bar: "none" });

    expect(response.shell).toEqual({ ...DEFAULT_SHELL, bar: "none", background: "#0A0B0C" });
  });

  it("serves the registry's fields over the default when the manifest sets nothing", () => {
    const response = toDetailResponse({ ...detail, shell: { bar: "top" } }, {});

    expect(response.shell).toEqual({ ...DEFAULT_SHELL, bar: "top" });
  });

  it("keeps the registry detail's key order, with shell last when the registry sets none", () => {
    expect(Object.keys(toDetailResponse(detail, {}))).toEqual(["version", "id", "startUrl", "verified", "relatedLinks", "shell"]);
  });

  it("leaves the sender's status, scopes and signing keys out of the detail it serves", () => {
    const sender: MiniAppDetailRaw = { ...detail, sender: { status: "active", scopes: ["push.send"], signingKeys: [{ keyId: "0123456789abcdef", publicKey: "k".repeat(43) }] } };

    expect(toDetailResponse(sender, {})).toEqual({ ...detail, shell: DEFAULT_SHELL });
  });
});
