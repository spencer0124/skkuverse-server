import { z } from "zod";
import { parseConfigFile } from "./config-file";

describe("parseConfigFile", () => {
  const schema = z.strictObject({ id: z.string(), items: z.array(z.int()) });

  it("returns the parsed value", () => {
    expect(parseConfigFile("x file", schema, { id: "a", items: [1] })).toEqual({ id: "a", items: [1] });
  });

  it("throws one line naming each failed path after the label", () => {
    expect(() => parseConfigFile("x file", schema, { id: 1, items: [1, "2"], extra: true })).toThrow(
      /^x file: id: .+; items\.1: .+; root: Unrecognized key: "extra"$/,
    );
  });

  it("words each issue through the error map it is given, which sees the issue's full path", () => {
    const file = { label: "x file", error: (issue: { path?: PropertyKey[] }) => `bad at ${issue.path?.join("/")}` };

    expect(() => parseConfigFile(file, schema, { id: "a", items: [1, "2"] })).toThrow(/^x file: items\.1: bad at items\/1$/);
  });
});
