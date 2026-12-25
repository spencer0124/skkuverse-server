import { eskaraFestival, eskaraSheet, festivalWorld, type StoredFestivals } from "../../__tests__/helpers/cli/festival-world";
import type { MapPlaceDoc } from "../../src/map/map.document";
import { Stop } from "../output/answer";
import { type Sheet, type SheetPlace, sheetFields, toPlaceDocuments } from "./festival-place";
import festivalPlaces from "./festival-places";
import { unknownKeys } from "./fields";
import type { CollectionKind, JsonObject, Problem } from "./kind";

const kind = festivalPlaces as unknown as CollectionKind<Sheet, MapPlaceDoc>;
const NAME = "eskara-2026";
const NOW = new Date("2026-09-01T00:00:00Z");
const STORED: StoredFestivals = { festivals: { [NAME]: eskaraFestival() }, sheets: { [NAME]: eskaraSheet() } };

const told = (problems: Problem[]): string[] => problems.map(({ path, message }) => `${path.join(".")}: ${message}`);

function changed(id: string, change: (place: SheetPlace) => void): Sheet {
  const sheet = JSON.parse(JSON.stringify(eskaraSheet()).replaceAll("example_club_", "club_")) as Sheet;
  change(sheet.places.find((place) => place.id === id)!);
  return sheet;
}

const applying = async (after: Sheet, stored: StoredFestivals = STORED): Promise<string[]> => {
  const [change, world] = [{ name: NAME, before: stored.sheets?.[NAME] ?? null, after }, festivalWorld(stored)];
  return told([...(await kind.problems!(change, world)), ...(await kind.editProblems!(change, world))]);
};

const refusals = (sheet: unknown): string[] => told((sheetFields.safeParse(sheet).error?.issues ?? []) as Problem[]);

describe("festival-places", () => {
  it("writes every stored place back exactly as it was, whatever order the file lists them in", () => {
    const documents = toPlaceDocuments(eskaraSheet(), NAME, NOW);

    const value = kind.documents.toValue([...documents].reverse(), NAME);

    expect(value).toEqual(eskaraSheet());
    expect(kind.documents.toDocuments(value, NAME, NOW)).toEqual(documents);
    expect(documents).toHaveLength(77);
  });

  it("stores a whole document, with null and empty lists for what the file leaves out", () => {
    const [document] = toPlaceDocuments(
      { campus: "nsc", places: [{ id: "toilet", category: "facility", title: { ko: "화장실" }, lat: 37.29, lng: 126.97, hours: [{ startAt: "2026-10-01T18:00:00+09:00", endAt: null }], order: 1, detail: { kind: "facility" } }] },
      NAME,
      NOW,
    );

    expect(document).toEqual({
      _id: "eskara-2026-toilet", layerSetId: NAME, campus: "nsc", category: "facility",
      location: { type: "Point", coordinates: [126.97, 37.29] },
      title: { ko: "화장실" }, subtitle: null, hours: [{ startAt: new Date("2026-10-01T09:00:00Z"), endAt: null, label: null }],
      fields: [], actions: [], order: 1, facets: {}, orderByOption: {},
      detail: { kind: "facility", org: null, isUnion: false, locationLabel: null, actions: [], blocks: [] },
      updatedAt: NOW,
    });
  });

  it("keeps one spelling of a file: sorted, times in Korea, nothing said twice", async () => {
    const sheet = changed("bar-72min-sogaeting", (place) => {
      place.hours[0]!.startAt = "2026-10-01T09:00:00Z";
      place.fields = [];
    });

    const stored = await kind.toStored!({ ...sheet, places: [...sheet.places].reverse() }, NAME, festivalWorld(STORED));

    expect(stored!.places.map(({ id }) => id)).toEqual(eskaraSheet().places.map(({ id }) => id));
    expect(stored!.places.find(({ id }) => id === "bar-72min-sogaeting")).toMatchObject({ hours: [{ startAt: "2026-10-01T18:00:00+09:00" }] });
    expect(stored!.places.find(({ id }) => id === "bar-72min-sogaeting")).not.toHaveProperty("fields");
  });

  it.each<[string, (document: Record<string, any>) => void, RegExp]>([
    ["a field no file has", (document) => (document.sponsor = "x"), /^sponsor would come back otherwise than stored$/],
    ["a campus of its own", (document) => (document.campus = "hssc"), /^campus would come back otherwise than stored$/],
    ["a missing field", (document) => delete document.facets, /^facets would come back otherwise than stored$/],
    ["an unknown key deep in its sheet", (document) => (document.detail.blocks[0].note = "x"), /^detail.blocks.0/],
    ["hours the server cannot read", (document) => (document.hours = "always"), /category/],
  ])("refuses to open a sheet with a place stored with %s, and names the place", async (_what, change, loss) => {
    const documents = toPlaceDocuments(eskaraSheet(), NAME, NOW);
    change(documents.find(({ _id }) => _id === "eskara-2026-bar-harry-potter")!);
    const world = festivalWorld({ ...STORED, placeDocuments: documents });

    const refused = await Promise.resolve(kind.toFile!(kind.documents.toValue(documents, NAME), NAME, world)).catch((error: Stop) => error);

    expect(refused).toBeInstanceOf(Stop);
    expect((refused as Stop).details.problems).toEqual([{ thing: "festival-places/eskara-2026", path: "places[eskara-2026-bar-harry-potter]", message: expect.stringMatching(loss) }]);
  });

  it("accepts the whole sheet of a real festival", async () => {
    const sheet = changed("toilet-bar", () => undefined);

    expect([...refusals(sheet), ...told(unknownKeys(sheetFields, sheet as never))]).toEqual([]);
    expect(await applying(sheet)).toEqual([]);
  });
});

