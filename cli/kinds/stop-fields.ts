import { z } from "zod";

export const localized = z.strictObject({
  ko: z.string().describe("In Korean"),
  en: z.string().optional().describe("In English; the Korean when left out"),
  zh: z.string().optional().describe("In Chinese; the English, or the Korean, when left out"),
});

export const coordinates = z.strictObject({ lat: z.number().describe("Latitude, as 37.587893"), lng: z.number().describe("Longitude, as 126.994075") });

export const url = z.string();
