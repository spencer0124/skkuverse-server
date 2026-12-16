// WHY: the version tells the stored list title of this stage from one a later stage writes, which this server does not read.
export const STORED_LIST_TITLE_VERSION = "listTitle-1";

export const DEFAULT_LIST_LIMIT = 20;

export const MAX_LIST_LIMIT = 50;

export const CURSOR_MESSAGE = "cursor is malformed";

// EVIDENCE: the app's all-tabs search scope unions every followed tab: ~8 ids by default, 20 with every picker full.
// `$in` scans one index branch per id, so rerun scripts/explain-notices-search.js before raising it.
export const MAX_SOURCE_IDS = 20;

export const MAX_QUERY_CODEPOINTS = 100;
