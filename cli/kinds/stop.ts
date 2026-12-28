import { stopFields } from "../../src/bus/stops/bus-stops.schema";
import type { ScheduleStop } from "../../src/bus/stops/bus-stops.types";
import { claimedPoles, unservedIds } from "./jongro-stations";
import { type Change, datasetKind, type Problem, type World } from "./kind";
import { itemsIn } from "./slices";

function leftPictures({ before, after }: Change<ScheduleStop>): Problem[] {
  const [old, next] = [before?.photo, after?.photo];
  if (!old || !next || old.original === next.original) return [];
  return Object.entries(next.localized ?? {})
    .filter(([lang, picture]) => picture === old.localized?.[lang as keyof typeof old.localized])
    .map(([lang]) => ({ path: ["photo", "localized", lang], message: "still the old picture, and these riders see it instead of the new original: delete this line, or give it a new picture" }));
}

/** The server's rules compare each of the two numbers only with itself. */
async function sharedPoles({ name, before, after }: Change<ScheduleStop>, world: World): Promise<Problem[]> {
  if (after === null || (after.arsIds ?? []).length + (after.topisIds ?? []).length === 0) return [];
  const polesOf = await claimedPoles(world);
  const known = new Set(before === null ? [] : polesOf(before).map(({ topisId }) => topisId));
  const added = polesOf(after).filter(({ topisId }) => !known.has(topisId));
  if (added.length === 0) return [];
  const others = await Promise.all((await world.names("stop")).filter((other) => other !== name).map(async (other) => ({ other, poles: polesOf((await world.value(`stop/${other}`)) as unknown as ScheduleStop) })));
  return added.flatMap(({ topisId, field, path }) =>
    others.flatMap(({ other, poles }) => {
      const held = poles.find((pole) => pole.topisId === topisId && pole.field !== field);
      return held === undefined ? [] : [{ path, message: `is the pole that stop/${other} holds already, by its ${held.field} ${held.id}: one pole is one stop, and the server would drop one of the two` }];
    }),
  );
}

export default datasetKind<ScheduleStop>({
  kind: "stop",
  shows: "A shuttle or HSSC stop's page: its name, picture, street view, map pin and walking guide",
  dataset: "bus-stops",
  slice: itemsIn(["stops"]),
  fields: stopFields,
  label: ({ name }) => name.ko,
  problems: leftPictures,
  editProblems: sharedPoles,
  warnings: async ({ arsIds = [], topisIds = [] }, _name, world) => [
    ...(await unservedIds(arsIds.map((id, i) => ({ id, path: ["arsIds", i] })), "arsId", world)),
    ...(await unservedIds(topisIds.map((id, i) => ({ id, path: ["topisIds", i] })), "topisId", world)),
  ],
});
