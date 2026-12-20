import { cafeteriaListQuery } from "./meals-catalog.schema";

describe("cafeteriaListQuery", () => {
  it.each(["hssc", "nsc"])("takes campus %s", (campus) => {
    const parsed = cafeteriaListQuery.safeParse({ campus });

    expect(parsed.data).toEqual({ campus });
  });

  it.each<[string, Record<string, unknown>]>([
    ["no campus", {}],
    ["an empty campus", { campus: "" }],
    ["an unknown campus", { campus: "seoul" }],
    ["a repeated campus", { campus: ["hssc", "nsc"] }],
  ])("rejects %s", (_case, query) => {
    const parsed = cafeteriaListQuery.safeParse(query);

    expect(parsed.error?.issues[0]?.message).toBe("campus must be 'hssc' or 'nsc'");
  });
});
