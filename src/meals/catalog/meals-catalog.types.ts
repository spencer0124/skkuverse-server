import type { ConspaceCd } from "../../building/building.types";
import type { CafeteriaList } from "./meals-catalog.wire";

export interface CafeteriaCatalog extends CafeteriaList {
  cafeterias: Array<CafeteriaList["cafeterias"][number] & { id: ConspaceCd }>;
}
