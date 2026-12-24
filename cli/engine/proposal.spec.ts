import { KINDS } from "../kinds";
import type { Json } from "../kinds/kind";
import { byHome, confirmCode, type ProposedThing } from "./proposal";
import { addressOf } from "./things";

const thing = (kindName: string, name: string, before: Json | null, after: Json | null): ProposedThing => ({ kind: KINDS.find(({ kind }) => kind === kindName)!, name, before, after });
const order = (things: ProposedThing[]): string[][] => byHome(things).map((group) => group.map(addressOf));

describe("byHome", () => {
  it("writes what comes in the kinds' order, and the things of one dataset together", () => {
    expect(order([thing("stop", "a", null, 1), thing("shuttle-route", "b", null, 1), thing("festival", "f", null, 1), thing("festival-window", "f", null, 1)])).toEqual([
      ["stop/a", "shuttle-route/b"],
      ["festival/f"],
      ["festival-window/f"],
    ]);
  });

  it("writes what goes first, and the other way round", () => {
    expect(order([thing("stop", "a", 1, 2), thing("festival", "f", 1, null), thing("festival-window", "f", 1, null)])).toEqual([["festival-window/f"], ["festival/f"], ["stop/a"]]);
  });
});

describe("confirmCode", () => {
  const proposal = (before: Json, after: Json) => ({ verb: "apply" as const, things: [thing("game", "x", before, after)] });

  it("stays the same for the same change, whatever the order of its keys", () => {
    expect(confirmCode("production", proposal({ a: 1, b: 2 }, 3))).toBe(confirmCode("production", proposal({ b: 2, a: 1 }, 3)));
  });

  it("moves with the target, the stored value and the new value", () => {
    const codes = [confirmCode("production", proposal(1, 2)), confirmCode("development", proposal(1, 2)), confirmCode("production", proposal(0, 2)), confirmCode("production", proposal(1, 3))];

    expect(new Set(codes).size).toBe(codes.length);
  });
});
