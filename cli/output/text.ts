import type { Json, Target } from "../kinds/kind";
import type { Field } from "../kinds/fields";
import type { Answer, Difference, LoggedChange, Rules, StopDetails, ThingChange, ThingProblem } from "./answer";
import { durationText } from "./duration";
import { visible, visibleValue } from "./visible";

const INLINE_LIMIT = 100;
const LINES_IN_A_LIST = 40;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const WROTE = { nothing: "Nothing was written.", unknown: "The change may have been stored." } as const;

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const indent = (lines: string[], by = "  "): string[] => lines.map((line) => `${by}${line}`);
const json = (value: Json | undefined): string => visibleValue(JSON.stringify(value ?? null));
const inTarget = (target: Target): string => `in ${target}`;
const nextLines = (next: string[]): string[] => next.map((line) => `next  ${line}`);

const columns = (rows: string[][]): string[] => {
  const widths = (rows[0] ?? []).map((_, i) => Math.max(...rows.map((row) => row[i]?.length ?? 0)));
  return rows.map((row) => row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i] ?? 0))).join("  ").trimEnd());
};

export function kst(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() + KST_OFFSET_MS).toISOString();
  return `${shifted.slice(0, 10)} ${shifted.slice(11, 16)} KST`;
}

function differenceLines({ sign, path, before, after, place }: Difference): string[] {
  const at = `${path}${place === undefined ? "" : `  (${place})`}`;
  if (sign === "+") return [`+ ${at === "" ? "" : `${at}  `}${json(after)}`];
  if (sign === "-") return [`- ${at === "" ? "" : `${at}  `}${json(before)}`];
  const inline = `~ ${at === "" ? "" : `${at}  `}${json(before)} -> ${json(after)}`;
  return inline.length <= INLINE_LIMIT ? [inline] : [`~ ${at}`.trimEnd(), `    was ${json(before)}`, `    now ${json(after)}`];
}

function headOf({ thing, before, after, place }: ThingChange): string {
  if (before === null) return `${thing}  (new)${place === undefined ? "" : `  ${place}`}`;
  return after === null ? `${thing}  (removed)` : thing;
}

const IN_ITS_FILE = "in its file, which holds what `edit` shows";
const IN_WHAT_IS_STORED = "in what is stored, which holds what the server reads";

function changeLines(change: ThingChange): string[] {
  const { differences, summary, inFile } = change;
  const fields = differences.flatMap(differenceLines);
  if (summary === undefined && inFile === undefined) return [headOf(change), ...indent(fields)];
  const file = inFile === undefined ? [] : [IN_ITS_FILE, ...indent(inFile.length === 0 ? ["no difference"] : inFile.flatMap(differenceLines))];
  return [headOf(change), ...indent([...(summary ?? []), ...file, inFile === undefined ? "field by field" : IN_WHAT_IS_STORED, ...indent(fields)])];
}

const problemLines = (problems: ThingProblem[]): string[] =>
  problems.flatMap(({ thing, path, message, now }) => [[thing, path, message].filter(Boolean).join("  "), ...(now === undefined ? [] : [`    now ${json(now)}`])]);

function loggedLines(entry: LoggedChange, limit = Infinity): string[] {
  const undoes = [entry.undoes === undefined ? "" : `  undoes change ${entry.undoes}`, entry.undoneBy === undefined ? "" : `  undone by change ${entry.undoneBy}`].join("");
  const things = entry.things.flatMap(changeLines);
  const more = things.length > limit ? [`and ${things.length - limit} more lines: \`history ${entry.change}\` prints them all`] : [];
  return [`change ${entry.change}  ${kst(entry.at)}  ${entry.task}  ${entry.by}${undoes}`, ...indent([`"${entry.note}"`, ...things.slice(0, limit), ...more])];
}

const listedLines = (changes: LoggedChange[]): string[] => changes.flatMap((change) => loggedLines(change, changes.length === 1 ? Infinity : LINES_IN_A_LIST));

function fieldLines(fields: Field[]): string[] {
  return columns(fields.map(({ path, type, isOptional, description }) => [path === "" ? "(the whole file)" : path, isOptional ? `${type}, may be left out` : type, description]));
}

function rulesLine({ release, releasedAt }: Rules): string {
  if (release === null) return "judged by  the rules of this checkout";
  return `judged by  the rules of the live release ${release}${releasedAt === null ? "" : `, live since ${releasedAt}`}`;
}

