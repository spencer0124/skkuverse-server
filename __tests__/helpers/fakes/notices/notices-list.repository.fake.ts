/**
 * In-memory NoticesListRepository over `docs`, with the real reads' filters, sort and limit (pinned in
 * notices-list.repository.spec.ts and, over a real mongod, notices-characterization.routes.test.ts): the
 * scope's sources, not deleted, on or after the service start date, the type and the search text (the title or the
 * text of any stored brief bullet). The scan adds the
 * cursor, sorts newest first by (date, _id) and reads `size` rows with SCAN_PROJECTION, and the read by ids serves
 * those notices in stored order, unsorted as the real read is, with LIST_PROJECTION, its `$regexFind` run over the
 * body as a JavaScript regular expression and its nested list title inclusion keeping the fields it names (the real
 * ones are pinned over a real mongod in notices-characterization.routes.test.ts). The member lookup keeps the notices at or before the lookup's cursor whose `dupOf` is one of its
 * keys, and keeps only the fields of CLUSTER_MEMBER_PROJECTION.
 */
import config from "../../../../src/infra/config";
import type { ObjectId } from "mongodb";
import type { ClusterMember, NoticeListRow, ScannedRow } from "../../../../src/notices/list/notices-list.document";
import { CLUSTER_MEMBER_PROJECTION, LIST_PROJECTION, SCAN_PROJECTION } from "../../../../src/notices/list/notices-list.query";
import type { NoticesListRepository } from "../../../../src/notices/list/notices-list.repository";
import type { ClusterLookup, NoticeListQuery, NoticeScope } from "../../../../src/notices/list/notices-list.types";
import type { NoticeDoc } from "../../../../src/notices/notices.document";
import type { PublicOf } from "../public-of";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// WHY: Mongo orders strings by code unit, not locale, and stored dates mix "YYYY-MM-DD" with "YYYY-MM-DD HH:mm".
const newestFirst = (a: NoticeDoc, b: NoticeDoc): number =>
  byCodeUnit(b.date, a.date) || byCodeUnit(b._id.toHexString(), a._id.toHexString());

type RegexFind = { $regexFind: { input: string; regex: string } };
type NestedInclusion = Readonly<Record<string, 1>>;
type FieldSpec = 1 | RegexFind | NestedInclusion;

/** What Mongo answers: null for an input that is no string, else the first match with its index and capture groups. */
const regexFind = (doc: NoticeDoc, { input, regex }: RegexFind["$regexFind"]): { match: string; idx: number; captures: string[] } | null => {
  const text = doc[input.slice(1) as keyof NoticeDoc];
  const found = typeof text === "string" ? new RegExp(regex).exec(text) : null;
  return found && { match: found[0], idx: found.index, captures: found.slice(1) };
};

const isEmbeddedDocument = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The `text` of each stored bullet, as the dotted path `brief.bullets.text` reaches them: none when the brief or its bullets are not stored as documents and an array. */
const briefBulletTexts = (doc: NoticeDoc): unknown[] => {
  const bullets = isEmbeddedDocument(doc.brief) ? doc.brief.bullets : undefined;
  return Array.isArray(bullets) ? bullets.map((bullet) => (isEmbeddedDocument(bullet) ? bullet.text : undefined)) : [];
};

/** `{ field: { a: 1, b: 1 } }` keeps the listed fields of an embedded document, and leaves out a stored value that is no document. */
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

/** An inclusion projection, plus its `$regexFind` fields and nested inclusions: only the listed fields that the document has. */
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
      .filter((doc) => !query.type || doc.summaryType === query.type)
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
