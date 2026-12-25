import { durationText } from "../output/duration";
import { UNSEEN_MS } from "./freshness";
import { KINDS } from "./index";

describe("UNSEEN_MS", () => {
  it("holds a real time for every kind, and for nothing else", () => {
    expect(Object.keys(UNSEEN_MS).sort()).toEqual(KINDS.map(({ kind }) => kind).sort());
    expect(Object.entries(UNSEEN_MS).filter(([, ms]) => !(ms > 0))).toEqual([]);
  });

  it("adds what the app keeps to what the server keeps", () => {
    const said = (kind: string): string => durationText(UNSEEN_MS[kind] ?? 0);

    expect(["home-banners", "stop", "mini-app", "shuttle-notice"].map(said)).toEqual(Array(4).fill("6 minutes"));
    expect([said("app-version"), said("hssc-path"), said("festival-window")]).toEqual(["2 minutes", "an hour", "a minute"]);
  });
});
