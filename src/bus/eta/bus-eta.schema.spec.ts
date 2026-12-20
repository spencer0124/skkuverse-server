import { fixedEstimate } from "./bus-eta.schema";

const captured = (): Record<string, unknown> => ({
  _id: "campus-inja|regular|2026-10-13|13:30|live",
  serviceId: "campus-inja",
  routeType: "regular",
  date: "2026-10-13",
  time: "13:30",
  offsetsSec: [0, 4320],
});

describe("fixedEstimate", () => {
  it("passes a fixed live document's projection as it is", () => {
    const parsed = fixedEstimate.parse(captured());

    expect(parsed).toEqual(captured());
  });

  it.each(Object.keys(fixedEstimate.shape))("fails a document without %s at that field", (field) => {
    const doc = captured();
    delete doc[field];

    const result = fixedEstimate.safeParse(doc);

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });

  it("fails offsets that are not numbers", () => {
    const doc = { ...captured(), offsetsSec: [0, "4320"] };

    const result = fixedEstimate.safeParse(doc);

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["offsetsSec", 1]]);
  });
});
