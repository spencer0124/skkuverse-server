import { DATA } from "../../__tests__/helpers/cli/dataset-fixtures";
import { type AnyValue, copyOf, kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import homeSections from "./home-sections";
import type { DatasetKind } from "./kind";

const kind = homeSections as unknown as Required<DatasetKind<AnyValue>>;

async function warnings(change: (tiles: AnyValue[]) => void): Promise<string[]> {
  const value = copyOf(kind.slice.list(DATA["home-layout"]())[0]!.value) as AnyValue;
  change(value.sections[1].tiles);
  return said(await kind.warnings(value, "", kindWorld()));
}

describe("home-sections", () => {
  it("passes tiles that start with the map's shortcuts, however the rest is ordered", async () => {
    expect(await warnings((tiles) => tiles.push(tiles.splice(4, 1)[0]!))).toEqual([]);
  });

  it("warns when the first tiles are no longer the map's shortcuts in the map's order", async () => {
    expect(await warnings((tiles) => tiles.unshift(tiles.pop()!))).toEqual([expect.stringMatching(/^sections\.1\.tiles: the first tiles repeat the map's own shortcuts, building_map, building_code/)]);
  });

  it("warns when one of them has another name or opens something else than on the map", async () => {
    const told = await warnings((tiles) => {
      tiles[0]!.title.ko = "지도";
      tiles[2]!.actionValue = "https://webview.skkuverse.com/skku/found";
    });

    expect(told).toEqual([expect.stringMatching(/^sections\.1\.tiles\.0: .*"building_map"/), expect.stringMatching(/^sections\.1\.tiles\.2: .*"lost_found"/)]);
  });
});
