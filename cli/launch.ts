import path from "node:path";
import { printFailure } from "./output/print";
import { releasedCode } from "./release";
import { type Launch, targetOf } from "./session";

const HELP_WORDS = ["--help", "-h"];

/** `check` is not one: it judges stored data by the checkout's rules on purpose, before those are released. */
const RUN_AS_RELEASED = ["list", "edit", "apply", "remove", "history", "undo"];

function needsRelease(argv: string[]): boolean {
  const command = argv.find((word) => !word.startsWith("-")) ?? "";
  return targetOf(argv) === "production" && RUN_AS_RELEASED.includes(command) && !argv.some((word) => HELP_WORDS.includes(word));
}

/** Starts the code that may answer: the live server's for production, this checkout's for the rest. */
export function launch(checkout: string): void {
  const argv = process.argv.slice(2);
  try {
    const release = needsRelease(argv) ? releasedCode(checkout) : null;
    const { main } = require(release === null ? "./main" : path.join(release.dir, "cli", "main.ts")) as { main(launch: Launch): Promise<void> };
    void main({ argv, checkout, release: release && { tag: release.tag, commit: release.commit } });
  } catch (error) {
    printFailure({ argv, checkout, env: process.env }, error);
  }
}
