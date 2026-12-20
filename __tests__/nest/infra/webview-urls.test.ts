import type { Clock } from "../../../src/infra/clock";
import { fixtureMiniappsService, fixtureRegistry } from "../../helpers/miniapps/registry-fixture";
import type { UiCampusRepository } from "../../../src/ui/campus/ui-campus.repository";
import { UiCampusService } from "../../../src/ui/campus/ui-campus.service";
import fs from "fs";
import path from "path";
import { UiScrollService } from "../../../src/ui/scroll/ui-scroll.service";
import { BusConfigService } from "../../../src/bus/config/bus-config.service";
import { storedBusRegistryService } from "../../helpers/bus/bus-registry";
import { storedBusRoutePathService } from "../../helpers/bus/bus-route-path";
import { storedRouteAttributesService } from "../../helpers/bus/route-attributes";
import { storedBusStopsService } from "../../helpers/bus/bus-stops";
import { BRIDGE_ORIGINS } from "../../../src/infra/origins";
import { WEBVIEW_ORIGIN } from "../../../src/shared/webview-origin.constants";
import { asReal } from "../../helpers/fakes/public-of";
import { FakeUiCampusRepository } from "../../helpers/fakes/ui/ui-campus.repository.fake";


function webviewUrlsIn(value: unknown): string[] {
  if (typeof value === "string") {
    return value.includes("webview.") ? [value] : [];
  }
  if (Array.isArray(value)) return value.flatMap(webviewUrlsIn);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(webviewUrlsIn);
  }
  return [];
}

const registryDetails = fixtureRegistry().details;

const clock: Clock = { now: () => new Date("2026-10-13T03:00:00.000Z") };

function storedCampusBanners(): UiCampusRepository {
  const banners = JSON.parse(fs.readFileSync(path.join(__dirname, "../ui/fixtures/campus-banners.dataset.json"), "utf8")) as Record<string, unknown>;
  delete banners._about;
  const repository = new FakeUiCampusRepository();
  repository.storeCampusBanners(banners);
  return asReal<UiCampusRepository>(repository);
}

const payloads: Record<string, () => unknown> = {
  "GET /ui/home/campus": () => new UiCampusService(storedCampusBanners(), fixtureMiniappsService(), clock).getCampusSheet("ko"),
  "GET /ui/home/scroll": () => new UiScrollService().listScrollCards("ko"),
  "GET /bus/config": async () => new BusConfigService(storedBusStopsService(), storedBusRegistryService(), storedRouteAttributesService(), storedBusRoutePathService()).getBusGroups(),
  "the stored miniapps dataset's details": () => registryDetails,
};

describe("webview URLs the API hands out", () => {
  it("emits at least one, so an empty walk cannot pass by accident", async () => {
    // Act
    const all = (await Promise.all(Object.values(payloads).map((read) => read()))).flatMap(webviewUrlsIn);

    // Assert
    expect(all.length).toBeGreaterThan(0);
  });

  for (const [name, read] of Object.entries(payloads)) {
    describe(name, () => {
      let urls: string[] = [];

      beforeAll(async () => {
        urls = webviewUrlsIn(await read());
      });

      it("builds every webview URL from WEBVIEW_ORIGIN", () => {
        // Assert
        for (const url of urls) {
          expect(url.startsWith(`${WEBVIEW_ORIGIN}/`)).toBe(true);
        }
      });

      it("uses path form, never a fragment", () => {
        // Assert
        for (const url of urls) {
          expect(url).not.toContain("#");
        }
      });

      it("names a host that is granted the bridge", () => {
        // Assert
        for (const url of urls) {
          expect(BRIDGE_ORIGINS).toContain(new URL(url).origin);
        }
      });
    });
  }
});
