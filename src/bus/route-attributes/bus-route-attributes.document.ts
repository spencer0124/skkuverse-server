import type { JongroRouteAttributesData } from "./bus-route-attributes.types";

export interface JongroRouteAttributesDatasetDoc {
  _id: string;
  revision: number;
  data: JongroRouteAttributesData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredRouteAttributes = Pick<JongroRouteAttributesDatasetDoc, "revision" | "data">;
