import { kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import type { ScheduleStop } from "../../src/bus/stops/bus-stops.types";
import type { DatasetKind } from "./kind";
import stop from "./stop";

const kind = stop as unknown as Required<DatasetKind<ScheduleStop>>;

const ROUTES = [{ _id: "jongro07", stations: [{ topisId: "100900001", arsId: "01525", stationName: "정문" }, { topisId: "100900002", arsId: "01526", stationName: "후문" }] }];
const gate: ScheduleStop = { id: "gate", name: { ko: "정문" }, arsIds: ["01525"] };
const hall: ScheduleStop = { id: "hall", name: { ko: "회관" } };

const refusals = async (before: ScheduleStop, after: ScheduleStop, others: ScheduleStop[] = [gate]): Promise<string[]> => {
  const values = Object.fromEntries([...others, after].map((each) => [`stop/${each.id}`, each]));
  return said(await kind.editProblems({ name: after.id, before, after }, kindWorld({ values, documents: { jongro_routes: ROUTES } })));
};

describe("a stop that claims a city bus pole", () => {
  it("is refused when another stop claims the same pole by its other number", async () => {
    expect(await refusals(hall, { ...hall, topisIds: ["100900001"] })).toEqual(["topisIds.0: is the pole that stop/gate holds already, by its arsIds 01525: one pole is one stop, and the server would drop one of the two"]);
    expect(await refusals(hall, { ...hall, arsIds: ["01525"] }, [{ ...gate, arsIds: [], topisIds: ["100900001"] }])).toEqual([expect.stringContaining("arsIds.0: is the pole that stop/gate holds already, by its topisIds 100900001")]);
  });

  it("passes for another pole, for its own pole by both numbers, and when the edit leaves an old claim as it was", async () => {
    const claiming = { ...hall, topisIds: ["100900001"] };

    expect(await refusals(hall, { ...hall, topisIds: ["100900002"] })).toEqual([]);
    expect(await refusals(gate, { ...gate, topisIds: ["100900001"] }, [])).toEqual([]);
    expect(await refusals(claiming, { ...claiming, name: { ko: "새 회관" } })).toEqual([]);
  });
});
