import fs from "fs";
import path from "path";
import { z } from "zod";
import { realtimeGroup } from "../../src/bus/realtime/group/bus-realtime-group.wire";
import { scheduleWeek } from "../../src/bus/schedule/bus-schedule.wire";

const ARTIFACT = path.join(__dirname, "../../contracts/produced/bus-realtime-group.realtimeGroup.schema.json");
const WEEK_ARTIFACT = path.join(__dirname, "../../contracts/produced/bus-schedule.scheduleWeek.schema.json");

type JsonSchema = { properties?: Record<string, JsonSchema>; items?: JsonSchema; deprecated?: boolean; description?: string };
const etaOf = (schema: JsonSchema): JsonSchema | undefined => schema.properties?.stationEtas?.items?.properties?.eta;

describe("realtimeGroup stationEtas[].eta", () => {
  it("is deprecated, pointing at arrivals[].message, in the draft-07 export", () => {
    const eta = etaOf(z.toJSONSchema(realtimeGroup, { io: "input", target: "draft-7" }) as unknown as JsonSchema);

    expect(eta).toMatchObject({ type: "string", deprecated: true });
    expect(eta?.description).toContain("arrivals[].message");
  });

  it("is deprecated in the committed artifact", () => {
    const eta = etaOf(JSON.parse(fs.readFileSync(ARTIFACT, "utf8")) as JsonSchema);

    expect(eta?.deprecated).toBe(true);
  });

  it("stays required while deprecated", () => {
    const items = (z.toJSONSchema(realtimeGroup, { io: "input", target: "draft-7" }) as unknown as { properties: { stationEtas: { items: { required: string[] } } } })
      .properties.stationEtas.items;

    expect(items.required).toContain("eta");
  });
});

describe("realtimeGroup", () => {
  it("is deprecated, pointing at the live route, in the draft-07 export and the committed artifact", () => {
    const exported = z.toJSONSchema(realtimeGroup, { io: "input", target: "draft-7" }) as unknown as JsonSchema;
    const committed = JSON.parse(fs.readFileSync(ARTIFACT, "utf8")) as JsonSchema;

    expect(exported).toMatchObject({ deprecated: true });
    expect(exported.description).toContain("/bus/live/:groupId");
    expect(committed.deprecated).toBe(true);
  });
});

describe("scheduleWeek", () => {
  it("is deprecated, pointing at the smart view, in the draft-07 export and the committed artifact", () => {
    const exported = z.toJSONSchema(scheduleWeek, { io: "input", target: "draft-7" }) as unknown as JsonSchema;
    const committed = JSON.parse(fs.readFileSync(WEEK_ARTIFACT, "utf8")) as JsonSchema;

    expect(exported).toMatchObject({ deprecated: true });
    expect(exported.description).toContain("/bus/schedule/data/:serviceId/smart");
    expect(committed.deprecated).toBe(true);
  });
});
