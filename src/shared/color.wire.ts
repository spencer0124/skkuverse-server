import { z } from "zod";

export const hexColor = z.string().regex(/^[0-9A-Fa-f]{6}$/);
