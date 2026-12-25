import { commandLine, flagsIn, targetOf, type Launch } from "../session";
import type { Answer, StopDetails } from "./answer";
import { toStop } from "./failure";
import { redactorFor } from "./redact";
import { renderAnswer, renderStop } from "./text";
import { visibleValue } from "./visible";

const EXIT_CODE = { refused: 1, failed: 2 } as const;
const JSON_FLAG = "--json";

type Caller = Pick<Launch, "argv" | "checkout"> & { env: Readonly<Record<string, string | undefined>> };

const isJson = ({ argv }: Caller): boolean => flagsIn(argv).has(JSON_FLAG);

let toldAsStored: string | null = null;

export function printAnswer(caller: Caller, answer: Answer): void {
  const text = `${isJson(caller) ? visibleValue(JSON.stringify(answer)) : renderAnswer(answer)}\n`;
  if (answer.answer === "stored") toldAsStored = text;
  process.stdout.write(text);
}

export function printFailure(caller: Caller, thrown: unknown): void {
  if (toldAsStored !== null) return void process.stderr.write(toldAsStored);
  const { argv, env, checkout } = caller;
  const session = { checkout, target: targetOf(argv) };
  const command = argv.find((word) => /^[a-z]+$/.test(word));
  const isUnknown = /not found/.test((thrown as Error | undefined)?.message ?? "");
  const stop: StopDetails = toStop(thrown, {
    help: commandLine({ ...session, target: "production" }, ...(command === undefined || isUnknown ? [] : [command]), "--help"),
    history: commandLine(session, "history"),
    redact: redactorFor(env.MONGO_URL, [env.SEOUL_BUS_SERVICE_KEY]),
  });
  process.stderr.write(`${isJson(caller) ? visibleValue(JSON.stringify(stop)) : renderStop(stop)}\n`);
  process.exitCode = EXIT_CODE[stop.answer];
}

/** Ends the program although something of it still runs. */
export function exitOnceTold(): void {
  process.stdout.write("", () => process.stderr.write("", () => process.exit()));
}

/** Node would print an error that nothing caught as it is, a host in its message included. */
export function printUncaught(caller: Caller): void {
  for (const event of ["warning", "uncaughtException"]) process.removeAllListeners(event);
  process.on("uncaughtException", (error) => {
    printFailure(caller, error);
    exitOnceTold();
  });
}
