import { kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import type { ServiceContent } from "../../src/bus/schedule-content/bus-schedule-content.schema";
import type { DatasetKind } from "./kind";
import shuttleNotice from "./shuttle-notice";

const kind = shuttleNotice as unknown as Required<DatasetKind<ServiceContent>>;
const exception = (serviceId: string, date: string) => ({ serviceId, date });
const world = kindWorld({
  now: "2026-12-24T16:30:00Z",
  documents: { bus_overrides: [exception("campus-inja", "2027-01-05"), exception("campus-inja", "2026-12-24"), exception("campus-inja", "2026-12-30"), exception("campus-inja", "2027-03-02"), exception("campus-jain", "2026-12-31")] },
});
const suspended = (from: string, until: string): ServiceContent => ({ notices: [], suspend: { from, until } as ServiceContent["suspend"] });
const RUNNING: ServiceContent = { notices: [], suspend: null };

const warnings = async (after: ServiceContent, before?: ServiceContent | null): Promise<string[]> => said(await kind.warnings(after, "campus-inja", world, before));

describe("shuttle-notice", () => {
  it("names the stored exceptions a new suspension would hide, from today in Seoul on, of this service only", async () => {
    expect(await warnings(suspended("2026-12-21", "2027-02-28"), RUNNING)).toEqual(["suspend: hides what is stored for shuttle-exception/2026-12-30, shuttle-exception/2027-01-05: riders would see neither its runs nor its notice. Leave them stored if the break is meant to cover those days, or make it shorter"]);
  });

  it("names only what a longer suspension adds, and nothing when it stays, ends or is only looked at", async () => {
    const [short, long] = [suspended("2026-12-21", "2026-12-31"), suspended("2026-12-21", "2027-02-28")];

    expect(await warnings(long, short)).toEqual([expect.stringMatching(/for shuttle-exception\/2027-01-05:/)]);
    expect([await warnings(long, long), await warnings(RUNNING, long), await warnings(long)]).toEqual([[], [], []]);
  });
});
