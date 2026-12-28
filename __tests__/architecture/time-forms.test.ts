import { execFileSync } from "child_process";
import path from "path";
import { Linter } from "eslint";
import { expectExempted, readExemptions } from "../helpers/architecture/exemptions";
import { listEntries } from "../helpers/architecture/lists";
import { ROOT } from "../helpers/architecture/ratchet";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const tsparser = require("@typescript-eslint/parser");
const config: Linter.Config[] = require("../../eslint.config.js");

const RULE = "time-forms";
const LIST = `__tests__/architecture/exemptions/${RULE}.json`;

const git = (...args: string[]): string => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

function breaksTimeForms(file: string, exempt: ReadonlyMap<string, string>): boolean {
  const block = config.find((c) => c.name === "time/forms");
  if (!block) throw new Error("no ESLint block named time/forms");
  const judged = { ...block, ignores: (block.ignores ?? []).filter((glob) => !exempt.has(String(glob))) };
  return new Linter({ configType: "flat", cwd: ROOT })
    .verify(readSource(file), [{ files: ["**/*.ts"], languageOptions: { parser: tsparser } }, judged], path.join(ROOT, file))
    .some((m) => m.fatal || m.ruleId?.startsWith("src-syntax/time-"));
}

describe("files exempt from time/forms", () => {
  it("are exactly the files of src/ and cli/ that still write a KST or calendar-date form by hand", () => {
    const exempt = readExemptions(RULE);
    const files = [...filesUnder("src"), ...filesUnder("cli")].filter((file) => file.endsWith(".ts"));

    const offenders = files.filter((file) => breaksTimeForms(file, exempt));

    expectExempted(RULE, offenders);
  });

  it("only shrink: no file joins the list after the commit that added it", () => {
    const added = git("log", "--diff-filter=A", "--format=%H", "-1", "--", LIST);
    const listed = [...readExemptions(RULE).keys()];
    const first = added === "" ? listed : listEntries(git("show", `${added}:${LIST}`));

    const joined = listed.filter((file) => !first.includes(file));

    expect(joined).toEqual([]);
  });
});
