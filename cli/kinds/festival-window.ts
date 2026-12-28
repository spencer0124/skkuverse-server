import { z } from "zod";
import type { ActivationDoc } from "../../src/map/map.document";
import { checkedLayerSet } from "../../src/map/layer-set/map-layer-set.schema";
import { liveActivation } from "../../src/map/map.schema";
import { toKstOffsetText } from "../../src/shared/kst-offset.util";
import type { Sheet } from "./festival-place";
import { misfits } from "./festival-places";
import { type FestivalWindow, isShowingOrUpcoming, type Stretch, stretchOf } from "./festival-window-time";
import { type Change, collectionKind, type Problem, type World } from "./kind";
import { instantText } from "./seoul-time";

const REHEARSAL_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const windowFields = z
  .strictObject({
    enabled: z.boolean().describe("true shows the festival from `from` until `until`, to every installed app: its places within about a minute, its layers and chips within about five; false hides it and keeps the times"),
    from: instantText.nullable().describe("When the map starts to show the festival, as 2027-05-20T06:00:00+09:00"),
    until: instantText.nullable().describe("When the festival leaves the map by itself; a window that is on must have one"),
  })
  .superRefine(({ enabled, from, until }, ctx) => {
    if (enabled && from === null) ctx.addIssue({ code: "custom", path: ["from"], message: "a window that is on needs its start" });
    if (enabled && until === null) ctx.addIssue({ code: "custom", path: ["until"], message: "a window that is on needs its end, so that no festival stays up by accident" });
    if (from !== null && until !== null && Date.parse(until) <= Date.parse(from)) ctx.addIssue({ code: "custom", path: ["until"], message: "is not after from" });
  });

const textOf = (at: Date | null | undefined): string | null => (at ? toKstOffsetText(at) : null);
const dateOf = (text: string | null): Date | null => (text === null ? null : new Date(text));

async function daysOf(name: string, world: World): Promise<Stretch | null> {
  const festival = checkedLayerSet.safeParse(await world.value(`festival/${name}`)).data;
  const days = (festival?.facets ?? []).flatMap(({ options }) => options.flatMap(({ window }) => (window === null ? [] : [window])));
  if (days.length === 0) return null;
  return { fromMs: Math.min(...days.map(({ from }) => from.getTime())), untilMs: Math.max(...days.map(({ until }) => until.getTime())) };
}

const doOverlap = (one: Stretch, other: Stretch): boolean => one.fromMs < other.untilMs && other.fromMs < one.untilMs;

async function overlaps(name: string, window: FestivalWindow, world: World): Promise<Problem[]> {
  const others = (await world.names("festival-window")).filter((other) => other !== name);
  const windows = await Promise.all(others.map(async (other) => ({ other, its: (await world.value(`festival-window/${other}`)) as FestivalWindow | null })));
  return windows
    .filter(({ its }) => isShowingOrUpcoming(its, world.now) && doOverlap(stretchOf(window), stretchOf(its)))
    .map(({ other, its }) => ({ path: [], message: `overlaps festival-window/${other} (${its?.from ?? "always"} to ${its?.until ?? "no end"}), and the map shows one festival at a time` }));
}

async function missing(name: string, world: World): Promise<Problem[]> {
  const needed = [
    { address: `festival/${name}`, without: "it would have no layers" },
    { address: `festival-places/${name}`, without: "it would have no places" },
  ];
  const stored = await Promise.all(needed.map(async (each) => ({ ...each, value: await world.value(each.address) })));
  return stored.filter(({ value }) => value === null).map(({ address, without }) => ({ path: [], message: `the map would open on nothing: there is no ${address}, so ${without}; add it in the same \`edit\`` }));
}

async function unfitPlaces(name: string, world: World): Promise<Problem[]> {
  const sheet = (await world.value(`festival-places/${name}`)) as Sheet | null;
  const found = sheet === null ? [] : await misfits(sheet, { name }, world);
  return found.map(({ path, message }) => ({ path: [], message: `festival-places/${name} does not fit: ${path.join(".")} ${message}` }));
}

async function openingProblems({ name, before, after }: Change<FestivalWindow>, world: World): Promise<Problem[]> {
  if (!isShowingOrUpcoming(after, world.now)) return [];
  const isTurnedOn = !isShowingOrUpcoming(before, world.now);
  return [...(await missing(name, world)), ...(await overlaps(name, after, world)), ...(isTurnedOn ? await unfitPlaces(name, world) : [])];
}

export default collectionKind<FestivalWindow, ActivationDoc>({
  kind: "festival-window",
  shows: "When a festival is on the map: from, until, and whether it is on; `remove` takes the festival down early: its places leave an open app within about a minute, its layers and chips within about five",
  fields: windowFields,
  documents: {
    database: "MONGO_EVENTMAP_DB_NAME",
    collection: "activations",
    filter: (name) => (name === undefined ? {} : { _id: name }),
    key: ["_id"],
    nameOf: ({ _id }) => _id,
    schema: liveActivation,
    toValue: ([activation]) => ({ enabled: activation?.enabled === true, from: textOf(activation?.activeFrom), until: textOf(activation?.activeUntil) }),
    toDocuments: ({ enabled, from, until }, name, now) => [{ _id: name, activeFrom: dateOf(from), activeUntil: dateOf(until), enabled, updatedAt: now }],
  },
  label: ({ enabled, from, until }) => `${enabled ? "on" : "off"}, ${from ?? "any time"} to ${until ?? "no end"}`,
  async starter(name, world) {
    const days = await daysOf(name, world);
    if (days !== null && days.untilMs > world.now.getTime()) return { enabled: true, from: toKstOffsetText(new Date(days.fromMs)), until: toKstOffsetText(new Date(days.untilMs)) };
    if (world.target === "production") return { enabled: true, from: "", until: "" };
    return { enabled: true, from: toKstOffsetText(world.now), until: toKstOffsetText(new Date(world.now.getTime() + REHEARSAL_MS)) };
  },
  toStored: ({ enabled, from, until }) => ({ enabled, from: textOf(dateOf(from)), until: textOf(dateOf(until)) }),
  problems: openingProblems,
  editProblems: ({ after }, { now }) =>
    after === null || !after.enabled || isShowingOrUpcoming(after, now) ? [] : [{ path: ["until"], message: `is already past, so nobody would see the festival; now is ${toKstOffsetText(now)}` }],
  async warnings(stored, name, world) {
    const days = await daysOf(name, world);
    if (days === null || !isShowingOrUpcoming(stored, world.now)) return [];
    const { untilMs } = stretchOf(stored);
    if (!doOverlap(stretchOf(stored), days)) return [{ path: [], message: "is on during none of the festival's days: right for a rehearsal, which on production everyone sees" }];
    if (untilMs < days.untilMs) return [{ path: ["until"], message: `the festival leaves the map before its last day ends, at ${toKstOffsetText(new Date(days.untilMs))}` }];
    const daysAfter = Math.floor((untilMs - days.untilMs) / DAY_MS);
    return daysAfter < 2 ? [] : [{ path: ["until"], message: `the festival stays on the map ${daysAfter} days after its last day` }];
  },
});
