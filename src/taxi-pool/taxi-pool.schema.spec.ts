import { departureSpotsDataset as seed } from "../../__tests__/helpers/taxi-pool/departure-spots-fixture";
import { escapeRegex } from "../shared/regex.util";
import { departureSpotsDataset, storedDepartureSpots } from "./taxi-pool.schema";

const listed = (): Record<string, any> => seed();

function messagesOf(raw: unknown): string[] {
  const result = departureSpotsDataset.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

const withFirstSpot = (patch: Record<string, unknown>): Record<string, any> => {
  const data = listed();
  data.departureSpots[0] = { ...data.departureSpots[0], ...patch };
  return data;
};

describe("departureSpotsDataset", () => {
  it("passes the seven seeded spots as they are, in their order", () => {
    const parsed = departureSpotsDataset.parse(listed());

    expect(JSON.stringify(parsed)).toBe(JSON.stringify(listed()));
    expect(parsed.departureSpots.map((spot) => spot.id)).toEqual([
      "hssc-hyehwa-station",
      "hssc-main-gate",
      "hssc-600th-hall",
      "nsc-skku-station",
      "nsc-back-gate",
      "nsc-side-gate",
      "nsc-main-gate",
    ]);
  });

  it("fails a copy without departureSpots", () => {
    expect(messagesOf({})).toEqual(["departureSpots: Invalid input: expected array, received undefined"]);
  });

  it("fails a key the dataset does not hold, naming it", () => {
    expect(messagesOf({ ...listed(), version: 1 })).toEqual([': Unrecognized key: "version"']);
  });

  it.each(Object.keys(seed().departureSpots[0]!))("fails a spot without %s, naming it", (field) => {
    const data = listed();
    delete data.departureSpots[0][field];

    expect(messagesOf(data)).toEqual([expect.stringMatching(new RegExp(`^departureSpots\\.0\\.${field}: `))]);
  });

  it("fails a misspelt key on a spot, naming it", () => {
    expect(messagesOf(withFirstSpot({ lable: "혜화역" }))).toEqual(['departureSpots.0: Unrecognized key: "lable"']);
  });

  it.each([
    ["an id with a capital", { id: "Hssc-main-gate" }, "departureSpots.0.id"],
    ["an id with a space", { id: "hssc main gate" }, "departureSpots.0.id"],
    ["an id with an underscore", { id: "hssc_main_gate" }, "departureSpots.0.id"],
    ["an empty id", { id: "" }, "departureSpots.0.id"],
    ["a campus the app has no such tab for", { campus: "seoul" }, "departureSpots.0.campus"],
    ["a campus in capitals", { campus: "HSSC" }, "departureSpots.0.campus"],
    ["an empty label", { label: "" }, "departureSpots.0.label"],
    ["a label of spaces", { label: "   " }, "departureSpots.0.label"],
    ["a label that is not text", { label: 1 }, "departureSpots.0.label"],
  ])("fails %s, naming its path", (_case, patch, at) => {
    expect(messagesOf(withFirstSpot(patch))).toEqual([expect.stringMatching(new RegExp(`^${escapeRegex(at)}: `))]);
  });

  it.each([
    ["an id that starts with a digit", { id: "600th-hall" }],
    ["a label with spaces inside", { label: "600주년기념관 앞" }],
    ["the other campus", { campus: "nsc" }],
  ])("passes %s", (_case, patch) => {
    expect(messagesOf(withFirstSpot(patch))).toEqual([]);
  });

  it("fails an id listed twice, at the second spot", () => {
    const data = listed();
    data.departureSpots[1].id = "hssc-hyehwa-station";

    expect(messagesOf(data)).toEqual(['departureSpots.1.id: duplicate departure spot id "hssc-hyehwa-station"']);
  });
});

describe("storedDepartureSpots", () => {
  it("passes a stored document with its revision and data", () => {
    expect(storedDepartureSpots.parse({ revision: 1, data: listed() })).toEqual({ revision: 1, data: listed() });
  });

  it.each([
    ["without a revision", { data: listed() }],
    ["with revision 0", { revision: 0, data: listed() }],
    ["without data", { revision: 1 }],
    ["with data that fails the dataset schema", { revision: 1, data: { departureSpots: [{ id: "x" }] } }],
  ])("fails a document %s", (_case, doc) => {
    expect(storedDepartureSpots.safeParse(doc).success).toBe(false);
  });
});
