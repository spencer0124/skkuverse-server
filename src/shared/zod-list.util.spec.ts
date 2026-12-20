import { z } from "zod";
import { issuePaths, parseEach } from "./zod-list.util";

function failedAt(...paths: PropertyKey[][]): z.ZodError {
  return new z.ZodError(paths.map((path) => ({ code: "custom" as const, path, message: "bad", input: null })));
}

const item = z.object({ id: z.string(), floor: z.number() });

const idOf = (raw: unknown): string => String((raw as { id: unknown }).id);

describe("issuePaths", () => {
  it("names an issue on the value itself (root)", () => {
    const error = failedAt([]);

    expect(issuePaths(error)).toBe("(root)");
  });

  it("joins a nested path with dots", () => {
    const error = failedAt(["spaceList", 0, "spaceCd"]);

    expect(issuePaths(error)).toBe("spaceList.0.spaceCd");
  });

  it("lists each path once, in the order first seen", () => {
    const error = failedAt(["z"], ["a"], ["z"], [], ["a"], []);

    expect(issuePaths(error)).toBe("z, a, (root)");
  });
});

describe("parseEach", () => {
  it("keeps the valid items and names the invalid ones, each list in input order", () => {
    const items = [
      { id: "v1", floor: 1 },
      { id: "x1", floor: "2" },
      { id: "v2", floor: 3 },
      { id: "x2" },
      { id: "v3", floor: 5 },
    ];

    const result = parseEach(items, item, idOf);

    expect(result).toEqual({
      valid: [
        { id: "v1", floor: 1 },
        { id: "v2", floor: 3 },
        { id: "v3", floor: 5 },
      ],
      invalid: ["x1: floor", "x2: floor"],
    });
  });

  it("passes keyOf the raw item and its zero-based index", () => {
    const keyOf = jest.fn((raw: unknown, index: number) => `#${index}`);
    const bad = { id: 7 };

    const { invalid } = parseEach([{ id: "a", floor: 0 }, bad, "row"], item, keyOf);

    expect(invalid).toEqual(["#1: id, floor", "#2: (root)"]);
    expect(keyOf).toHaveBeenNthCalledWith(1, bad, 1);
  });

  it("returns the schema's output, transforms applied, not the raw item", () => {
    const labelled = item.transform(({ id, floor }) => ({ label: `${id}@${floor}F` }));

    const { valid } = parseEach([{ id: "lib", floor: 2 }], labelled, idOf);

    expect(valid).toEqual([{ label: "lib@2F" }]);
  });

  it("returns two empty lists for no items", () => {
    expect(parseEach([], item, idOf)).toEqual({ valid: [], invalid: [] });
  });
});
