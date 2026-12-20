import config from "../../../../src/infra/config";
import type { ObjectId } from "mongodb";
import type { ClusterMember, NoticeListRow, ScannedRow } from "../../../../src/notices/list/notices-list.document";
import { CLUSTER_MEMBER_PROJECTION, LIST_PROJECTION, SCAN_PROJECTION } from "../../../../src/notices/list/notices-list.query";
import type { NoticesListRepository } from "../../../../src/notices/list/notices-list.repository";
import type { ClusterLookup, NoticeListQuery, NoticeScope } from "../../../../src/notices/list/notices-list.types";
import type { NoticeDoc } from "../../../../src/notices/notices.document";
import type { PublicOf } from "../public-of";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// Mongo orders strings by code unit, not locale, and stored dates mix "YYYY-MM-DD" with "YYYY-MM-DD HH:mm".
const newestFirst = (a: NoticeDoc, b: NoticeDoc): number =>
  byCodeUnit(b.date, a.date) || byCodeUnit(b._id.toHexString(), a._id.toHexString());

type RegexFind = { $regexFind: { input: string; regex: string } };
type NestedInclusion = Readonly<Record<string, 1>>;
type FieldSpec = 1 | RegexFind | NestedInclusion;

const regexFind = (doc: NoticeDoc, { input, regex }: RegexFind["$regexFind"]): { match: string; idx: number; captures: string[] } | null => {
  const text = doc[input.slice(1) as keyof NoticeDoc];
  const found = typeof text === "string" ? new RegExp(regex).exec(text) : null;
  return found && { match: found[0], idx: found.index, captures: found.slice(1) };
};

const isEmbeddedDocument = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const briefBulletTexts = (doc: NoticeDoc): unknown[] => {
  const bullets = isEmbeddedDocument(doc.brief) ? doc.brief.bullets : undefined;
  return Array.isArray(bullets) ? bullets.map((bullet) => (isEmbeddedDocument(bullet) ? bullet.text : undefined)) : [];
};

const includeNested = (stored: Record<string, unknown>, fields: NestedInclusion): Record<string, unknown> =>
  Object.fromEntries(Object.keys(fields).filter((key) => Object.hasOwn(stored, key)).map((key) => [key, stored[key]]));

const isRegexFind = (spec: Exclude<FieldSpec, 1>): spec is RegexFind => "$regexFind" in spec;

const isProjected = (doc: NoticeDoc, field: string, spec: FieldSpec): boolean =>
  spec === 1 ? Object.hasOwn(doc, field) : isRegexFind(spec) || isEmbeddedDocument(doc[field as keyof NoticeDoc]);

const projectField = (doc: NoticeDoc, field: string, spec: FieldSpec): unknown => {
  const stored = doc[field as keyof NoticeDoc];
  if (spec === 1) return stored;
  return isRegexFind(spec) ? regexFind(doc, spec.$regexFind) : includeNested(stored as Record<string, unknown>, spec);
};

const project = <T>(doc: NoticeDoc, projection: Record<string, FieldSpec>): T =>
  Object.fromEntries(
    Object.entries(projection)
      .filter(([field, spec]) => isProjected(doc, field, spec))
      .map(([field, spec]) => [field, projectField(doc, field, spec)]),
  ) as unknown as T;

export class FakeNoticesListRepository implements PublicOf<NoticesListRepository> {
  docs: NoticeDoc[] = [];

  async onModuleInit(): Promise<void> {}

  async listScannedRows(scope: NoticeScope, query: NoticeListQuery, size: number): Promise<ScannedRow[]> {
    return this.inReadScope(scope, query)
      .filter((doc) => !query.cursor || this.isAfterCursor(doc, query.cursor.d, query.cursor.i))
      .sort(newestFirst)
      .slice(0, size)
      .map((doc) => project<ScannedRow>(doc, SCAN_PROJECTION));
  }

  async listNoticesByIds(ids: readonly ObjectId[]): Promise<NoticeListRow[]> {
    const wanted = new Set(ids.map((id) => id.toHexString()));
    return this.docs
      .filter((doc) => wanted.has(doc._id.toHexString()))
      .map((doc) => project<NoticeListRow>(doc, LIST_PROJECTION));
  }

  async listClusterMembers(scope: NoticeScope, query: NoticeListQuery, lookup: ClusterLookup): Promise<ClusterMember[]> {
    return this.inReadScope(scope, query)
      .filter((doc) => doc.dupOf != null && lookup.keys.includes(doc.dupOf.toHexString()) && !this.isAfterCursor(doc, lookup.cursor.d, lookup.cursor.i))
      .map((doc) => project<ClusterMember>(doc, CLUSTER_MEMBER_PROJECTION));
  }

  private inReadScope(scope: NoticeScope, query: NoticeListQuery): NoticeDoc[] {
    const sources = typeof scope === "string" ? [scope] : scope;
    return this.docs
      .filter((doc) => sources.includes(doc.sourceId) && doc.isDeleted !== true && doc.date >= config.notices.serviceStartDate)
      .filter((doc) => !query.q || this.matchesSearch(doc, query.q));
  }

  private isAfterCursor(doc: NoticeDoc, date: string, id: string): boolean {
    return doc.date < date || (doc.date === date && doc._id.toHexString() < id.toLowerCase());
  }

  private matchesSearch(doc: NoticeDoc, searchText: string): boolean {
    const needle = searchText.toLowerCase();
    return [doc.title, ...briefBulletTexts(doc)].some((text) => typeof text === "string" && text.toLowerCase().includes(needle));
  }
}
