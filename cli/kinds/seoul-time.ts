import { z } from "zod";

const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

/** As `2027-05-20T18:00:00+09:00`. */
export const toSeoulText = (at: Date): string => new Date(at.getTime() + SEOUL_OFFSET_MS).toISOString().replace(/(?:\.000)?Z$/, "+09:00");

export const instantText = z.iso.datetime({ offset: true, error: "must be a time with its offset, as 2027-05-20T18:00:00+09:00" });
