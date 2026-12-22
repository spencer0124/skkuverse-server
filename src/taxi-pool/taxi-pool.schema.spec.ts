import { placesDataset as seed } from "../../__tests__/helpers/taxi-pool/places-fixture";
import { escapeRegex } from "../shared/regex.util";
import { placesDataset, storedPlaces } from "./taxi-pool.schema";

const listed = (): Record<string, any> => seed();

function messagesOf(raw: unknown): string[] {
  const result = placesDataset.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

const withFirstPlace = (patch: Record<string, unknown>): Record<string, any> => {
  const data = listed();
  data.places[0] = { ...data.places[0], ...patch };
  return data;
};

describe("placesDataset", () => {
  it("passes the four seeded places as they are, in their order", () => {
    const parsed = placesDataset.parse(listed());

    expect(JSON.stringify(parsed)).toBe(JSON.stringify(listed()));
    expect(parsed.places.map((place) => place.id)).toEqual(["hssc", "nsc", "hyehwa-station", "skku-station"]);
  });

  it("fails a copy without places", () => {
    expect(messagesOf({})).toEqual(["places: Invalid input: expected array, received undefined"]);
  });

  it("fails a key the dataset does not hold, naming it", () => {
    expect(messagesOf({ ...listed(), version: 1 })).toEqual([': Unrecognized key: "version"']);
  });

  it.each(Object.keys(seed().places[0]!))("fails a place without %s, naming it", (field) => {
    const data = listed();
    delete data.places[0][field];

    expect(messagesOf(data)).toEqual([expect.stringMatching(new RegExp(`^places\\.0\\.${field}: `))]);
  });

  it("fails a misspelt key on a place, naming it", () => {
    expect(messagesOf(withFirstPlace({ lable: "인사캠" }))).toEqual(['places.0: Unrecognized key: "lable"']);
  });

  it("fails a place that still carries a group, which the list no longer holds", () => {
    expect(messagesOf(withFirstPlace({ group: "hssc" }))).toEqual(['places.0: Unrecognized key: "group"']);
  });

  it.each([
    ["an id with a capital", { id: "Hssc-main-gate" }, "places.0.id"],
    ["an id with a space", { id: "hssc main gate" }, "places.0.id"],
    ["an id with an underscore", { id: "hssc_main_gate" }, "places.0.id"],
    ["an empty id", { id: "" }, "places.0.id"],
    ["an id of 41 characters", { id: "a".repeat(41) }, "places.0.id"],
    ["the id other, which the app adds itself", { id: "other" }, "places.0.id"],
    ["an empty label", { label: "" }, "places.0.label"],
    ["a label of spaces", { label: "   " }, "places.0.label"],
    ["a label with a leading space", { label: " 혜화역" }, "places.0.label"],
    ["a label with a trailing space", { label: "혜화역 " }, "places.0.label"],
    ["a label of 41 code points", { label: "역".repeat(41) }, "places.0.label"],
    ["a label of two lines", { label: "혜화\n역" }, "places.0.label"],
    ["a label with a carriage return", { label: "혜화\r역" }, "places.0.label"],
    ["a label that is not text", { label: 1 }, "places.0.label"],
  ])("fails %s, naming its path", (_case, patch, at) => {
    expect(messagesOf(withFirstPlace(patch))).toEqual([expect.stringMatching(new RegExp(`^${escapeRegex(at)}: `))]);
  });

  it.each([
    ["an id that starts with a digit", { id: "600th-hall" }],
    ["an id of 40 characters", { id: "a".repeat(40) }],
    ["an id that only contains other", { id: "other-gate" }],
    ["a label with spaces inside", { label: "600주년기념관 앞" }],
    ["a label of one code point", { label: "역" }],
    ["a label of 40 code points", { label: "역".repeat(40) }],
    ["a label of 40 code points that take two code units each", { label: "🚕".repeat(40) }],
  ])("passes %s", (_case, patch) => {
    expect(messagesOf(withFirstPlace(patch))).toEqual([]);
  });

  it("fails an id listed twice, at the second place", () => {
    const data = listed();
    data.places[1].id = "hssc";

    expect(messagesOf(data)).toEqual(['places.1.id: duplicate place id "hssc"']);
  });
});

describe("storedPlaces", () => {
  it("passes a stored document with its revision and data", () => {
    expect(storedPlaces.parse({ revision: 1, data: listed() })).toEqual({ revision: 1, data: listed() });
  });

  it.each([
    ["without a revision", { data: listed() }],
    ["with revision 0", { revision: 0, data: listed() }],
    ["without data", { revision: 1 }],
    ["with data that fails the dataset schema", { revision: 1, data: { places: [{ id: "x" }] } }],
  ])("fails a document %s", (_case, doc) => {
    expect(storedPlaces.safeParse(doc).success).toBe(false);
  });
});
