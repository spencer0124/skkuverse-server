import { toCalendarDate, toDayNumber } from "../../../shared/calendar-date.util";
import type { NoticeDoc } from "../../notices.document";
import { clusterKeyOf } from "../../notices.rules";
import { MAX_WINDOW_DAYS, MIN_SAME_EVENT_TITLE_SIMILARITY } from "./notices-v2-places.constants";
import type { PlacesBuilding, PlacesItem, PlacesWindow } from "./notices-v2-places.types";

const DAY_MINUTES = 1440;
const toMinuteOfDay = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const byText = (left: string, right: string): number => Number(left > right) - Number(left < right);

// WHY: a cluster is shown as its copy with the smallest `_id`, whichever copies the read returned, and the copies come back in posting order, which the same-event fold reads.
export function selectEarliestCopies<T extends Pick<NoticeDoc, "_id" | "dupOf">>(rows: readonly T[]): T[] {
  const earliest = new Map<string, T>();
  for (const row of rows) {
    const kept = earliest.get(clusterKeyOf(row));
    if (!kept || row._id.toHexString() < kept._id.toHexString()) earliest.set(clusterKeyOf(row), row);
  }
  return [...earliest.values()].sort((a, b) => byText(a._id.toHexString(), b._id.toHexString()));
}

export const toDefaultWindow = (today: string): PlacesWindow => ({ from: today, to: toCalendarDate(toDayNumber(today) + MAX_WINDOW_DAYS - 1) });

// WHY: an item sorts on its first occurrence's start, a day with no time at its first minute; a deadline alone on its end, a day with no time at its last.
function toStartMinute({ occurrences: [first] }: PlacesItem): number {
  const point = first?.start ?? first?.end;
  if (!point) return Number.POSITIVE_INFINITY;
  const untimedMinute = first?.start ? 0 : DAY_MINUTES - 1;
  return toDayNumber(point.date) * DAY_MINUTES + (point.time ? toMinuteOfDay(point.time) : untimedMinute);
}

export function orderItems(items: readonly PlacesItem[]): PlacesItem[] {
  return items
    .map((item) => ({ item, minute: toStartMinute(item) }))
    .sort((a, b) => a.minute - b.minute || byText(a.item.notice.sourceId, b.item.notice.sourceId) || a.item.notice.articleNo - b.item.notice.articleNo || byText(a.item.itemId, b.item.itemId))
    .map(({ item }) => item);
}

export function orderBuildings(buildings: readonly PlacesBuilding[]): PlacesBuilding[] {
  return [...buildings].sort((a, b) => b.items.length - a.items.length || byText(a.building.name, b.building.name) || a.building.skkuId - b.building.skkuId);
}

// SEE: docs/decisions/0024-places-same-event-fold.md ("D2. Two entries are one event when four things hold"): the normalization the threshold was measured with.
const BRACKETED_TEXT = /\[[^\]]*\]|【[^】]*】|<[^>]*>|「|」|『|』/g;
const DATES_AND_TIMES = [
  /\d{2,4}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{1,2}\.?/g,
  /\d{1,2}\s*[./]\s*\d{1,2}\.?/g,
  /\d{1,2}\s*월\s*\d{1,2}\s*일?/g,
  /\d{4}\s*년/g,
  /\d{1,2}\s*월/g,
  /\(\s*[월화수목금토일]\s*\)/g,
  /\d{1,2}\s*:\s*\d{2}/g,
  /\d{1,2}\s*시(\s*\d{1,2}\s*분)?/g,
];
const NOT_TITLE_CHARACTER = /[^0-9A-Za-z가-힣]/g;

function toComparableTitle(title: string): string {
  const withoutDates = DATES_AND_TIMES.reduce((text, pattern) => text.replace(pattern, " "), title.replace(BRACKETED_TEXT, " "));
  return withoutDates.replace(NOT_TITLE_CHARACTER, "").toLowerCase();
}

function toBigrams(text: string): Set<string> {
  if (text.length < 2) return new Set(text ? [text] : []);
  return new Set(Array.from({ length: text.length - 1 }, (_unused, at) => text.slice(at, at + 2)));
}

function toJaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  const sharedCount = [...left].filter((bigram) => right.has(bigram)).length;
  const unionCount = left.size + right.size - sharedCount;
  return unionCount === 0 ? 0 : sharedCount / unionCount;
}

interface EventTraits { item: PlacesItem; firstDay: string | null; firstStartTime: string | null; titleBigrams: ReadonlySet<string> }

function toEventTraits(item: PlacesItem): EventTraits {
  const [first] = item.occurrences;
  return { item, firstDay: (first?.start ?? first?.end)?.date ?? null, firstStartTime: first?.start?.time ?? null, titleBigrams: toBigrams(toComparableTitle(item.title)) };
}

function isSameEvent(lead: EventTraits, other: EventTraits): boolean {
  return (
    lead.firstDay !== null &&
    lead.firstDay === other.firstDay &&
    lead.firstStartTime === other.firstStartTime &&
    lead.item.status === other.item.status &&
    toJaccard(lead.titleBigrams, other.titleBigrams) >= MIN_SAME_EVENT_TITLE_SIMILARITY
  );
}

const toNoticeKey = ({ notice: { sourceId, articleNo } }: PlacesItem): string => `${sourceId}/${articleNo}`;

interface EventGroup { lead: EventTraits; noticeKeys: Set<string>; folded: PlacesItem[] }

// WHY: an entry is compared with the lead of a group only, so every folded entry matches its lead and two folded entries need not match each other.
export function foldSameEvents(itemsInPostingOrder: readonly PlacesItem[]): PlacesItem[] {
  const groups: EventGroup[] = [];
  for (const item of itemsInPostingOrder) {
    const traits = toEventTraits(item);
    const noticeKey = toNoticeKey(item);
    const group = groups.find(({ lead, noticeKeys }) => !noticeKeys.has(noticeKey) && isSameEvent(lead, traits));
    if (group) {
      group.noticeKeys.add(noticeKey);
      group.folded.push(item);
    } else groups.push({ lead: traits, noticeKeys: new Set([noticeKey]), folded: [] });
  }
  return groups.map(({ lead, folded }) => ({ ...lead.item, foldedNotices: folded.map(({ notice, itemId }) => ({ notice, itemId })) }));
}
