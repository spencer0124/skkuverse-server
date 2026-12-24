import { z } from "zod";
import type { Position } from "../../src/shared/geojson.types";

type Edge = readonly [Position, Position];

const KOREA = { lat: [33, 39], lng: [124, 132] } as const;

function degrees(axis: keyof typeof KOREA): z.ZodNumber {
  const [least, most] = KOREA[axis];
  const error = (issue: { input?: unknown }): string => `${String(issue.input)} is no ${axis} in Korea, which lies between ${least} and ${most}; lat and lng may be swapped`;
  return z.number().min(least, { error }).max(most, { error });
}

export const latitude = degrees("lat");
export const longitude = degrees("lng");

const position = z.tuple([longitude, latitude]);

const sideOf = ([ax, ay]: Position, [bx, by]: Position, [cx, cy]: Position): number => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));

const isWithin = ([ax, ay]: Position, [bx, by]: Position, [cx, cy]: Position): boolean =>
  cx >= Math.min(ax, bx) && cx <= Math.max(ax, bx) && cy >= Math.min(ay, by) && cy <= Math.max(ay, by);

function doMeet([a, b]: Edge, [c, d]: Edge): boolean {
  const [ofC, ofD, ofA, ofB] = [sideOf(a, b, c), sideOf(a, b, d), sideOf(c, d, a), sideOf(c, d, b)];
  if (ofC !== ofD && ofA !== ofB) return true;
  return (ofC === 0 && isWithin(a, b, c)) || (ofD === 0 && isWithin(a, b, d)) || (ofA === 0 && isWithin(c, d, a)) || (ofB === 0 && isWithin(c, d, b));
}

const edgesOf = (ring: readonly Position[]): Edge[] => ring.slice(1).map((end, i) => [ring[i] as Position, end]);

/** Where two edges meet that are not neighbours in one ring. */
function crossingOf(rings: ReadonlyArray<readonly Position[]>): Position | null {
  const edges = rings.flatMap((ring, ringIndex) => edgesOf(ring).map((edge, i, all) => ({ edge, ringIndex, i, last: all.length - 1 })));
  const areNeighbours = (one: (typeof edges)[number], other: (typeof edges)[number]): boolean =>
    one.ringIndex === other.ringIndex && (other.i - one.i === 1 || (one.i === 0 && other.i === one.last));
  const found = edges.find((one, at) => edges.slice(at + 1).some((other) => !areNeighbours(one, other) && doMeet(one.edge, other.edge)));
  return found?.edge[0] ?? null;
}

function isInside([x, y]: Position, ring: readonly Position[]): boolean {
  const crossed = edgesOf(ring).filter(([[ax, ay], [bx, by]]) => ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax);
  return crossed.length % 2 === 1;
}

const isClosed = (ring: readonly Position[]): boolean => ring[0]?.[0] === ring.at(-1)?.[0] && ring[0]?.[1] === ring.at(-1)?.[1];

const ring = z.array(position).min(4, "a closed ring needs at least 4 positions").refine(isClosed, "is not closed: repeat the first position as the last");

/** MongoDB refuses these too, but only at the write, with the places before it already stored. */
const rings = z
  .array(ring)
  .min(1, "needs its outer ring")
  .superRefine((all, ctx) => {
    const crossing = crossingOf(all);
    if (crossing !== null) return ctx.addIssue({ code: "custom", path: [], message: `the outline crosses or touches itself on the edge from [${crossing.join(", ")}]` });
    const [outer = [], ...holes] = all;
    const outside = holes.findIndex((hole) => !isInside(hole[0] as Position, outer));
    if (outside >= 0) ctx.addIssue({ code: "custom", path: [outside + 1], message: "is a hole outside the outer ring" });
  });

export const pastedGeometry = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("Polygon"), coordinates: rings.describe("For an area: closed rings of [lng, lat], the outer one first, then holes; either direction") }),
  z.strictObject({ type: z.literal("LineString"), coordinates: z.array(position).min(2, "a line needs at least 2 positions").describe("For a line: its [lng, lat] positions in order") }),
]);
