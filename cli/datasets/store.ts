import type { Document } from "mongodb";

export const DATASETS = "datasets";
const DUPLICATE_KEY = 11000;

export interface DatasetDocument extends Document {
  _id: string;
  revision: number;
  data: unknown;
  updatedAt: Date;
  updatedBy: string;
}

export const isDuplicateKey = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === DUPLICATE_KEY;
