import { type AnyValue, kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import type { DatasetKind } from "./kind";
import jongroRoute from "./jongro-route";
import stop from "./stop";

const station = (topisId: string, arsId: string) => ({ topisId, arsId, stationName: "역", sequence: 1 });
const world = kindWorld({ documents: { jongro_routes: [{ _id: "jongro07", stations: [station("100900221", "01618")] }, { _id: "jongro08", stations: [station("100900222", "01620")] }] } });
const warnings = async (kind: unknown, value: AnyValue, name: string): Promise<string[]> => said(await (kind as Required<DatasetKind<AnyValue>>).warnings(value, name, world));

describe("unservedIds", () => {
  it("warns about an alias of a stop that no stored city bus route has", async () => {
    const aliased = { id: "hssc-bus-lot", arsIds: ["01618", "01999"], topisIds: ["100900222", "100900999"] };

    expect(await warnings(stop, aliased, "hssc-bus-lot")).toEqual([expect.stringMatching(/^arsIds\.1: no city bus route we show stops at 01999 now/), expect.stringMatching(/^topisIds\.1: .*100900999/)]);
    expect(await warnings(stop, { id: "jeongja-exit3" }, "jeongja-exit3")).toEqual([]);
  });

  it("warns about subway badges at a stop the route itself does not have", async () => {
    const badges = { transferLinesByArsId: { "01618": [], "01620": [] } };

    expect(await warnings(jongroRoute, badges, "jongro07")).toEqual([expect.stringMatching(/^transferLinesByArsId\.01620: jongro07 does not stop at 01620 now/)]);
  });
});
