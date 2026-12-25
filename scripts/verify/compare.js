const crypto = require("node:crypto");
const { buildRecord, walkValues } = require("../compare-responses");

const LANGS = ["ko", "en", "zh"];
// These differ on every request whatever the code does; a changed body already says what content-length would.
const VOLATILE_HEADERS = new Set([
  "date",
  "x-request-id",
  "x-response-time",
  "ratelimit",
  "ratelimit-policy",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
]);
const EXIT = { same: 0, different: 1, invalid: 2 };

function toRecord({ status, headers, text }) {
  const kept = Object.fromEntries([...headers].filter(([name]) => !VOLATILE_HEADERS.has(name)));
  return { ...buildRecord({ status, headers: kept, text }), headers: kept };
}

function headerDifferences(base, current, isSameBody) {
  const names = [...new Set([...Object.keys(base), ...Object.keys(current)])].sort();
  return names
    .filter((name) => base[name] !== current[name] && (name !== "etag" || isSameBody))
    .map((name) => ({ at: `header ${name}`, kind: "changed", before: base[name] ?? null, after: current[name] ?? null }));
}

function bodyDifferences(base, current) {
  if (base.bodyType === "json" && current.bodyType === "json") return walkValues(base.body, current.body);
  if (base.body === current.body) return [];
  return [{ at: "body", kind: "changed", before: base.body, after: current.body }];
}

function recordDifferences(base, current) {
  const body = bodyDifferences(base, current);
  const status = base.status === current.status ? [] : [{ at: "status", kind: "changed", before: base.status, after: current.status }];
  return [...status, ...headerDifferences(base.headers, current.headers, body.length === 0), ...body];
}

const isError = (record) => record.status < 200 || record.status >= 300;

function recordOf(side, key, label) {
  const record = side[key];
  if (record === undefined) throw new Error(`${key} has no response from ${label}`);
  return record;
}

/** One moment's requests, answered before and after. A request both sides refuse says nothing about the change. */
function compareMoment({ moment, plan, base, current }) {
  const differences = [];
  const unchecked = [];
  for (const { route, path } of plan) {
    for (const lang of LANGS) {
      const key = `${lang} ${path}`;
      if (base[key] === undefined && current[key] === undefined) continue;
      const before = recordOf(base, key, "the base");
      const after = recordOf(current, key, "the current code");
      if (isError(before) && isError(after)) {
        const statuses = before.status === after.status ? `${before.status} before and after` : `${before.status} before and ${after.status} after`;
        unchecked.push(`${key} answered ${statuses} (${moment})`);
        continue;
      }
      differences.push(...recordDifferences(before, after).map((d) => ({ route, path, lang, moment, ...d })));
    }
  }
  return { differences, unchecked };
}

const fieldOf = (at) => at.replace(/\[\d+\]/g, "[]");
const distinct = (values) => [...new Set(values)];

function groupDifferences(differences) {
  const groups = new Map();
  for (const d of differences) {
    const key = JSON.stringify([d.route, fieldOf(d.at), d.kind]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  return [...groups.values()].map((members) => ({
    route: members[0].route,
    field: fieldOf(members[0].at),
    kind: members[0].kind,
    examples: distinct(members.map(({ before, after }) => JSON.stringify({ before, after }))).map((pair) => JSON.parse(pair)),
    values: members.length,
    requests: distinct(members.map((d) => d.path)).length,
    moments: distinct(members.map((d) => d.moment)),
    langs: distinct(members.map((d) => d.lang)),
    sample: members[0].path,
  }));
}

/** Names one exact set of differences: an accept given for it does not pass a set with anything more, less or other. */
function differenceDigest(differences) {
  const lines = differences.map((d) => JSON.stringify([d.moment, d.lang, d.path, d.at, d.kind, d.before ?? null, d.after ?? null])).sort();
  return crypto.createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 10);
}

function invalidReasons({ failures, unchecked, uncompared }) {
  return [
    ...failures,
    ...unchecked,
    ...uncompared.map((route) => `nothing was compared for ${route}: no request of it was answered at any moment`),
  ];
}

function judge({ differences, ...broken }, accept) {
  const reasons = invalidReasons(broken);
  if (reasons.length > 0) return { outcome: "invalid", exitCode: EXIT.invalid, reasons };
  if (differences.length === 0) return { outcome: "same", exitCode: EXIT.same };
  const digest = differenceDigest(differences);
  if (accept?.digest === digest) return { outcome: "different", exitCode: EXIT.same, digest, accepted: accept.reason };
  return { outcome: "different", exitCode: EXIT.different, digest };
}

module.exports = { LANGS, compareMoment, differenceDigest, groupDifferences, judge, toRecord };
