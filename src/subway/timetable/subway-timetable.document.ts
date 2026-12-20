import type { Timetable } from "./subway-timetable.types";

export interface TimetableManifestPart {
  key: string;
  partId: string;
}

export interface SubwayTimetablesDatasetDoc {
  _id: string;
  revision: number;
  data: { parts: TimetableManifestPart[] };
  updatedAt: Date;
  updatedBy: string;
}

export type StoredTimetableManifest = Pick<SubwayTimetablesDatasetDoc, "revision" | "data">;

export interface SubwayTimetablePartDoc {
  _id: string;
  dataset: string;
  key: string;
  sha256: string;
  data: Timetable;
  savedAt: Date;
  savedBy: string;
}
