import { DATA } from "../../__tests__/helpers/cli/dataset-fixtures";
import { type AnyValue, copyOf, kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import busLanePath from "./bus-lane-path";
import type { DatasetKind } from "./kind";

const kind = busLanePath as unknown as Required<DatasetKind<AnyValue>>;

describe("bus-lane-path", () => {
  it("asks for the script's own check when a point where the shuttle enters or leaves the lane changes, and only then", async () => {
    const stored = DATA["bus-lane-corridor"]() as AnyValue;
    const [moved, rebuilt] = [copyOf(stored), copyOf(stored)];
    moved.entryExit.southbound.entry.lat += 0.0001;
    rebuilt.corridor.centerline.pop();
    const warnings = async (after: AnyValue, before?: AnyValue) => said(await kind.warnings(after, "", kindWorld(), before));

    expect(await warnings(moved, stored)).toEqual([expect.stringContaining("--check-entry-exit")]);
    expect([await warnings(rebuilt, stored), await warnings(stored)]).toEqual([[], []]);
  });
});
