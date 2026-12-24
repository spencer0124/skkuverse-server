import { ESLint, type Linter } from "eslint";

const config: Linter.Config[] = require("../../eslint.config.js");

const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: config });

async function ruleHits(filePath: string, source: string): Promise<string[]> {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? message.message).filter((rule) => rule !== "@typescript-eslint/no-unused-vars");
}

const importOf = (specifier: string): string => `import { x } from "${specifier}";\nexport const y = x;\n`;

describe("what the data CLI may import", () => {
  it.each([
    "../../src/bus/stops/bus-stops.schema",
    "../../src/bus/stops/bus-stops.rules",
    "../../src/bus/stops/bus-stops.mapper",
    "../../src/bus/bus.constants",
    "../../src/shared/kst-date.util",
    "../../src/bus/stops/bus-stops.types",
    "../../src/infra/origins",
    "../../src/infra/media-url",
    "../datasets/catalog",
    "mongodb",
  ])("lets it import %s", async (specifier) => {
    expect(await ruleHits("cli/engine/x.ts", importOf(specifier))).toEqual([]);
  });

  it.each([
    "../../src/bus/schedule/bus-schedule.service",
    "../../src/bus/stops/bus-stops.repository",
    "../../src/bus/bus.module",
    "../../src/infra/config",
    "../../src/infra/db",
    "../../scripts/lib/campus-schedule-file",
    "../../__tests__/helpers/mongod",
  ])("refuses %s", async (specifier) => {
    expect(await ruleHits("cli/engine/x.ts", importOf(specifier))).toEqual(["src-syntax/cli-imports"]);
  });

  it("refuses to load a module by a call, which the import rule would not see", async () => {
    expect(await ruleHits("cli/engine/x.ts", 'export const x = import("../../src/infra/config");\n')).toEqual(["src-syntax/module-loads"]);
    expect(await ruleHits("cli/engine/x.ts", 'export const x = require("../../src/infra/config");\n')).toEqual(["@typescript-eslint/no-require-imports"]);
  });

  it.each([
    ["src/bus/x.util.ts", "../../cli/datasets/catalog"],
    ["src/bus/stops/x.util.ts", "../../../cli/kinds"],
    ["src/main.ts", "../cli/main"],
  ])("keeps %s of the server from importing %s", async (file, specifier) => {
    expect(await ruleHits(file, importOf(specifier))).toContain("src-syntax/cli-imports");
  });
});

describe("who prints for the data CLI", () => {
  it.each([
    ["console.log", 'console.log("x");\n', "no-console"],
    ["process.stdout", 'process.stdout.write("x");\n', "no-restricted-syntax"],
    ["process.stderr", 'process.stderr.write("x");\n', "no-restricted-syntax"],
    ["process.exit", "process.exit(1);\n", "no-restricted-syntax"],
    ["process.exitCode", "process.exitCode = 1;\n", "no-restricted-syntax"],
    ["oclif's this.log", 'export class A { go(): void { this.log("x"); } }\n', "no-restricted-syntax"],
    ["oclif's this.error", 'export class A { go(): void { this.error("x"); } }\n', "no-restricted-syntax"],
    ["oclif's ux", 'import { ux } from "@oclif/core";\nexport const x = ux;\n', "no-restricted-syntax"],
    ["an imported process", 'import { stdout } from "node:process";\nexport const x = stdout;\n', "no-restricted-syntax"],
  ])("refuses %s in a command and in the engine", async (_label, source, rule) => {
    expect(await ruleHits("cli/commands/x.ts", source)).toEqual([rule]);
    expect(await ruleHits("cli/engine/x.ts", source)).toEqual([rule]);
  });

  it("lets cli/output/print.ts alone write and set the exit code", async () => {
    expect(await ruleHits("cli/output/print.ts", 'process.stdout.write("x");\nprocess.exitCode = 1;\n')).toEqual([]);
    expect(await ruleHits("cli/output/text.ts", 'process.stdout.write("x");\n')).toEqual(["no-restricted-syntax"]);
  });
});
