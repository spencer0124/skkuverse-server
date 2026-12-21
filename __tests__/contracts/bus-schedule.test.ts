import fs from "fs";
import path from "path";
import { z } from "zod";
import { scheduleNotice } from "../../src/bus/schedule/bus-schedule.wire";

const ARTIFACT = path.join(__dirname, "../../contracts/produced/bus-schedule.scheduleNotice.schema.json");

type JsonSchema = { properties?: Record<string, { enum?: unknown[] }> };
const sourceOf = (schema: JsonSchema): { enum?: unknown[] } | undefined => schema.properties?.source;

describe("ADR 0026 D2: scheduleNotice source", () => {
  it("is the closed set service or override in the draft-07 export and the committed artifact", () => {
    const exported = z.toJSONSchema(scheduleNotice, { io: "input", target: "draft-7" }) as unknown as JsonSchema;
    const committed = JSON.parse(fs.readFileSync(ARTIFACT, "utf8")) as JsonSchema;

    expect(sourceOf(exported)?.enum).toEqual(["service", "override"]);
    expect(sourceOf(committed)?.enum).toEqual(["service", "override"]);
  });

  it("refuses a notice whose source is neither", () => {
    expect(scheduleNotice.safeParse({ style: "info", text: "운행 안내", source: "dataset" }).success).toBe(false);
  });
});
