import { z } from "zod";
import { isHex6 } from "../../infra/color";
import type { StoredRouteAttributes } from "./bus-route-attributes.document";
import type { JongroRouteAttributesData } from "./bus-route-attributes.types";

const NON_EMPTY = "required non-empty string";

const hex6 = z.string().refine(isHex6, "must be 6-char hex string");

const transferLine = z.strictObject({ line: z.string().min(1, NON_EMPTY).describe("The subway line's short name, such as 4"), color: hex6.describe("The line's color, six hex digits with no #") });

const routeAttributes = z.strictObject({
  themeColor: hex6.describe("The card's color, six hex digits with no #"),
  iconType: z.string().min(1, NON_EMPTY).describe("The drawing on the card: village for a village bus"),
  refreshInterval: z.number().refine((seconds) => seconds > 0, "required positive number").describe("Seconds between two looks at the live buses while the screen is open"),
  seatCount: z.number().refine((seats) => Number.isInteger(seats) && seats > 0, "required positive integer").describe("Seats of one bus: up to this many riders it shows as relaxed, up to 1.5 times as normal, over that as crowded"),
  transferLinesByArsId: z.record(z.string(), z.array(transferLine).min(1, "required non-empty array")).superRefine((linesByArsId, ctx) => {
    if (Object.hasOwn(linesByArsId, "")) ctx.addIssue({ code: "custom", path: [""], message: "ARS number must be a non-empty string" });
  }).describe("Subway badges at a stop, under the five-digit number of its pole as `jongro-stop-list` holds it"),
});

export const jongroRouteAttributesDataset = z.strictObject({
  routes: z.record(z.string(), routeAttributes),
}) satisfies z.ZodType<JongroRouteAttributesData>;

export const storedRouteAttributes = z.object({ revision: z.int().positive(), data: jongroRouteAttributesDataset }) satisfies z.ZodType<StoredRouteAttributes>;
