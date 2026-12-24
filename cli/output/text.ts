import type { Json, Target } from "../kinds/kind";
import type { Field } from "../kinds/fields";
import { durationText } from "../kinds/freshness";
import type { Answer, Difference, LoggedChange, Rules, StopDetails, ThingChange, ThingProblem } from "./answer";

const INLINE_LIMIT = 100;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const WROTE = { nothing: "Nothing was written.", unknown: "The write may have been stored.", some: "Part of it was stored." } as const;

const STATE = {
  stored: "",
  partly: "  STOPPED ON THE WAY: only part of it was stored",
  unfinished: "  STOPPED ON THE WAY, or still running: nothing of it was stored",
  refused: "  refused: another change came first, so it was never stored",
} as const;

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
const indent = (lines: string[], by = "  "): string[] => lines.map((line) => `${by}${line}`);
const json = (value: Json | undefined): string => JSON.stringify(value ?? null);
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

function differenceLines({ sign, path, before, after }: Difference): string[] {
  const at = path === "" ? "" : `${path}  `;
  if (sign === "+") return [`+ ${at}${json(after)}`];
  if (sign === "-") return [`- ${at}${json(before)}`];
  const inline = `~ ${at}${json(before)} -> ${json(after)}`;
  return inline.length <= INLINE_LIMIT ? [inline] : [`~ ${path}`.trimEnd(), `    was ${json(before)}`, `    now ${json(after)}`];
}

function changeLines({ thing, before, after, differences, summary }: ThingChange): string[] {
  const kind = before === null ? "  (new)" : after === null ? "  (removed)" : "";
  return [`${thing}${kind}`, ...indent(summary ?? differences.flatMap(differenceLines))];
}

const problemLines = (problems: ThingProblem[]): string[] =>
  problems.flatMap(({ thing, path, message, now }) => [[thing, path, message].filter(Boolean).join("  "), ...(now === undefined ? [] : [`    now ${json(now)}`])]);

function loggedLines(entry: LoggedChange): string[] {
  const undoes = [entry.undoes === undefined ? "" : `  undoes change ${entry.undoes}`, entry.undoneBy === undefined ? "" : `  undone by change ${entry.undoneBy}`].join("");
  const things = entry.things.flatMap((thing) => {
    const [head = "", ...rest] = changeLines(thing);
    return [entry.state === "partly" ? `${head}  ${thing.isStored ? "stored" : "NOT stored"}` : head, ...rest];
  });
  return [`change ${entry.change}  ${kst(entry.at)}  ${entry.task}  ${entry.by}${undoes}${STATE[entry.state]}`, ...indent([`"${entry.note}"`, ...things])];
}

function fieldLines(fields: Field[]): string[] {
  return columns(fields.map(({ path, type, isOptional, description }) => [path === "" ? "(the whole file)" : path, isOptional ? `${type}, may be left out` : type, description]));
}

function rulesLine({ release, releasedAt }: Rules): string {
  if (release === null) return "judged by  the rules of this checkout";
  return `judged by  the rules of the live release ${release}${releasedAt === null ? "" : `, live since ${releasedAt}`}`;
}

const differenceCount = (things: ThingChange[]): number => things.reduce((sum, { differences }) => sum + differences.length, 0);

function answerLines(answer: Answer): string[] {
  switch (answer.answer) {
    case "kinds":
      return columns(answer.kinds.map(({ kind, shows, things }) => [kind, things === 0 ? "none yet" : plural(things, "thing"), shows]));
    case "things":
      return columns(answer.things.map(({ thing, label }) => [thing, label]));
    case "edit":
      return [
        ...answer.things.map(({ thing, file, isNew }) => `${thing}${isNew ? "  (new: not stored yet)" : ""}\n  ${file}`),
        ...problemLines(answer.remarks).map((line) => `note  ${line}`),
        ...answer.kinds.flatMap(({ kind, shows, madeBy, fields }) => [
          "",
          `${kind}: ${shows}.`,
          ...(madeBy === undefined ? [] : [`A script writes this file: ${madeBy}`]),
          "Fields:",
          ...indent(fieldLines(fields)),
        ]),
        "",
        `Change ${answer.things.length === 1 ? "the file" : "the files"} above; then see what that would change:`,
      ];
    case "preview": {
      const unchanged = answer.unchanged.length === 0 ? [] : [`unchanged  ${answer.unchanged.join(", ")}`];
      const warnings = indent(problemLines(answer.warnings)).map((line) => `warning${line}`);
      if (answer.confirm === null) return [`PREVIEW  ${inTarget(answer.target)}  nothing would change. Nothing was written.`, rulesLine(answer.rules), ...unchanged, ...warnings];
      return [
        `PREVIEW  ${inTarget(answer.target)}  ${plural(answer.things.length, "thing")} would change. Nothing was written.`,
        rulesLine(answer.rules),
        ...answer.things.flatMap(changeLines),
        ...unchanged,
        ...warnings,
        `${plural(differenceCount(answer.things), "difference")}. Read them all before you confirm.`,
      ];
    }
    case "stored":
      return [
        `STORED  ${inTarget(answer.target)}  change ${answer.change}: ${answer.things.join(", ")}. The app shows it within about ${durationText(answer.unseenSec * 1000)}.`,
        `to put it back  ${answer.undo}`,
        ...answer.proofs.map((proof) => `to prove it, once the app shows it  ${proof}`),
      ];
    case "history":
      return answer.changes.length === 0 ? [`No change is recorded ${inTarget(answer.target)}.`] : answer.changes.flatMap(loggedLines);
    case "check":
      return [
        ...answer.checked.map((each) => `checked  ${each}`),
        ...answer.missing.map((each) => `skipped  ${each}: nothing is stored`),
        ...answer.over.map((each) => `skipped  ${each}: everything stored is over, and nobody reads it again`),
        ...problemLines(answer.warnings).map((line) => `warning  ${line}`),
        `OK  everything stored ${inTarget(answer.target)} passes this checkout's checks.`,
      ];
  }
}

export function renderAnswer(answer: Answer): string {
  return [...answerLines(answer), ...nextLines(answer.next)].join("\n");
}

export function renderStop({ answer, why, things = [], problems = [], changes = [], yours = [], wrote = "nothing", next = [] }: StopDetails): string {
  return [
    `${[answer.toUpperCase(), things.join(", "), why].filter(Boolean).join("  ")}. ${WROTE[wrote]}`,
    ...indent(problemLines(problems)),
    ...indent(changes.flatMap(loggedLines)),
    ...(yours.length === 0 ? [] : indent(["your edit", ...indent(yours.flatMap(changeLines))])),
    ...nextLines(next),
  ].join("\n");
}
