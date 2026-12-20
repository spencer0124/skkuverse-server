import { cafeteriaCampus } from "./meals.schema";

describe("cafeteriaCampus", () => {
  it.each(["hssc", "nsc"])("takes %s", (campus) => {
    const parsed = cafeteriaCampus.safeParse(campus);

    expect(parsed.data).toBe(campus);
  });

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["an empty string", ""],
    ["an unknown campus", "seoul"],
    ["a list", ["hssc"]],
  ])("rejects %s", (_case, value) => {
    const parsed = cafeteriaCampus.safeParse(value);

    expect(parsed.error?.issues[0]?.message).toBe("campus must be 'hssc' or 'nsc'");
  });
});
