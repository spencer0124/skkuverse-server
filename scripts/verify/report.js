// What an agent reads: the verdict, each change once with how far it reaches, and the next command.
const path = require("node:path");
const { preview } = require("../compare-responses");
const { layout, readJson, writeWhole } = require("./cache");
const { groupDifferences } = require("./compare");

const SHOWN_FIELDS = 6;
const SHOWN_REASONS = 15;

function change({ kind, before, after }) {
  if (kind === "added") return `added ${preview(after)}`;
  if (kind === "removed") return `removed ${preview(before)}`;
  if (kind === "length") return `array length ${before} -> ${after}`;
  return `${preview(before)} -> ${preview(after)}`;
}

const count = (number, noun) => `${number} ${noun}${number === 1 ? "" : "s"}`;
const line = (d) => `${d.moment} ${d.lang} /${d.path} ${d.at}: ${change(d)}`;
const reportFile = (digest, kind) => path.join(layout.reports, `${digest}.${kind}`);

function save(digest, differences) {
  const lines = differences.map(line);
  writeWhole(reportFile(digest, "txt"), `${lines.join("\n")}\n`);
  writeWhole(reportFile(digest, "json"), JSON.stringify(lines));
}

const identity = (group) => `${group.route} ${group.field} ${group.kind}`;

// The groups that hold a difference an earlier run did not print, when an accept names that run.
function newGroups(differences, accept) {
  const known = accept === undefined ? undefined : readJson(reportFile(accept.digest, "json"));
  if (known === undefined) return new Set();
  const before = new Set(known);
  return new Set(groupDifferences(differences.filter((d) => !before.has(line(d)))).map(identity));
}

// Status and headers first, then the fields nearest the top of the body.
const depth = (field) => field.split(/[.[]/).length;
const byWeight = (a, b) => depth(a.field) - depth(b.field) || a.field.localeCompare(b.field);

function formatField(group, isNew) {
  const [first, ...rest] = group.examples;
  const others = rest.length === 0 ? "" : ` (+${rest.length} other pairs)`;
  const mark = isNew ? "NEW " : "";
  return `  ${mark}${group.field}: ${change({ kind: group.kind, ...first })}${others} · ${group.moments.join(" ")} · ${group.langs.join(" ")}`;
}

// New fields are never among the ones cut.
function formatRoute({ route, groups, paths }, added) {
  const isNew = (group) => added.has(identity(group));
  const ordered = [...groups].sort((a, b) => Number(isNew(b)) - Number(isNew(a)) || byWeight(a, b));
  const shown = ordered.slice(0, Math.max(SHOWN_FIELDS, ordered.filter(isNew).length));
  const hidden = ordered.length - shown.length;
  return [
    `GET ${route}  ${count(paths.length, "request")}, e.g. /${paths[0]}`,
    ...shown.map((group) => formatField(group, isNew(group))),
    ...(hidden > 0 ? [`  ... and ${count(hidden, "more field")}`] : []),
  ];
}

function byRoute(differences) {
  const groups = groupDifferences(differences);
  return [...new Set(differences.map((d) => d.route))].map((route) => ({
    route,
    groups: groups.filter((group) => group.route === route),
    paths: [...new Set(differences.filter((d) => d.route === route).map((d) => d.path))],
  }));
}

function toRanges(lines) {
  const ranges = [];
  for (const number of lines) {
    const last = ranges.at(-1);
    if (last !== undefined && number === last[1] + 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges.map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`)).join(",");
}

function formatCoverage(coverage) {
  if (coverage === undefined) return [];
  if (coverage.unknown !== undefined) return ["", `note: which changed lines ran is unknown: ${coverage.unknown}`];
  if (coverage.checked === 0) return [];
  if (coverage.notRun.length === 0) return ["", "Every function with a changed line ran. A branch in one, or the copied data, can still hide a change."];
  return [
    "",
    "These changed lines of src/ are in functions that never ran, so the answer proves nothing about them: a test must.",
    ...coverage.notRun.map(({ file, lines }) => `  ${file}:${toRanges(lines)}`),
  ];
}

function formatDifferent({ verdict, differences, accept, command, coverage }) {
  save(verdict.digest, differences);
  const added = newGroups(differences, accept);
  const routes = byRoute(differences);
  const hasNew = ({ groups }) => groups.some((group) => added.has(identity(group)));
  const ordered = [...routes.filter(hasNew), ...routes.filter((route) => !hasNew(route))];
  const fields = routes.reduce((sum, route) => sum + route.groups.length, 0);
  const body = [
    `DIFFERENT: ${count(routes.length, "route")}, ${count(fields, "field")}, ${count(differences.length, "value")}`,
    "",
    ...ordered.flatMap((route) => formatRoute(route, added)),
    "",
    `Every value: ${reportFile(verdict.digest, "txt")}`,
    ...formatCoverage(coverage),
    "",
  ];
  if (verdict.accepted !== undefined) return [...body, `Passed as intended: ${verdict.accepted}`, "Say so in the commit message too."];
  return [
    ...body,
    ...(accept === undefined ? [] : [`These are not the differences --accept ${accept.digest} named, so nothing is accepted.`]),
    "A change you did not mean is a bug: fix it and run again.",
    "If every change above is intended, this passes exactly these and no others:",
    `  ${command} --accept ${verdict.digest} --reason "<why they are intended>"`,
  ];
}

function formatInvalid({ verdict }) {
  const shown = verdict.reasons.slice(0, SHOWN_REASONS).map((reason) => `- ${reason}`);
  const hidden = verdict.reasons.length - SHOWN_REASONS;
  return [
    "INVALID: nothing is concluded, so this is not a pass.",
    ...shown,
    ...(hidden > 0 ? [`... and ${hidden} more`] : []),
    "It was run twice. If a reason names your code, fix it. A read that fails under load passes on a quieter machine.",
  ];
}

function formatSame({ compared, coverage }) {
  return [`SAME: ${compared.responses} responses of ${compared.routes} routes answer alike at ${compared.moments} moments in ko, en and zh.`, ...formatCoverage(coverage)];
}

function format(result) {
  const formats = { same: formatSame, different: formatDifferent, invalid: formatInvalid };
  return `${formats[result.verdict.outcome](result).join("\n")}\n`;
}

module.exports = { format };
