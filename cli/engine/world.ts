import type { Json, Kind, World } from "../kinds/kind";
import { refuse, Stop } from "../output/answer";
import type { Proposal, ProposedThing } from "./proposal";
import type { Session } from "../session";
import type { State } from "./state";
import { addressOf, kindNamed, thingAt } from "./things";

const FETCH_TIMEOUT_MS = 15_000;

const SETTING_IN_URL = /\{([A-Z_]+)\}/g;

const answers = new Map<string, Promise<Response>>();

const withSettings = (url: string, { env }: Session): string =>
  url.replace(SETTING_IN_URL, (_, name: string) => {
    const value = env[name];
    if (!value) throw refuse({ why: `${name} is not set, and ${new URL(url).host} answers nobody without it; maintainers run \`npm run env:pull\` in the checkout` });
    return value;
  });

async function ask(url: string, init?: { method: "HEAD" }): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    throw new Stop({ answer: "failed", why: `${new URL(url).host} did not answer, so the change could not be checked` });
  }
}

export function worldOf(state: State, { things }: Pick<Proposal, "things">): World {
  const changed = new Map(things.map((thing) => [addressOf(thing), thing.after]));
  return {
    target: state.session.target,
    now: state.session.now,
    value: async (address): Promise<Json | null> => {
      const known = changed.get(address);
      if (known !== undefined) return known;
      const { kind, name } = thingAt(state.session, address);
      return state.read(kind, name);
    },
    names: async (kindName) => {
      const kind = kindNamed(kindName);
      const stored = kind === null ? [] : (await state.list(kind)).map(({ name }) => name);
      const mine = things.filter((thing) => thing.kind === kind);
      const gone = new Set(mine.filter(({ after }) => after === null).map(({ name }) => name));
      return [...new Set([...stored, ...mine.map(({ name }) => name)])].filter((name) => !gone.has(name));
    },
    documents: (place, filter) => state.documents(place, filter as never) as never,
    fetch: async (url, init) => {
      const key = `${init?.method ?? "GET"} ${url}`;
      const answer = answers.get(key) ?? ask(withSettings(url, state.session), init);
      answers.set(key, answer);
      return (await answer).clone();
    },
  };
}

export function toFile(kind: Kind, name: string, stored: Json | null, world: World): Json | null | Promise<Json> {
  return kind.toFile === undefined ? stored : kind.toFile(stored, name, world);
}

export async function withFiles(state: State, thing: ProposedThing): Promise<ProposedThing> {
  const { kind, name, before, after } = thing;
  const comesOrGoes = before === null || after === null;
  if (kind.toFile === undefined || thing.asFiles !== undefined || (kind.starter !== undefined && comesOrGoes)) return thing;
  const world = worldOf(state, { things: [] });
  try {
    return { ...thing, asFiles: { before: await kind.toFile(before, name, world), after: await kind.toFile(after, name, world) } };
  } catch (error) {
    if (error instanceof Stop) return thing;
    throw error;
  }
}