function differenceCount(things: ThingChange[]): string {
  const stored = plural(things.reduce((sum, { differences }) => sum + differences.length, 0), "difference");
  const inFiles = things.flatMap(({ inFile }) => (inFile === undefined ? [] : [inFile.length]));
  if (inFiles.length === 0) return stored;
  return `${stored} in what is stored, ${inFiles.reduce((sum, count) => sum + count, 0)} in ${inFiles.length === 1 ? "its file" : "their files"}`;
}

function answerLines(answer: Answer): string[] {
  switch (answer.answer) {
    case "kinds":
      return columns(answer.kinds.map(({ kind, shows, things }) => [kind, things === 0 ? "none yet" : plural(things, "thing"), shows]));
    case "things":
      return columns(answer.things.map(({ thing, label }) => [thing, label]));
    case "edit":
      return [
        ...answer.things.flatMap(({ thing, file, isNew }) => [`${thing}${isNew ? "  (new: not stored yet)" : ""}`, `  ${file}`]),
        ...problemLines(answer.remarks).map((line) => `note  ${line}`),
        ...answer.kinds.flatMap(({ kind, shows, madeBy, fields }) => [
          "",
          `${kind}: ${shows}.`,
          ...(madeBy === undefined ? [] : [`A script writes this file: ${madeBy}`]),
          "Fields:",
          ...indent(fieldLines(fields)),
        ]),
        "",
        "The folder holds this edit alone; the folders beside it are other edits, which you can ignore, and delete once nobody needs them.",
        `Change ${answer.things.length === 1 ? "the file" : "the files"} above; then see what that would change:`,
      ];
    case "preview": {
      const besides = [
        ...(answer.unchanged.length === 0 ? [] : [`unchanged  ${answer.unchanged.join(", ")}`]),
        ...answer.unfilled.map(({ thing, fields }) => `not filled in yet  ${thing}  is new, and its file is still as \`edit\` wrote it${fields.length === 0 ? "" : `; to fill in: ${fields.join(", ")}`}`),
        ...answer.staying.map(({ thing, changes }) => `stays as it is  ${thing}, changed since by ${changes.map((change) => `change ${change}`).join(" and ")}`),
        ...problemLines(answer.warnings).map((line) => `warning  ${line}`),
      ];
      if (answer.confirm === null) return [`PREVIEW  ${inTarget(answer.target)}  nothing would change. Nothing was written.`, rulesLine(answer.rules), ...besides];
      return [
        `PREVIEW  ${inTarget(answer.target)}  ${plural(answer.things.length, "thing")} would change. Nothing was written.`,
        rulesLine(answer.rules),
        ...answer.things.flatMap(changeLines),
        ...besides,
        `${differenceCount(answer.things)}. Read them all before you confirm.`,
      ];
    }
    case "stored":
      return [
        `STORED  ${inTarget(answer.target)}  change ${answer.change}: ${answer.things.join(", ")}. The app shows it within about ${durationText(answer.unseenSec * 1000)}.`,
        answer.undo === null ? "to put it back  there is no command: undo would be refused, as the preview warned" : `to put it back  ${answer.undo}`,
        ...answer.proofs.map((proof) => `to prove it, once the app shows it  ${proof}`),
        ...problemLines(answer.warnings ?? []).map((line) => `warning  ${line}`),
      ];
    case "history":
      return answer.changes.length === 0 ? [`No change is recorded ${inTarget(answer.target)}.`] : listedLines(answer.changes);
    case "check":
      return [
        ...answer.checked.map((each) => `checked  ${each}`),
        ...answer.missing.map((each) => `skipped  ${each}: nothing is stored`),
        ...answer.over.map((each) => `skipped  ${each}: everything stored is over, and nobody reads it again`),
        ...problemLines(answer.warnings).map((line) => `warning  ${line}`),
        `OK  everything stored ${inTarget(answer.target)} passes the rules of this checkout${answer.target === "production" ? "; `apply` judges by those of the live release" : ", by which `apply --dev` judges too"}.`,
      ];
  }
}

const inLines = (lines: string[]): string => lines.map(visible).join("\n");

export const renderAnswer = (answer: Answer): string => inLines([...answerLines(answer), ...nextLines(answer.next)]);

export function renderStop({ answer, why, things = [], problems = [], changes = [], yours = [], wrote = "nothing", next = [] }: StopDetails): string {
  return inLines([
    `${[answer.toUpperCase(), things.join(", "), why].filter(Boolean).join("  ")}. ${WROTE[wrote]}`,
    ...indent(problemLines(problems)),
    ...indent(listedLines(changes)),
    ...(yours.length === 0 ? [] : indent(["your edit", ...indent(yours.flatMap(changeLines))])),
    ...nextLines(next),
  ]);
}
