// What an agent reads: the verdict, each change once with how far it reaches, and the next command.
const path = require("node:path");
const { preview } = require("../compare-responses");
const { layout, readJson, writeWhole } = require("./cache");
const { groupDifferences } = require("./compare");

const SHOWN_GROUPS = 30;
const SHOWN_REASONS = 15;

function change({ kind, before, after }) {
  if (kind === "added") return `added ${preview(after)}`;
  if (kind === "removed") return `removed ${preview(before)}`;
  if (kind === "length") return `array length ${before} -> ${after}`;
  return `${preview(before)} -> ${preview(after)}`;
}

const line = (d) => `${d.moment} ${d.lang} /${d.path} ${d.at}: ${change(d)}`;
const reportFile = (digest, kind) => path.join(layout.reports, `${digest}.${kind}`);

function save(digest, differences) {
  const lines = differences.map(line);
  writeWhole(reportFile(digest, "txt"), `${lines.join("\n")}\n`);
  writeWhole(reportFile(digest, "json"), JSON.stringify(lines));
}

function formatGroup(group, index, isNew) {
  const [first, ...rest] = group.examples;
  const others = rest.length === 0 ? "" : ` (and ${rest.length} other before/after pairs)`;
  return [
    `${index + 1}. ${isNew ? "NEW " : ""}GET ${group.route}  ${group.field}`,
    `     ${change({ kind: group.kind, ...first })}${others}`,
    `     ${group.values} values in ${group.requests} requests · ${group.moments.join(" ")} · ${group.langs.join(" ")} · e.g. /${group.sample}`,
  ];
}

// The groups that hold a difference an earlier run did not print, when an accept names that run.
function newGroups(differences, accept) {
  const known = accept === undefined ? undefined : readJson(reportFile(accept.digest, "json"));
  if (known === undefined) return () => false;
  const before = new Set(known);
  const added = groupDifferences(differences.filter((d) => !before.has(line(d))));
  const keys = new Set(added.map((group) => `${group.route} ${group.field} ${group.kind}`));
  return (group) => keys.has(`${group.route} ${group.field} ${group.kind}`);
}

function formatDifferent({ verdict, differences, accept, command }) {
  save(verdict.digest, differences);
  const groups = groupDifferences(differences);
  const isNew = newGroups(differences, accept);
  const ordered = [...groups.filter(isNew), ...groups.filter((group) => !isNew(group))];
  const shown = ordered.slice(0, SHOWN_GROUPS).flatMap((group, index) => formatGroup(group, index, isNew(group)));
  const hidden = ordered.length - SHOWN_GROUPS;
  const tail = [...(hidden > 0 ? [`... and ${hidden} more changes`] : []), `Every value: ${reportFile(verdict.digest, "txt")}`];
  const head = [`DIFFERENT: ${groups.length} changes, ${differences.length} values`, ""];
  if (verdict.accepted !== undefined) {
    return [...head, ...shown, ...tail, "", `Passed as intended: ${verdict.accepted}`, "Say so in the commit message too."];
  }
  const refused = accept === undefined ? [] : [`These are not the differences --accept ${accept.digest} named, so nothing is accepted.`];
  return [
    ...head,
    ...shown,
    ...tail,
    "",
    ...refused,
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

function formatSame({ compared }) {
  return [`SAME: ${compared.responses} responses of ${compared.routes} routes answer alike at ${compared.moments} moments in ko, en and zh.`];
}

function format(result) {
  const formats = { same: formatSame, different: formatDifferent, invalid: formatInvalid };
  return `${formats[result.verdict.outcome](result).join("\n")}\n`;
}

module.exports = { format };
