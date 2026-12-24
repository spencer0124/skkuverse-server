import { z } from "zod";

export const localized = z.strictObject({ ko: z.string(), en: z.string().optional(), zh: z.string().optional() });

export const coordinates = z.strictObject({ lat: z.number(), lng: z.number() });

export const url = z.string();
