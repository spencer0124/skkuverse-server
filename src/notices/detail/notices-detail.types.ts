import type { NoticeBlocks } from "../blocks/notices-blocks.types";
import type { NoticeScheduleItemV2 } from "../notices.wire";
import type { NoticeDetailRow } from "./notices-detail.document";

export interface NoticeParts {
  doc: NoticeDetailRow;
  schedule: NoticeScheduleItemV2[] | null;
  blocks: NoticeBlocks;
}
