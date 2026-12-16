import type { NoticeDoc } from "./notices.document";
import type { CategoryConfig, CategoryPicker, ExcludeReasonMap, SourceConfig } from "./notices.types";

/** SEE: docs/decisions/0005-notice-dispatch-content-group.md — the copies of one article share the crawler's `dupOf`. */
export function clusterKeyOf(notice: Pick<NoticeDoc, "_id" | "dupOf">): string {
  return (notice.dupOf ?? notice._id).toHexString();
}

function fixedProblems(sourceId: string, sourceIds: ReadonlySet<string>): string[] {
  return sourceIds.has(sourceId) ? [] : [`sourceId "${sourceId}" not found in sources.json`];
}

function pickerProblems(cat: CategoryPicker, sourceIds: ReadonlySet<string>): string[] {
  const listed = new Set(cat.sourceIds);
  const defaults = cat.defaultIds ?? [];
  return [
    ...cat.sourceIds.filter((id) => !sourceIds.has(id)).map((id) => `sourceId "${id}" in sourceIds not found in sources.json`),
    ...defaults.filter((id) => !listed.has(id)).map((id) => `defaultIds "${id}" is not in sourceIds`),
    ...Object.entries(cat.campusDefaultIds ?? {}).flatMap(([campus, campusIds]) => [
      ...campusIds.filter((id) => !listed.has(id)).map((id) => `campusDefaultIds.${campus} "${id}" is not in sourceIds`),
      ...(new Set([...defaults, ...campusIds]).size > cat.maxSelection
        ? [`seed for campus "${campus}" has ${new Set([...defaults, ...campusIds]).size} ids > maxSelection ${cat.maxSelection}`]
        : []),
    ]),
  ];
}

export function categoryReferenceProblems(categories: readonly CategoryConfig[], sourceIds: ReadonlySet<string>): string[] {
  return categories.flatMap((cat, index) => {
    const problems = cat.tabMode === "fixed" ? fixedProblems(cat.sourceId, sourceIds) : pickerProblems(cat, sourceIds);
    return problems.map((problem) => `categories[${index}] (${cat.id}): ${problem}`);
  });
}

// WHY: both files come from one crawler codegen run, so a reason with no copy means a partial copy step.
export function excludeReasonProblems(sources: readonly SourceConfig[], reasons: ExcludeReasonMap): string[] {
  return sources
    .filter((s) => s.excludeReason !== null && !(s.excludeReason in reasons))
    .map((s) => `sources.json: "${s.id}" has excludeReason "${s.excludeReason}" with no entry in exclude-reasons.json`);
}
