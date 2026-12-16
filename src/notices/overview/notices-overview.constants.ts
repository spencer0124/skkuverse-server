// WHY: the route is a stub for released app versions until the forced update (umbrella ADR 0012, D8), deprecated as of
// 2026-11-28 00:00 KST: an RFC 9745 date, @ and Unix seconds. No successor and no Sunset until a removal date is set.
export const OVERVIEW_ROUTE_DEPRECATION = "@1795791600";

// WHY: umbrella ADR 0012 D8: the `summary` key, always null, and the overview route stay for released app versions until the forced update; the wires publish them as deprecated.
export const LEGACY_FIELD_META = { deprecated: true, description: "Deprecated: kept for released app versions; removed at the forced update." } as const;
