import { KINDS } from "../kinds";
import type { Kind } from "../kinds/kind";
import { refuse } from "../output/answer";
import { commandLine, type Session } from "../session";
import { isDatasetKind } from "./state";

const NAME = /^[A-Za-z0-9][\w.-]*$/;

export interface Thing {
  kind: Kind;
  /** Empty for a kind that is one thing. */
  name: string;
}

export const isWhole = (kind: Kind): boolean => isDatasetKind(kind) && kind.slice.isWhole;

export const addressOf = ({ kind, name }: Thing): string => (name === "" ? kind.kind : `${kind.kind}/${name}`);

export const kindNamed = (kind: string): Kind | null => KINDS.find((each) => each.kind === kind) ?? null;

export const closedBecause = ({ kind, name }: Thing, { now }: Pick<Session, "now">): string | null => kind.closed?.(name, now) ?? null;

export function refuseClosed(session: Session, things: readonly Thing[]): void {
  const closed = things.flatMap((thing) => {
    const why = closedBecause(thing, session);
    return why === null ? [] : [{ thing: addressOf(thing), path: "", message: why }];
  });
  if (closed.length > 0) throw refuse({ why: "this can no longer be edited, or never could", problems: closed });
}

/** Null for a kind this release no longer has. */
export function thingIfKnown(address: string): Thing | null {
  const [kindName = "", ...rest] = address.split("/");
  const kind = kindNamed(kindName);
  return kind && { kind, name: rest.join("/") };
}

export function thingAt(session: Session, address: string): Thing {
  const [kindName = "", ...rest] = address.split("/");
  const name = rest.join("/");
  const kind = kindNamed(kindName);
  if (kind === null) throw refuse({ things: [address], why: `there is no kind "${kindName}"`, next: [commandLine(session, "list")] });
  if (isWhole(kind) && name !== "") throw refuse({ things: [address], why: `${kindName} is one thing, with no name after it`, next: [commandLine(session, "edit", kindName)] });
  if (!isWhole(kind) && !NAME.test(name)) {
    throw refuse({ things: [address], why: name === "" ? `${kindName} needs the name of one thing, as ${kindName}/<name>` : "that is no name a thing can have", next: [commandLine(session, "list", kindName)] });
  }
  const names = isDatasetKind(kind) ? kind.slice.names : undefined;
  if (names !== undefined && !names.includes(name)) throw refuse({ things: [address], why: `${kindName} has only ${names.join(" and ")}`, next: [commandLine(session, "list", kindName)] });
  return { kind, name };
}

const rankOf = (kind: Kind): number => KINDS.indexOf(kind);

/** In the order the kinds are listed, which is the order they are written in. */
export const inKindOrder = <T extends Thing>(things: readonly T[]): T[] => [...things].sort((a, b) => rankOf(a.kind) - rankOf(b.kind));
