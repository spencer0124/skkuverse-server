import { z } from "zod";

const STATION_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const stationIdParam = z.string().regex(STATION_SLUG, { error: "stationId must be a lowercase slug" });