describe("a festival-places file", () => {
  const PIN = { id: "a", category: "bar", title: { ko: "가" }, lat: 37.29, lng: 126.97, hours: [], order: 1 };
  const refusalsOf = (change: Record<string, unknown>): string[] => refusals({ campus: "nsc", places: [{ ...PIN, ...change }] });

  it.each<[string, Record<string, unknown>, string]>([
    ["swapped coordinates", { lat: 126.97, lng: 37.29 }, "places.0.lat: 126.97 is no lat in Korea, which lies between 33 and 39; lat and lng may be swapped"],
    ["a place without a position", { lat: undefined, lng: undefined }, "places.0.lat: is missing: a pin has lat and lng, an area or a line has geometry"],
    ["two positions", { geometry: { type: "LineString", coordinates: [[126.97, 37.29], [126.98, 37.29]] } }, "places.0.geometry: a place has one position: lat and lng, or geometry"],
    ["a window that ends before it starts", { hours: [{ startAt: "2026-10-01T18:00:00+09:00", endAt: "2026-10-01T00:00:00+09:00" }] }, "places.0.hours.0.endAt: is not after startAt; a night that ends after midnight ends on the next date"],
    ["a time without its offset", { hours: [{ startAt: "2026-10-01T18:00:00", endAt: null }] }, "places.0.hours.0.startAt: must be a time with its offset, as 2027-05-20T18:00:00+09:00"],
    ["a day in the id", { id: "bar-d1-02" }, "places.0.id: names a day: a place open on two days is one place with two hours"],
    ["a blank title", { title: { ko: " " } }, "places.0.title.ko: must not be blank"],
    ["a picture on another host", { detail: { kind: "pub", blocks: [{ type: "image", id: "p", url: "https://example.com/a.jpg" }] } }, "places.0.detail.blocks.0.url: must be a picture on https://media.skkuverse.com/"],
    ["an account link that is a post", { detail: { kind: "pub", actions: [{ type: "instagram", id: "i", label: { ko: "인스타" }, profileUrl: "https://www.instagram.com/p/abc" }] } }, "places.0.detail.actions.0.profileUrl: must be https://www.instagram.com/<name>/, without share tokens"],
    ["two blocks of one id", { detail: { kind: "pub", blocks: [{ type: "text", id: "t", body: { ko: "가" } }, { type: "text", id: "t", body: { ko: "나" } }] } }, 'places.0.detail.blocks.1.id: "t" is used twice'],
  ])("refuses %s", (_what, change, refusal) => {
    expect(refusalsOf(change)).toContain(refusal);
  });

  const SAID = { ko: "가" };
  const PHOTO = "https://media.skkuverse.com/a/b.jpg";
  const block = (fields: Record<string, unknown>) => ({ detail: { kind: "booth", blocks: [{ id: "b", ...fields }] } });
  const button = (...actions: Array<Record<string, unknown>>) => ({ detail: { kind: "booth", actions: actions.map((action, i) => ({ id: `a${i}`, label: SAID, ...action })) } });
  const account = (name: string) => ({ type: "instagram", profileUrl: `https://www.instagram.com/${name}` });
  const window = { startAt: "2026-10-01T18:00:00+09:00", endAt: null };

  it.each<[string, Record<string, unknown>, string]>([
    ["hours that are not a list", { hours: "always" }, "places.0.hours"],
    ["a window without a start", { hours: [{ endAt: null }] }, "places.0.hours.0.startAt"],
    ["a start that is no time", { hours: [{ ...window, startAt: "soon" }] }, "places.0.hours.0.startAt"],
    ["an end that is no time", { hours: [{ ...window, endAt: "late" }] }, "places.0.hours.0.endAt"],
    ["a blank window label", { hours: [{ ...window, label: { ko: " " } }] }, "places.0.hours.0.label.ko"],
    ["fields that are not a list", { fields: { label: SAID } }, "places.0.fields"],
    ["buttons that are not a list", { actions: { id: "x" } }, "places.0.actions"],
    ["a button of an unknown type", { actions: [{ id: "x", label: SAID, actionType: "call", actionValue: "x" }] }, "places.0.actions.0.actionType"],
    ["no order", { order: undefined }, "places.0.order"],
    ["a line of one position", { lat: undefined, lng: undefined, geometry: { type: "LineString", coordinates: [[126.97, 37.29]] } }, "places.0.geometry.coordinates"],
    ["a pasted point", { lat: undefined, lng: undefined, geometry: { type: "Point", coordinates: [126.97, 37.29] } }, "places.0.geometry.type"],
    ["a filter option that is not in a list", { facets: { org: "council" } }, "places.0.facets.org"],
    ["an empty list of filter options", { facets: { org: [] } }, "places.0.facets.org"],
    ["an order for a day that is text", { orderByOption: { day1: "2" } }, "places.0.orderByOption.day1"],
    ["a sheet of an unknown kind", { detail: { kind: "truck" } }, "places.0.detail.kind"],
    ["a union written as text", { detail: { kind: "booth", isUnion: "true" } }, "places.0.detail.isUnion"],
    ["a block of an unknown type", block({ type: "video" }), "places.0.detail.blocks.0.type"],
    ["a block without an id", block({ type: "text", body: SAID, id: undefined }), "places.0.detail.blocks.0.id"],
    ["a text without its body", block({ type: "text" }), "places.0.detail.blocks.0.body"],
    ["an empty table", block({ type: "table", rows: [] }), "places.0.detail.blocks.0.rows"],
    ["a table row without a value", block({ type: "table", rows: [{ label: SAID }] }), "places.0.detail.blocks.0.rows.0.value"],
    ["an empty list", block({ type: "list", items: [] }), "places.0.detail.blocks.0.items"],
    ["a list entry without a title", block({ type: "list", items: [{ emoji: "🎯" }] }), "places.0.detail.blocks.0.items.0.title"],
    ["a blank emoji", block({ type: "list", items: [{ emoji: " ", title: SAID }] }), "places.0.detail.blocks.0.items.0.emoji"],
    ["an empty notice", block({ type: "notice", items: [] }), "places.0.detail.blocks.0.items"],
    ["a picture over http", block({ type: "image", url: PHOTO.replace("https", "http") }), "places.0.detail.blocks.0.url"],
    ["a picture on a host that only starts like ours", block({ type: "image", url: "https://media.skkuverse.com.evil.com/a.jpg" }), "places.0.detail.blocks.0.url"],
    ["a picture behind a user name", block({ type: "image", url: "https://media.skkuverse.com@evil.com/a.jpg" }), "places.0.detail.blocks.0.url"],
    ["a picture with a line break", block({ type: "image", url: `${PHOTO}\n` }), "places.0.detail.blocks.0.url"],
    ["a picture without a path", block({ type: "image", url: "https://media.skkuverse.com/" }), "places.0.detail.blocks.0.url"],
    ["a sheet button of an unknown type", button({ type: "call" }), "places.0.detail.actions.0.type"],
    ["a sheet link without its host", button({ type: "link", url: "/eskara/entry" }), "places.0.detail.actions.0.url"],
    ["a sheet link over http", button({ type: "link", url: "http://skku.edu/" }), "places.0.detail.actions.0.url"],
    ["a post link that is an account", button({ ...account("a"), postUrl: "https://www.instagram.com/b" }), "places.0.detail.actions.0.postUrl"],
    ["two accounts", button(account("a"), account("b")), "places.0.detail.actions"],
  ])("refuses %s at its field, and nothing else", (_what, change, path) => {
    expect(refusalsOf(change).map((refusal) => refusal.split(": ")[0])).toEqual([path]);
  });

  it("refuses an end left out, which could be a forgotten one", () => {
    expect(refusalsOf({ hours: [{ startAt: "2026-10-01T18:00:00+09:00" }] })).toEqual([expect.stringMatching(/^places\.0\.hours\.0\.endAt: /)]);
  });

  it("refuses two places of one id", () => {
    expect(refusals({ campus: "nsc", places: [PIN, { ...PIN, lat: 37.3 }] })).toEqual(['places.1.id: "a" is used twice']);
  });

  const at = (...points: Array<[number, number]>) => points.map(([x, y]) => [126.97 + x / 1000, 37.29 + y / 1000]);
  const SQUARE = at([0, 0], [4, 0], [4, 4], [0, 4], [0, 0]);

  it.each<[string, number[][][], string | null]>([
    ["a square", [SQUARE], null],
    ["a square drawn the other way round", [[...SQUARE].reverse()], null],
    ["a square with a hole", [SQUARE, at([1, 1], [2, 1], [2, 2], [1, 1])], null],
    ["a ring that stays open", [SQUARE.slice(0, 4)], "is not closed: repeat the first position as the last"],
    ["a ring of three positions", [at([0, 0], [4, 0], [0, 0])], "a closed ring needs at least 4 positions"],
    ["a bow tie", [at([0, 0], [4, 4], [4, 0], [0, 4], [0, 0])], "crosses or touches itself"],
    ["a ring that touches itself", [at([0, 0], [4, 0], [2, 2], [4, 4], [0, 4], [2, 2], [0, 0])], "crosses or touches itself"],
    ["a hole outside", [SQUARE, at([6, 6], [7, 6], [7, 7], [6, 6])], "is a hole outside the outer ring"],
    ["a hole across the edge", [SQUARE, at([1, 1], [6, 1], [6, 2], [1, 1])], "crosses or touches itself"],
    ["latitude first", [SQUARE.map(([lng, lat]) => [lat!, lng!])], "is no lng in Korea"],
  ])("judges %s as the database would", (_what, coordinates, refusal) => {
    const found = refusalsOf({ lat: undefined, lng: undefined, geometry: { type: "Polygon", coordinates } });

    expect(found.join("\n")).toEqual(refusal === null ? "" : expect.stringContaining(refusal));
  });
});

