import { subwayRegistryFixture } from "../../__tests__/helpers/subway/topology";
import { subwayRegistryFile } from "./subway.schema";

const committed = subwayRegistryFixture() as unknown as Record<string, unknown>;

type Json = Record<string, unknown>;

const copyOf = (): Json => JSON.parse(JSON.stringify(committed)) as Json;

function messagesOf(raw: unknown): string[] {
  const result = subwayRegistryFile.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

function at(raw: Json, path: readonly (string | number)[]): Json {
  return path.reduce<Json>((node, key) => (node as Record<string | number, Json>)[key] as Json, raw);
}

function without(path: readonly (string | number)[], field: string): Json {
  const raw = copyOf();
  delete at(raw, path)[field];
  return raw;
}

describe("subwayRegistryFile", () => {
  it("accepts the registry revision 1 joins into", () => {
    // Act & Assert
    expect(messagesOf(committed)).toEqual([]);
  });

  it.each([
    [[], "lines"],
    [[], "stations"],
    [[], "neighbors"],
    [["lines", 0], "code"],
    [["lines", 0], "name"],
    [["lines", 0], "marker"],
    [["lines", 0, "marker"], "text"],
    [["lines", 0, "marker"], "color"],
    [["lines", 0, "marker", "text"], "en"],
    [["lines", 0], "color"],
    [["lines", 0], "seoul"],
    [["lines", 0, "seoul"], "subwayId"],
    [["lines", 0, "seoul"], "lineName"],
    [["lines", 0, "seoul"], "trainNumbers"],
    [["stations", 0], "id"],
    [["stations", 0], "name"],
    [["stations", 0], "seoulName"],
    [["stations", 0], "campus"],
    [["stations", 0], "platforms"],
    [["stations", 0, "platforms", 0], "id"],
    [["stations", 0, "platforms", 0], "line"],
    [["stations", 0, "platforms", 0], "timetable"],
    [["stations", 0, "platforms", 0], "directions"],
    [["stations", 0, "platforms", 0, "directions"], "up"],
    [["stations", 0, "platforms", 0, "directions", "up"], "name"],
    [["stations", 0, "platforms", 0, "directions", "up"], "upstreamPlatformIds"],
    [["stations", 0, "platforms", 0, "directions", "up"], "watchedPlatformIds"],
    [["stations", 0, "platforms", 0, "directions", "up"], "nextPlatformId"],
    [["stations", 1, "platforms", 0, "timetable"], "stationCode"],
    [["neighbors", "KR-1-P152"], "line"],
    [["neighbors", "KR-1-P152"], "seoulName"],
    [["stations", 0, "name"], "zh"],
  ] as const)("rejects a registry whose %j has no %s", (path, field) => {
    // Act
    const messages = messagesOf(without(path, field));

    // Assert
    expect(messages).toContainEqual(expect.stringMatching(new RegExp(`^${[...path, field].join("\\.")}: `)));
  });

  it("accepts a station with no campus, as ADR 0022 D7 lists 사당, 금정 and 종로5가", () => {
    // Arrange
    const raw = copyOf();
    at(raw, ["stations", 0]).campus = null;

    // Act & Assert
    expect(messagesOf(raw)).toEqual([]);
  });

  it("accepts a line with no train map and a neighbor with no name or train-map name", () => {
    // Arrange
    const raw = without(["lines", 0, "seoul"], "trainMapLine");
    delete at(raw, ["neighbors", "KR-1-P152"]).name;

    // Act & Assert
    expect(messagesOf(raw)).toEqual([]);
  });

  it.each([
    ["a slug with a capital", ["stations", 0], "id", "Sungkyunkwan"],
    ["a slug ending in a hyphen", ["stations", 0], "id", "gwanggyo-"],
    ["a platform id of two parts", ["stations", 0, "platforms", 0], "id", "KR-0153"],
    ["a next platform in lower case", ["stations", 0, "platforms", 0, "directions", "up"], "nextPlatformId", "kr-1-p152"],
    ["a color of five digits", ["lines", 0], "color", "0052A"],
    ["a color with a #", ["lines", 0], "color", "#0052A4"],
    ["a marker color with a #", ["lines", 0, "marker"], "color", "#0052A4"],
    ["a marker color of three digits", ["lines", 0, "marker"], "color", "05A"],
    ["a Seoul station code of three digits", ["stations", 1, "platforms", 0, "timetable"], "stationCode", "420"],
    ["four upstream platforms", ["stations", 0, "platforms", 0, "directions", "up"], "upstreamPlatformIds", ["KR-1-P154", "KR-1-P155", "KR-1-1715", "KR-1-1716"]],
    ["a numbering no line uses", ["lines", 0, "seoul"], "trainNumbers", "trip"],
    ["a timetable source of its own", ["stations", 0, "platforms", 0, "timetable"], "source", "kric"],
    ["a campus the bus stop list does not serve", ["stations", 0], "campus", "seoul"],
  ] as const)("rejects %s with its path", (_case, path, field, value) => {
    // Arrange
    const raw = copyOf();
    at(raw, path)[field] = value;

    // Act
    const messages = messagesOf(raw);

    // Assert
    expect(messages).toContainEqual(expect.stringMatching(new RegExp(`^${[...path, field].join("\\.")}`)));
  });

  it.each(["statnId", "frCode"])("rejects a platform with no %s, which every served platform declares", (field) => {
    // Act
    const messages = messagesOf(without(["stations", 0, "platforms", 0], field));

    // Assert
    expect(messages).toEqual([`stations.0.platforms.0.${field}: Invalid input: expected string, received undefined`]);
  });

  it.each([
    ["a statnId of four digits, the line's subwayId", "statnId", "1001"],
    ["a statnId with a letter", "statnId", "100108015P"],
    ["a frCode with a lower-case letter", "frCode", "p153"],
    ["a frCode of the KRIC id", "frCode", "KR-1-P153"],
  ])("rejects %s with its path", (_case, field, value) => {
    // Arrange
    const raw = copyOf();
    at(raw, ["stations", 0, "platforms", 0])[field] = value;

    // Act
    const messages = messagesOf(raw);

    // Assert
    expect(messages).toEqual([expect.stringMatching(new RegExp(`^stations\\.0\\.platforms\\.0\\.${field}: must be`))]);
  });

  it.each(["420", "P153", "K230", "D7", "D18", "P144-1"])("accepts the station number %s", (frCode) => {
    // Arrange
    const raw = copyOf();
    at(raw, ["stations", 0, "platforms", 0]).frCode = frCode;

    // Act & Assert
    expect(messagesOf(raw)).toEqual([]);
  });

  it.each([
    ["ko", "two syllables", "신분"],
    ["en", "two letters", "SB"],
    ["zh", "two characters", "新盆"],
    ["en", "an empty text", ""],
  ] as const)("rejects a marker whose %s text is %s, with its path", (lang, _case, text) => {
    // Arrange
    const raw = copyOf();
    at(raw, ["lines", 0, "marker", "text"])[lang] = text;

    // Act
    const messages = messagesOf(raw);

    // Assert
    expect(messages).toEqual([`lines.0.marker.text.${lang}: must be exactly one character`]);
  });

  it.each([
    ["a Hangul syllable written as three jamo", "\u1109\u1175\u11AB"],
    ["a letter outside the basic plane", "\u{1D7D9}"],
  ])("accepts a marker text of one character that takes more than one code unit: %s", (_case, text) => {
    // Arrange
    const raw = copyOf();
    at(raw, ["lines", 0, "marker", "text"])["en"] = text;

    // Act & Assert
    expect(messagesOf(raw)).toEqual([]);
  });

  it("rejects a neighbor keyed by something other than a platform id", () => {
    // Arrange
    const raw = copyOf();
    at(raw, ["neighbors"])["의왕"] = { line: "1", seoulName: "의왕" };

    // Act & Assert
    expect(messagesOf(raw)).toContainEqual(expect.stringMatching(/^neighbors/));
  });

  it("accepts the 신분당 timetable source", () => {
    // Arrange
    const raw = copyOf();
    at(raw, ["stations", 0, "platforms", 0])["timetable"] = { source: "shinbundang" };

    // Act & Assert
    expect(messagesOf(raw)).toEqual([]);
  });

  it("rejects an unknown key, so a misspelled optional field is not dropped silently", () => {
    // Arrange
    const raw = copyOf();
    at(raw, ["neighbors", "KR-1-P152"])["trainmapName"] = "의왕";

    // Act & Assert
    expect(messagesOf(raw).length).toBeGreaterThan(0);
  });
});
