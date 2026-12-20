import { z } from "zod";

/** An instant at +09:00 to the second. */
export const instant = z.iso.datetime({ offset: true });
