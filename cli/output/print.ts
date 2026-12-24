import { commandLine, targetOf, type Launch } from "../session";
import type { Answer, StopDetails } from "./answer";
import { toStop } from "./failure";
import { redactorFor } from "./redact";
import { renderAnswer, renderStop } from "./text";

const EXIT_CODE = { refused: 1, failed: 2 } as const;
const JSON_FLAG = "--json";

type Caller = Pick<Launch, "argv" | "checkout"> & { env: Readonly<Record<string, string | undefined>> };

function write(stream: NodeJS.WriteStream, { env }: Caller, text: string): void {
  stream.write(`${redactorFor(env.MONGO_URL)(text)}\n`);
}

const isJson = ({ argv }: Caller): boolean => argv.includes(JSON_FLAG);

export function printAnswer(caller: Caller, answer: Answer): void {
  write(process.stdout, caller, isJson(caller) ? JSON.stringify(answer) : renderAnswer(answer));
}

/** The one way a command ends badly: what the caller must know, and the exit code that says whether trying again can help. */
export function printFailure(caller: Caller, thrown: unknown): void {
  const session = { checkout: caller.checkout, target: targetOf(caller.argv) };
  const command = caller.argv.find((word) => /^[a-z]+$/.test(word));
  const isUnknown = /not found/.test((thrown as Error | undefined)?.message ?? "");
  const stop: StopDetails = toStop(thrown, {
    help: commandLine({ ...session, target: "production" }, ...(command === undefined || isUnknown ? [] : [command]), "--help"),
    history: commandLine(session, "history"),
  });
  write(process.stderr, caller, isJson(caller) ? JSON.stringify(stop) : renderStop(stop));
  process.exitCode = EXIT_CODE[stop.answer];
}
