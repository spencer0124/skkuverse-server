/**
 * In-memory NoticesV2PlacesRepository over `docs`, with the real read's filter (pinned in
 * notices-v2-places.repository.spec.ts): every notice not soft-deleted, posted on or after the service start date, that
 * stores a place id on an item or a part, in `places` or the single `place`, with only the fields of
 * PLACED_NOTICE_PROJECTION, parsed with `placedNoticeRow`. The read returns the same array until `docs` is replaced, as the
 * cached read does within its TTL. `failWith` makes the read reject, as a database error would.
 */
import config from "../../../../src/infra/config";
import type { NoticeDoc } from "../../../../src/notices/notices.document";
import type { PlacedNoticeRow } from "../../../../src/notices/v2/places/notices-v2-places.document";
import { PLACED_NOTICE_PROJECTION } from "../../../../src/notices/v2/places/notices-v2-places.query";
import type { NoticesV2PlacesRepository } from "../../../../src/notices/v2/places/notices-v2-places.repository";
import { placedNoticeRow } from "../../../../src/notices/v2/places/notices-v2-places.schema";
import { parseEach } from "../../../../src/shared/zod-list.util";
import type { PublicOf } from "../public-of";

type Stored = Record<string, unknown>;

const project = (doc: NoticeDoc): unknown => Object.fromEntries(Object.keys(PLACED_NOTICE_PROJECTION).filter((field) => Object.hasOwn(doc, field)).map((field) => [field, doc[field as keyof NoticeDoc]]));

const isStored = (value: unknown): value is Stored => typeof value === "object" && value !== null && !Array.isArray(value);
const storedIn = (value: unknown): Stored[] => (Array.isArray(value) ? value.filter(isStored) : []);

// WHY: `$exists` on a path skips a null or malformed element, so a pinned sibling still selects the notice.
const entriesOf = (schedule: unknown): Stored[] => storedIn(isStored(schedule) ? schedule.items : undefined).flatMap((item) => [item, ...storedIn(item.parts)]);

const hasPlaceId = (entry: Stored): boolean => [...storedIn(entry.places), ...storedIn([entry.place])].some((place) => place.id !== undefined);

const isPlaced = (doc: NoticeDoc): boolean => doc.isDeleted !== true && doc.date >= config.notices.serviceStartDate && entriesOf(doc.schedule).some(hasPlaceId);

export class FakeNoticesV2PlacesRepository implements PublicOf<NoticesV2PlacesRepository> {
  docs: NoticeDoc[] = [];
  failWith: Error | null = null;
  private read: { from: NoticeDoc[]; rows: PlacedNoticeRow[] } | null = null;

  async onModuleInit(): Promise<void> {}

  async listPlacedNotices(): Promise<readonly PlacedNoticeRow[]> {
    if (this.failWith) throw this.failWith;
    if (this.read?.from !== this.docs) this.read = { from: this.docs, rows: parseEach(this.docs.filter(isPlaced).map(project), placedNoticeRow, (_doc, index) => `#${index}`).valid };
    return this.read.rows;
  }
}
