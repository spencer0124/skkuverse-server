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

/** Nearer than this, about a tenth of a millimetre, the index may take two lines for one that touches the other. */
const TOUCH_DEGREES = 1e-9;

/** 1 or -1 for the side of the line from a to b that c lies on, 0 on the line. */
function sideOf([ax, ay]: Position, [bx, by]: Position, [cx, cy]: Position): number {
  const length = Math.hypot(bx - ax, by - ay);
  const distance = length === 0 ? 0 : ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / length;
  return Math.abs(distance) < TOUCH_DEGREES ? 0 : Math.sign(distance);
}

const isWithin = ([ax, ay]: Position, [bx, by]: Position, [cx, cy]: Position): boolean =>
  cx >= Math.min(ax, bx) - TOUCH_DEGREES && cx <= Math.max(ax, bx) + TOUCH_DEGREES && cy >= Math.min(ay, by) - TOUCH_DEGREES && cy <= Math.max(ay, by) + TOUCH_DEGREES;

function doMeet([a, b]: Edge, [c, d]: Edge): boolean {
  const [ofC, ofD, ofA, ofB] = [sideOf(a, b, c), sideOf(a, b, d), sideOf(c, d, a), sideOf(c, d, b)];
  if (ofC !== ofD && ofA !== ofB) return true;
  return (ofC === 0 && isWithin(a, b, c)) || (ofD === 0 && isWithin(a, b, d)) || (ofA === 0 && isWithin(c, d, a)) || (ofB === 0 && isWithin(c, d, b));
}

const edgesOf = (ring: readonly Position[]): Edge[] => ring.slice(1).map((end, i) => [ring[i] as Position, end]);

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

const hasLength = ([first, ...rest]: readonly Position[]): boolean => rest.some(([lng, lat]) => lng !== first?.[0] || lat !== first[1]);

const isClosed = (ring: readonly Position[]): boolean => ring[0]?.[0] === ring.at(-1)?.[0] && ring[0]?.[1] === ring.at(-1)?.[1];

/** Twice the area in degrees; next to nothing for a ring that runs along one line and back. */
const doubledArea = (ring: readonly Position[]): number => Math.abs(edgesOf(ring).reduce((sum, [[ax, ay], [bx, by]]) => sum + (ax - (ring[0]?.[0] ?? 0)) * (by - ay) - (ay - (ring[0]?.[1] ?? 0)) * (bx - ax), 0));

const FLAT = 1e-13;

const ring = z
  .array(position)
  .min(4, "a closed ring needs at least 4 positions")
  .refine(isClosed, "is not closed: repeat the first position as the last")
  .refine((positions) => doubledArea(positions) > FLAT, "encloses nothing: its positions lie on one line or one point");

const geoIndexableRings = z
  .array(ring)
  .min(1, "needs its outer ring")
  .superRefine((all, ctx) => {
    const crossing = crossingOf(all);
    if (crossing !== null) return ctx.addIssue({ code: "custom", path: [], message: `the outline crosses or touches itself on the edge from [${crossing.join(", ")}]` });
    const [outer = [], ...holes] = all;
    const outside = holes.findIndex((hole) => !isInside(hole[0] as Position, outer));
    if (outside >= 0) return ctx.addIssue({ code: "custom", path: [outside + 1], message: "is a hole outside the outer ring" });
    const nested = holes.findIndex((hole, i) => holes.some((other, j) => i !== j && isInside(hole[0] as Position, other)));
    if (nested >= 0) ctx.addIssue({ code: "custom", path: [nested + 1], message: "is a hole inside another hole" });
  });

export const pastedGeometry = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("Polygon"), coordinates: geoIndexableRings.describe("For an area: closed rings of [lng, lat], the outer one first, then holes; either direction") }),
  z.strictObject({ type: z.literal("LineString"), coordinates: z.array(position).min(2, "a line needs at least 2 positions").refine(hasLength, "needs 2 positions that differ").describe("For a line: its [lng, lat] positions in order") }),
]);
