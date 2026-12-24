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

export function thingAt(session: Session, address: string): Thing {
  const [kindName = "", ...rest] = address.split("/");
  const name = rest.join("/");
  const kind = kindNamed(kindName);
  if (kind === null) throw refuse({ things: [address], why: `there is no kind "${kindName}"`, next: [commandLine(session, "list")] });
  if (isWhole(kind) && name !== "") throw refuse({ things: [address], why: `${kindName} is one thing, with no name after it`, next: [commandLine(session, "edit", kindName)] });
  if (!isWhole(kind) && !NAME.test(name)) {
    throw refuse({ things: [address], why: name === "" ? `${kindName} needs the name of one thing, as ${kindName}/<name>` : "that is no name a thing can have", next: [commandLine(session, "list", kindName)] });
  }
  return { kind, name };
}
