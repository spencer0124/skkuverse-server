import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { Config, type Interfaces, run, settings } from "@oclif/core";
import { parse } from "dotenv";
import type { SessionOptions } from "./command";
import { COMMANDS } from "./commands";
import { Interruption } from "./interruption";
import { exitOnceTold, printFailure, printUncaught } from "./output/print";
import { type Launch, targetOf } from "./session";

export { COMMANDS };

const PROGRAM = "skkuverse-server";

const DESCRIPTION = `Reads and changes the data the app shows, one thing at a time.

A thing is <kind>/<name>, such as stop/jeongja-exit3. To change one:
  1. ${PROGRAM} list <text>          find it
  2. ${PROGRAM} edit <thing>         writes it to a file; change the file
  3. ${PROGRAM} apply <edit>         prints what would change, and a code; stores nothing
  4. the same with --confirm <code> --note "<why>"   stores it
To add one, \`${PROGRAM} edit <kind>/<new name>\` opens a new thing; the rest is the same.
remove <thing> and undo <change> go the same way: a preview first, stored with --confirm and --note.
A line that starts with "next" is the next command to run; without one, you are done. Nothing ever asks a question.
Every command takes --dev for the development database and --json for the same answer as JSON.`;

function openSession(launch: Launch): SessionOptions["session"] {
  const file = path.join(launch.checkout, ".env");
  const fromFile = fs.existsSync(file) ? parse(fs.readFileSync(file)) : {};
  const env = { ...fromFile, ...process.env };
  return { ...launch, target: targetOf(launch.argv), env, overriddenByShell: Object.keys(fromFile).filter((name) => env[name] !== fromFile[name]), now: new Date(), interruption: new Interruption() };
}

/** Started by `cli/launch.ts` of any other version of this repository: keep the name, and only add optional fields to `Launch`. */
export async function main(launch: Launch): Promise<void> {
  const session = openSession(launch);
  printUncaught(session);
  dns.setDefaultResultOrder("ipv4first");
  settings.enableAutoTranspile = false;
  try {
    const options: Interfaces.Options & SessionOptions = {
      session,
      root: path.join(__dirname, ".."),
      pjson: {
        name: PROGRAM,
        version: launch.release?.commit ?? "0.0.0",
        oclif: { bin: PROGRAM, description: DESCRIPTION, commands: { strategy: "explicit", target: "./cli/main.ts", identifier: "COMMANDS" } },
      } as never,
    };
    await run(launch.argv, await Config.load(options));
  } catch (error) {
    printFailure(session, error);
  }
  if (session.interruption.stop !== null) exitOnceTold();
}
