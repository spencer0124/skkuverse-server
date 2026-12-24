import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import { markStored, readEdit } from "../engine/edits";
import { proposeEdit } from "../engine/proposals";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import type { Answer } from "../output/answer";

export default class Apply extends DataCommand<typeof Apply> {
  static override summary = "Show what the files of an edit would change; store it when the code of that preview comes back";
  static override description = "Without --confirm it only checks and shows. It checks everything the app would refuse or never show, and says all of it at once.";
  static override examples = ["<%= config.bin %> apply jeongja-exit3-1", '<%= config.bin %> apply jeongja-exit3-1 --confirm 7f3a91c2 --note "exit 3 moved"'];
  static override args = { edit: Args.string({ description: "The name `edit` printed", required: true }) };
  static override flags = writeFlags;

  protected async answer({ args, flags }: Input<typeof Apply>, state: State): Promise<Answer> {
    const edit = readEdit(state.session, args.edit);
    const answer = await submit(state, (now) => proposeEdit(now, edit), { words: ["apply", edit.name], confirm: flags.confirm, note: flags.note });
    if (answer.answer !== "stored") return answer;
    try {
      markStored(state.session, edit, answer.change);
    } catch {
      return { ...answer, warnings: [{ thing: "", path: edit.name, message: "the change is stored, but the folder of this edit could not be marked so: do not apply it again" }] };
    }
    return answer;
  }
}
