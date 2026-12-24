import { type AnyValue, kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import type { DatasetKind } from "./kind";
import miniApp from "./mini-app";

const kind = miniApp as unknown as Required<DatasetKind<AnyValue>>;
const opening = (id: string, actionType: string, actionValue: string) => ({ id, actions: [{ label: { ko: "열기" }, actionType, actionValue }] });
const PLACES = { places: [opening("stage", "miniapp", "quiz/lineup"), opening("gate", "miniapp", "other"), opening("booth", "external", "https://example.com/quiz"), { id: "toilet" }] };
const remove = (window: { enabled: boolean; from: string | null; until: string | null } | null) =>
  Promise.resolve(kind.problems({ verb: "remove", name: "quiz", before: {}, after: null }, kindWorld({ now: "2027-05-01T00:00:00Z", values: { "festival-places/spring-2027": PLACES, ...(window && { "festival-window/spring-2027": window }) } }))).then(said);

describe("mini-app", () => {
  it("starts a new one after the others, with everything filled in that does not depend on it", async () => {
    const values = { "mini-app/inja": { entry: { id: "inja", order: 40 }, detail: {} }, "mini-app/hssc": { entry: { id: "hssc", order: 20 }, detail: {} } };

    expect(await kind.starter("quiz", kindWorld({ values }))).toMatchObject({ entry: { id: "quiz", name: "", order: 50, hidden: true }, detail: { version: 1, id: "quiz", startUrl: "", verified: false } });
  });

  it("stays while a festival that is on, or still to come, opens it from a place", async () => {
    expect(await remove({ enabled: true, from: "2027-05-20T00:00:00+09:00", until: "2027-05-22T00:00:00+09:00" })).toEqual([expect.stringMatching(/^: festival-places\/spring-2027 still opens it from stage, /)]);
  });

  it("may go once the festival is over or off", async () => {
    expect(await remove({ enabled: true, from: null, until: "2027-04-22T00:00:00+09:00" })).toEqual([]);
    expect(await remove({ enabled: false, from: null, until: null })).toEqual([]);
  });
});
