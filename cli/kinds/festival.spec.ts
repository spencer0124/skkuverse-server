import { eskaraFestival, eskaraSheet, festivalNamed, festivalWorld, type StoredFestivals } from "../../__tests__/helpers/cli/festival-world";
import { checkedLayerSet } from "../../src/map/layer-set/map-layer-set.schema";
import festival from "./festival";
import type { DatasetKind, JsonObject, Problem } from "./kind";

const kind = festival as DatasetKind as unknown as DatasetKind<JsonObject>;
const NAME = "eskara-2026";
const STORED: StoredFestivals = { festivals: { [NAME]: eskaraFestival() }, sheets: { [NAME]: eskaraSheet() } };
const WINDOW = { enabled: true, from: "2026-10-01T06:00:00+09:00", until: "2026-10-03T06:00:00+09:00" };

const told = (problems: Problem[]): string[] => problems.map(({ path, message }) => `${path.join(".")}: ${message}`);
const judged = async (after: JsonObject | null, stored: StoredFestivals, { name = NAME, verb = "apply" }: { name?: string; verb?: "apply" | "remove" | "undo" } = {}): Promise<string[]> =>
  told(await kind.problems!({ verb, name, before: stored.festivals?.[name] ?? null, after }, festivalWorld(stored)));

describe("festival", () => {
  it.each<[string, StoredFestivals, RegExp | null]>([
    ["its window is on", { ...STORED, windows: { [NAME]: WINDOW } }, /`remove festival-window\/eskara-2026` first, which is enough to take the festival down$/],
    ["its places are stored", STORED, /`remove festival-places\/eskara-2026` first$/],
    ["its window is over and its places are gone", { festivals: STORED.festivals!, windows: { [NAME]: WINDOW }, now: "2026-10-04T00:00:00Z" }, null],
  ])("judges its removal when %s, by remove and by undo", async (_what, stored, refusal) => {
    for (const verb of ["remove", "undo"] as const) {
      expect(await judged(null, stored, { verb })).toEqual(refusal === null ? [] : [expect.stringMatching(refusal)]);
    }
  });

  it("refuses the layer and chip ids of another festival", async () => {
    const problems = await judged({ ...eskaraFestival(), layerSetId: "spring-2027" }, STORED, { name: "spring-2027" });

    expect(problems).toContain('layers.0.id: "eskara26_bar" is also in festival/eskara-2026, so what a rider switched off there would be off here; start it with "spring27_"');
    expect(problems).toContainEqual(expect.stringMatching(/^chips\.0\.id: "eskara26_view_bar" is also in festival\/eskara-2026/));
    expect(await judged(festivalNamed("spring-2027", "spring27_"), STORED, { name: "spring-2027" })).toEqual([]);
  });

  it("refuses a change that no longer fits the places on the map, and only for what it breaks", async () => {
    const next = eskaraFestival();
    delete ((next.itemDefaults as JsonObject).byCategory as JsonObject).main_stage_label;

    expect(await judged(next, STORED)).toEqual([expect.stringMatching(/^: festival-places\/eskara-2026 would no longer fit: places\[main-stage-label\]\.category festival\/eskara-2026 has no category "main_stage_label"/)]);
    expect(await judged(eskaraFestival(), STORED)).toEqual([]);
  });

  it("starts from the newest festival, under ids of its own, with the name and the days to fill in", async () => {
    const start = (await kind.starter!("spring-2027", festivalWorld(STORED)))!;
    const filled = JSON.parse(JSON.stringify(start).replaceAll('"ko":""', '"ko":"봄 축제"')) as JsonObject;
    const [day1, day2] = ((filled.facets as JsonObject[])[0]!.options as JsonObject[]) as [JsonObject, JsonObject];
    Object.assign(day1, { from: "2027-05-20T06:00:00+09:00", until: "2027-05-21T06:00:00+09:00" });
    Object.assign(day2, { from: "2027-05-21T06:00:00+09:00", until: "2027-05-22T06:00:00+09:00" });

    expect(JSON.stringify(start)).not.toMatch(/eskara|2026/);
    expect(checkedLayerSet.safeParse(start).success).toBe(false);
    expect(checkedLayerSet.safeParse(filled).error).toBeUndefined();
    expect(await judged(filled, STORED, { name: "spring-2027" })).toEqual([]);
  });

  it("starts from the festival whose days are the latest, not from the first one stored", async () => {
    const older = festivalNamed("spring-2025", "spring25_");
    older.emoji = "🌸";
    const olderDays = JSON.parse(JSON.stringify(older).replaceAll("2026-10-", "2025-05-")) as JsonObject;

    const start = await kind.starter!("spring-2027", festivalWorld({ festivals: { "spring-2025": olderDays, [NAME]: eskaraFestival() } }));

    expect(start!.emoji).toBe(eskaraFestival().emoji);
  });

  it("has nothing to start from when there is no other festival", async () => {
    expect(await kind.starter!("spring-2027", festivalWorld({}))).toBeNull();
  });

  it.each<[string, Array<{ start: string; end: string }>, string[]]>([
    ["meet around the clock", [{ start: "04:00", end: "18:00" }], []],
    ["overlap", [{ start: "04:00", end: "18:30" }], ["layers: eskara26_bar and eskara26_booth are both on by default at 18:00; let one start when the other ends"]],
    ["leave a gap", [{ start: "05:00", end: "18:00" }], ["layers: none of eskara26_bar, eskara26_booth is on by default at 04:00; let their windows cover the whole day"]],
  ])("warns when layers that take turns do not %s", async (_what, windows, warnings) => {
    const set = eskaraFestival();
    (set.layers as JsonObject[])[2]!.defaultVisibleWhen = { kind: "scheduled", windows };

    expect(told(await kind.warnings!(set, NAME, festivalWorld(STORED)))).toEqual(warnings);
  });
});
