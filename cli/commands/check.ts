import { Args } from "@oclif/core";
import { DataCommand, type Input } from "../command";
import { withDeployOrder } from "../datasets/deploy-order";
import { judgeStored } from "../engine/judge-stored";
import type { State } from "../engine/state";
import { kindNamed } from "../engine/things";
import { KINDS } from "../kinds";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

export default class Check extends DataCommand<typeof Check> {
  static override summary = "Check what is stored by the rules of this checkout; writes nothing";
  static override description = "Run it before a schema gets stricter or an id leaves the code: it tells whether the data in production still passes.";
  static override examples = ["<%= config.bin %> check", "<%= config.bin %> check stop"];
  static override args = { kind: Args.string({ description: "One kind; every kind when left out" }) };

  protected async answer({ args }: Input<typeof Check>, state: State): Promise<Answer> {
    const { session } = state;
    const named = args.kind === undefined ? null : kindNamed(args.kind);
    if (args.kind !== undefined && named === null) throw refuse({ why: `there is no kind "${args.kind}"`, next: [commandLine(session, "list")] });
    const { checked, missing, over, problems, warnings } = await judgeStored(state, named === null ? KINDS : [named]);
    if (problems.length > 0) {
      throw refuse({ why: `${problems.length === 1 ? "1 problem" : `${problems.length} problems`} in what is stored in ${session.target}, by this checkout's rules`, problems: problems.map((problem) => withDeployOrder(problem, "checkout")) });
    }
    return { answer: "check", target: session.target, checked, missing, over, warnings, next: [] };
  }
}
