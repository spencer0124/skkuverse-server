import { z } from "zod";
import { listFields, startOf, unknownKeys } from "./fields";
import { collectionKind, type Json } from "./kind";
import { KINDS } from "./index";

const banner = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("image"), url: z.string().describe("The picture") }),
  z.strictObject({ type: z.literal("text"), text: z.object({ ko: z.string(), en: z.string().optional() }).transform(({ ko }) => ko) }),
]);

const file = z.looseObject({
  id: z.string(),
  label: z.string().nullable().describe("Its title"),
  places: z.record(z.string(), z.strictObject({ lat: z.number() })).optional(),
  banners: z.array(banner),
  path: z.array(z.tuple([z.number(), z.number()])).optional(),
});

describe("unknownKeys", () => {
  const paths = (value: Json): string[] => unknownKeys(file, value).map(({ path }) => path.join("."));

  it("finds a key no field has, in a loose object, a list, a record and behind a transform", () => {
    const value = { id: "x", lable: "typo", label: null, places: { gate: { lat: 1, lgn: 2 } }, banners: [{ type: "text", text: { ko: "가", eng: "a" } }] };

    expect(paths(value)).toEqual(["lable", "places.gate.lgn", "banners.0.text.eng"]);
  });

  it("compares with the shape the value says it is, not with the one that knows its misspelled key least", () => {
    expect(unknownKeys(file, { id: "x", label: null, banners: [{ type: "image", url: "u", text: {} }] })).toEqual([
      { path: ["banners", 0, "text"], message: '"text" is not a field here; the fields are type, url' },
    ]);
  });

  it("finds a name that a record of fixed names does not have, and says which it has", () => {
    const byPlatform = z.partialRecord(z.enum(["ios", "android"]), z.strictObject({ floor: z.string() }));

    expect(unknownKeys(byPlatform, { ios: { floor: "1" }, androd: {} })).toEqual([{ path: ["androd"], message: '"androd" is not a field here; the fields are ios, android' }]);
  });

  it("finds a name that every object has by birth, which the database driver reads back as something else", () => {
    const value = JSON.parse('{ "id": "x", "label": null, "places": { "constructor": { "lat": 1 }, "__proto__": { "lat": 1 }, "gate": { "lat": 1 } }, "banners": [] }') as Json;

    expect(unknownKeys(file, value).map(({ path, message }) => [path.at(-1), message])).toEqual([
      ["constructor", '"constructor" cannot be a name: the server would not read it back as it is stored'],
      ["__proto__", '"__proto__" cannot be a name: the server would not read it back as it is stored'],
    ]);
  });

  it("passes the names a record may have, and a value of a wrong type, which the schema itself refuses", () => {
    expect(paths({ id: 1, label: null, places: { anything: { lat: 1 } }, banners: [], path: [[1, 2]] })).toEqual([]);
  });
});

describe("listFields", () => {
  it("lists every field once with its type, whether it may be left out, and what it means", () => {
    expect(listFields(file)).toEqual([
      { path: "id", type: "text", isOptional: false, description: "" },
      { path: "label", type: "text or null", isOptional: false, description: "Its title" },
      { path: "places.<name>.lat", type: "number", isOptional: false, description: "" },
      { path: "banners[].type", type: '"image" or "text"', isOptional: false, description: "" },
      { path: "banners[].url", type: "text", isOptional: false, description: "The picture" },
      { path: "banners[].text.ko", type: "text", isOptional: false, description: "" },
      { path: "banners[].text.en", type: "text", isOptional: true, description: "" },
      { path: "path", type: "list of [number, number]", isOptional: true, description: "" },
    ]);
  });
});

describe("startOf", () => {
  const kindNamed = (name: string) => KINDS.find(({ kind }) => kind === name)!;

  it("gives a new thing its required fields, empty, and its own name", () => {
    expect(startOf(kindNamed("taxi-place"), "library")).toEqual({ id: "library", label: "" });
    expect(startOf(kindNamed("stop"), "main-gate")).toEqual({ id: "main-gate", name: { ko: "" } });
    expect(startOf(kindNamed("mini-app"), "quiz")).toMatchObject({ entry: { id: "quiz", name: "" }, detail: { id: "quiz", relatedLinks: [] } });
    expect(startOf(kindNamed("rest-day"), "12-31")).toBe("");
  });

  it("gives null where a field may be null, and the first choice where there are several", () => {
    const kind = collectionKind({ kind: "x", shows: "x", fields: file, documents: undefined as never });

    expect(startOf(kind, "x")).toEqual({ id: "", label: null, banners: [] });
  });
});