describe("applying a festival-places file", () => {
  it.each<[string, string, (place: SheetPlace) => void, string]>([
    ["a category the festival does not have", "toilet-bar", (place) => (place.category = "toilets"), 'places[toilet-bar].category: festival/eskara-2026 has no category "toilets"'],
    ["hours that start on no day of the festival", "bar-harry-potter", (place) => (place.hours[0] = { startAt: "2026-10-03T18:00:00+09:00", endAt: "2026-10-03T23:00:00+09:00" }), "places[bar-harry-potter].hours.0.startAt: 2026-10-03T18:00:00+09:00 is in no day of festival/eskara-2026 (day1, day2)"],
    ["a day written as a filter option", "booth-leaflet-pass", (place) => (place.facets!.day = ["day1"]), "places[booth-leaflet-pass]: the server would leave this out: facets.day is derived from hours, not authored"],
    ["a filter option that does not exist", "booth-leaflet-pass", (place) => (place.facets!.org = ["clubs"]), 'places[booth-leaflet-pass]: the server would leave this out: facets.org has no option "clubs"'],
    ["a booth without the filter's option", "booth-leaflet-pass", (place) => delete place.facets, "places[booth-leaflet-pass].facets.org: needs exactly one of council, club"],
    ["a booth without its order on a day it is open", "booth-leaflet-pass", (place) => delete place.orderByOption, "places[booth-leaflet-pass].orderByOption.day2: is missing"],
    ["a button to a mini app nobody registered", "wristband-guest", (place) => (place.actions![0]!.actionValue = "eskara-2027/wristband"), 'places[wristband-guest].actions.0.actionValue: "eskara-2027/wristband" names no registered mini app'],
    ["a web view that leaves our web", "wristband-guest", (place) => Object.assign(place.actions![0]!, { actionType: "webview", actionValue: "https://example.com/" }), 'places[wristband-guest].actions.0.actionValue: "https://example.com/" is nothing webview can open'],
    ["a sheet on a place nobody can tap", "food-zone-pin", (place) => (place.detail = { kind: "etc" }), 'places[food-zone-pin].detail: the category "food_zone_pin" opens no sheet'],
    ["a pin on top of an open one", "toilet-bar", (place) => Object.assign(place, { lat: 37.29356082909974, lng: 126.9748190748319 }), "places[wristband-alumni].lat: stands on the point of toilet-bar while both are open"],
    ["a head whose hours no longer cover its trucks", "food-zone-pin", (place) => place.hours.pop(), "stands on the point of"],
    ["an account that is only an example", "toilet-bar", (place) => (place.subtitle = { ko: "https://www.instagram.com/example_club_01/" }), "places[toilet-bar]: names an example_club_ account"],
  ])("refuses %s", async (_what, id, change, refusal) => {
    expect((await applying(changed(id, change))).join("\n")).toContain(refusal);
  });

  const hour = (from: string, until: string) => [{ startAt: `2026-10-0${from}:00+09:00`, endAt: `2026-10-0${until}:00+09:00` }];

  it.each<[string, string, boolean]>([
    ["at the last minute of the last day", "3T05:59", true],
    ["as the last day ends", "3T06:00", false],
    ["as the first day starts", "1T06:00", true],
    ["a minute before the first day", "1T05:59", false],
  ])("judges hours that start %s", async (_what, start, isInADay) => {
    const problems = await applying(changed("toilet-bar", (place) => (place.hours = hour(start, "3T07:00"))));

    expect(problems.filter((problem) => problem.includes("in no day"))).toHaveLength(isInADay ? 0 : 1);
  });

  it.each<[string, string, number]>([
    ["as the other closes", "1T23:00", 0],
    ["a minute before the other closes", "1T22:59", 1],
  ])("judges a second pin on one point that opens %s", async (_what, opens, refusalCount) => {
    const { lat, lng } = eskaraSheet().places.find(({ id }) => id === "bar-harry-potter")!;

    const problems = await applying(changed("toilet-bar", (place) => Object.assign(place, { lat, lng, hours: hour(opens, "2T01:00") })));

    expect(eskaraSheet().places.find(({ id }) => id === "bar-harry-potter")!.hours[0]!.endAt).toBe("2026-10-01T23:00:00+09:00");
    expect(problems.filter((problem) => problem.includes("while both are open"))).toHaveLength(refusalCount);
  });

  it("refuses a stack whose head ranks no higher than the places under it", async () => {
    const festival = eskaraFestival();
    ((festival.itemDefaults as JsonObject).byCategory as Record<string, JsonObject>).food_zone_pin!.pinPriority = 20;

    const problems = await applying(changed("toilet-bar", () => undefined), { ...STORED, festivals: { [NAME]: festival } });

    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((problem) => problem.includes("while both are open"))).toBe(true);
  });

  it("takes an example sheet on development", async () => {
    expect(await applying(eskaraSheet(), { ...STORED, target: "development" })).toEqual([]);
  });

  it("refuses places of a festival that is not there", async () => {
    expect(await applying(changed("toilet-bar", () => undefined), {})).toEqual([expect.stringMatching(/^: there is no festival\/eskara-2026/)]);
  });

  it.each<[string, { enabled: boolean; from: string; until: string } | null, number]>([
    ["no window", null, 0],
    ["a window that is off", { enabled: false, from: "2026-10-01T00:00:00+09:00", until: "2026-10-03T00:00:00+09:00" }, 0],
    ["a window that is over", { enabled: true, from: "2026-08-01T00:00:00+09:00", until: "2026-08-02T00:00:00+09:00" }, 0],
    ["a window still to come", { enabled: true, from: "2026-10-01T00:00:00+09:00", until: "2026-10-03T00:00:00+09:00" }, 1],
  ])("lets all places go with %s", async (_what, window, refusalCount) => {
    const world = festivalWorld({ ...STORED, windows: window === null ? {} : { [NAME]: window } });

    const problems = await kind.problems!({ name: NAME, before: eskaraSheet(), after: null }, world);

    expect(problems).toHaveLength(refusalCount);
    if (refusalCount > 0) expect(problems[0]!.message).toContain("`remove festival-window/eskara-2026` first");
  });

  it("starts a new festival's sheet with one place in one of its categories, refused until it is filled in", async () => {
    const start = await kind.starter!("eskara-2026", festivalWorld({ festivals: STORED.festivals! }));

    expect(start).toMatchObject({ campus: "nsc", places: [{ category: "bar" }] });
    expect(refusals(start as unknown as JsonObject).length).toBeGreaterThan(4);
  });
});
