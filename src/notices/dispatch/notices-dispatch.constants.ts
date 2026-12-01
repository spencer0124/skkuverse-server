export const PUSH_TITLE_MARK = "📢";

// CONTRACT(skkuverse-crawler): the id of the department tab in skkuverse-crawler/py/generated/server-categories.json, whose
// sources are the department boards: a push names such a board by its own name, not by the tab.
export const DEPARTMENT_CATEGORY_ID = "dept";

// WHY: owner decision of 2026-12-01 (umbrella ADR 0014, D7): a later copy of a cluster pushes only to the boards the
// cluster's earlier pushes did not reach, and the push Cloud Function leaves out the devices on the covered ones.
export const DUPLICATE_PUSH = "unreached";

// WHY: owner decision of 2026-12-01 (umbrella ADR 0014, D8): a copy claimed this many days after the cluster's latest
// push is a repost and pushes in full.
export const REPOST_PUSH_AFTER_DAYS = 7;
