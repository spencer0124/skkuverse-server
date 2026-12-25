import { Args } from "@oclif/core";
import { DataCommand, type Input } from "../command";
import type { State } from "../engine/state";
import { addressOf, kindNamed, type Thing } from "../engine/things";
import { KINDS } from "../kinds";
import type { Json, Kind } from "../kinds/kind";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

interface Listed extends Thing {
  value: Json;
  label: string;
}

async function listThings(state: State, kind: Kind): Promise<Listed[]> {
  const { rank } = kind;
  const stored = await state.list(kind);
  const things = rank === undefined ? stored : [...stored].sort((a, b) => rank(a.value) - rank(b.value));
  return things.map(({ name, value }) => ({ kind, name, value, label: labelOf(kind, value, name) }));
}

function labelOf(kind: Kind, value: Json, name: string): string {
  return (kind.label?.(value, name) ?? "").replace(/\s+/g, " ");
}

export default class List extends DataCommand<typeof List> {
  static override summary = "Show every kind of data, the things of one kind, or the things that match some text";
  static override examples = ["<%= config.bin %> list", "<%= config.bin %> list stop", "<%= config.bin %> list 정자역"];
  static override strict = false;
  static override args = { what: Args.string({ description: "A kind, or any text to look for in names and values" }) };

  protected async answer({ words }: Input<typeof List>, state: State): Promise<Answer> {
    const { session } = state;
    const { target } = session;
    const what = words.join(" ");
    if (what === "") {
      const kinds = await Promise.all(KINDS.map(async (kind) => ({ kind: kind.kind, shows: kind.shows, things: (await state.list(kind)).length })));
      return { answer: "kinds", target, kinds, next: [commandLine(session, "list", "<kind or text>")] };
    }
    const kind = kindNamed(what);
    const found = kind === null ? await this.search(state, what) : await listThings(state, kind);
    if (found.length === 0) {
      throw refuse({ why: kind === null ? `nothing stored matches "${what}"` : `no ${kind.kind} is stored in ${target}`, next: [commandLine(session, "list")] });
    }
    return {
      answer: "things",
      target,
      things: found.map((thing) => ({ thing: addressOf(thing), label: thing.label })),
      next: [commandLine(session, "edit", found.length === 1 && found[0] ? addressOf(found[0]) : "<thing>")],
    };
  }

  private async search(state: State, text: string): Promise<Listed[]> {
    const wanted = text.toLowerCase();
    const things = (await Promise.all(KINDS.map((kind) => listThings(state, kind)))).flat();
    const byName = things.filter((thing) => `${addressOf(thing)} ${thing.label}`.toLowerCase().includes(wanted));
    return byName.length > 0 ? byName : things.filter((thing) => JSON.stringify(thing.value).toLowerCase().includes(wanted));
  }
}
