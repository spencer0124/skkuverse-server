import { ObjectId, type Document } from "mongodb";
import { escapeRegex } from "../../shared/regex.util";
import type { ClusterMember, NoticeListRow, ScannedRow } from "./notices-list.document";
import type { CursorPayload } from "../notices.types";
import type { ClusterLookup, NoticeListQuery, NoticeScope } from "./notices-list.types";

// A hint against a missing index throws BadValue.
export const FORCE_INDEX = { sourceId: 1, date: -1, _id: -1 } as const;

export const CLUSTER_INDEX = { dupOf: 1, sourceId: 1, _id: 1 } as const;

const SEARCH_FIELDS = ["title", "brief.bullets.text"] as const;

export const LIST_SORT = { date: -1, _id: -1 } as const;

export const FIRST_IMAGE_PATTERN = String.raw`!\[(?!\{(?:[0-9]{1,2}|1[0-9]{2})x[0-9]+\}|\{w(?:[0-9]{1,2}|1[0-9]{2})\})[^\]]*\]\((https?://[^)\s]+)`;

export const LIST_PROJECTION = {
  _id: 1,
  sourceId: 1,
  articleNo: 1,
  title: 1,
  department: 1,
  date: 1,
  views: 1,
  sourceUrl: 1,
  crawledAt: 1,
  dupOf: 1,
  listTitle: { text: 1, version: 1 },
  firstImage: { $regexFind: { input: "$cleanMarkdown", regex: FIRST_IMAGE_PATTERN } },
} as const satisfies Record<keyof NoticeListRow, 1 | Document>;

export const CLUSTER_MEMBER_PROJECTION = { _id: 1, dupOf: 1 } as const satisfies Record<keyof ClusterMember, 1>;

export const SCAN_PROJECTION = { _id: 1, dupOf: 1, date: 1, crawledAt: 1 } as const satisfies Record<keyof ScannedRow, 1>;

export function toCursorFilter(cursor: CursorPayload): Document {
  const oid = new ObjectId(cursor.i);
  return {
    $or: [{ date: { $lt: cursor.d } }, { date: cursor.d, _id: { $lt: oid } }],
  };
}

export function toNoticeListFilter(scope: NoticeScope, query: NoticeListQuery, serviceStartDate: string): Document {
  const filter: Document = {
    ...(typeof scope === "string" ? { sourceId: scope } : { sourceId: { $in: scope } }),
    isDeleted: { $ne: true },
  };
  const clauses: Document[] = [{ date: { $gte: serviceStartDate } }];
  if (query.cursor) clauses.push(toCursorFilter(query.cursor));
  if (query.q) {
    const pattern = escapeRegex(query.q);
    const matches = (field: string): Document => ({ [field]: { $regex: pattern, $options: "i" } });
    clauses.push({ $or: SEARCH_FIELDS.map(matches) });
  }
  filter.$and = clauses;
  return filter;
}

function toAtOrBeforeCursorFilter(cursor: CursorPayload): Document {
  return { $or: [{ date: { $gt: cursor.d } }, { date: cursor.d, _id: { $gte: new ObjectId(cursor.i) } }] };
}

export function toClusterMemberFilter(scopeFilter: Document, lookup: ClusterLookup): Document {
  const clauses = scopeFilter.$and as Document[];
  return { ...scopeFilter, $and: [...clauses, toAtOrBeforeCursorFilter(lookup.cursor)], dupOf: { $in: lookup.keys.map((key) => new ObjectId(key)) } };
}
