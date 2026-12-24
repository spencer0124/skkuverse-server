import type { Json, Kind, World } from "../kinds/kind";
import { refuse, Stop } from "../output/answer";
import type { Session } from "../session";
import type { Proposal, ProposedThing } from "./proposal";
import { asJson, type State } from "./state";
import { addressOf, kindNamed, thingAt } from "./things";

const FETCH_TIMEOUT_MS = 15_000;

/** The one host each key is for: a URL that comes from stored data can never carry a setting to another. */
const HOST_OF_KEY: Readonly<Record<string, string>> = { SEOUL_BUS_SERVICE_KEY: "ws.bus.go.kr" };

const answers = new Map<string, Promise<Response>>();

export class SilentHost extends Stop {
  constructor(readonly host: string) {
    super({ answer: "failed", why: `${host} did not answer, so the change could not be checked` });
  }
}

function withKey(url: string, { env }: Session): string {
  const { hostname } = new URL(url);
  return Object.entries(HOST_OF_KEY).reduce((filled, [name, host]) => {
    if (host !== hostname || !filled.includes(`{${name}}`)) return filled;
    const key = env[name];
    if (!key) throw refuse({ why: `${name} is not set, and ${host} answers nobody without it; maintainers run \`npm run env:pull\` in the checkout` });
    return filled.replaceAll(`{${name}}`, key);
  }, url);
}

/** The URL may hold a key, and what `fetch` throws may hold the URL. */
async function ask(url: string, session: Session, init?: { method: "HEAD" }): Promise<Response> {
  const filled = withKey(url, session);
  try {
    return await fetch(filled, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    throw new SilentHost(new URL(url).host);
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
      const answer = answers.get(key) ?? ask(url, state.session, init);
      answers.set(key, answer);
      return (await answer).clone();
    },
  };
}

/** What `edit` writes for a stored value. */
export async function toFile(kind: Kind, name: string, stored: Json | null, world: World): Promise<Json | null> {
  return kind.toFile === undefined ? stored : asJson(await kind.toFile(stored, name, world));
}

/** Adds the files that stand for the two values, for a kind whose stored value does not say what riders get. */
export async function withFiles(state: State, thing: ProposedThing): Promise<ProposedThing> {
  const { kind, name, before, after } = thing;
  const comesOrGoes = before === null || after === null;
  if (kind.toFile === undefined || (kind.starter !== undefined && comesOrGoes)) return thing;
  const world = worldOf(state, { things: [] });
  try {
    return { ...thing, asFiles: { before: (await toFile(kind, name, before, world)) as Json, after: (await toFile(kind, name, after, world)) as Json } };
  } catch (error) {
    if (error instanceof Stop) return thing;
    throw error;
  }
}
