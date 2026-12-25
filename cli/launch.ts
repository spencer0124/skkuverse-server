import path from "node:path";
import { printFailure, printUncaught } from "./output/print";
import { refuseOtherPackages, releasedCode } from "./release";
import { flagsIn, type Launch, targetOf } from "./session";

const HELP_FLAG = "--help";

const RUN_AS_RELEASED = ["list", "edit", "apply", "remove", "history", "undo"];

/** oclif takes the first word for the command, whatever follows. */
const needsRelease = (argv: string[]): boolean => targetOf(argv) === "production" && RUN_AS_RELEASED.includes(argv[0] ?? "") && !flagsIn(argv).has(HELP_FLAG);

type Main = (launch: Launch) => Promise<void>;

function mainOf(dir: string): { main: Main; loaded: string[] } {
  const before = new Set(Object.keys(require.cache));
  const { main } = require(path.join(dir, "cli", "main.ts")) as { main: Main };
  return { main, loaded: Object.keys(require.cache).filter((file) => !before.has(file)) };
}

export function launch(checkout: string): void {
  const argv = process.argv.slice(2);
  const caller = { argv, checkout, env: process.env };
  printUncaught(caller);
  try {
    const release = needsRelease(argv) ? releasedCode(checkout) : null;
    const { main, loaded } = mainOf(release?.dir ?? checkout);
    if (release !== null) refuseOtherPackages(checkout, release, loaded);
    void main({ argv, checkout, release: release && { tag: release.tag, commit: release.commit } });
  } catch (error) {
    printFailure(caller, error);
  }
}
