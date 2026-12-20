import type { ActivationDoc, LiveActivation, MapPlaceDoc, OverlayPlaceDoc, SheetPlaceDoc } from "../../../../src/map/map.document";
import { OVERLAY_PLACE_FIELDS, SHEET_PLACE_FIELDS } from "../../../../src/map/map.query";
import type { MapRepository } from "../../../../src/map/map.repository";
import { liveActivation, overlayPlaceDoc, sheetPlaceDoc } from "../../../../src/map/map.schema";
import type { PublicOf } from "../public-of";

const isOpenAt = (a: ActivationDoc, now: Date): boolean =>
  a.enabled && (a.activeFrom == null || a.activeFrom <= now) && (a.activeUntil == null || a.activeUntil > now);

// Mongo sorts null below every date, so a descending sort puts an unbounded start last.
const byNewestStart = (a: ActivationDoc, b: ActivationDoc): number =>
  (b.activeFrom?.getTime() ?? -Infinity) - (a.activeFrom?.getTime() ?? -Infinity) || a._id.localeCompare(b._id);

const OVERLAY_FIELDS = Object.keys(OVERLAY_PLACE_FIELDS);
const SHEET_FIELDS = Object.keys(SHEET_PLACE_FIELDS);

const projected = (doc: MapPlaceDoc, fields: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(fields.filter((f) => Object.hasOwn(doc, f)).map((f) => [f, (doc as unknown as Record<string, unknown>)[f]]));

export class FakeMapRepository implements PublicOf<MapRepository> {
  activations: ActivationDoc[] = [];
  places: MapPlaceDoc[] = [];
  failWith: Error | null = null;

  async onModuleInit(): Promise<void> {}

  async findActiveActivation(now: Date): Promise<LiveActivation | null> {
    if (this.failWith) throw this.failWith;
    const activation = [...this.activations].filter((a) => isOpenAt(a, now)).sort(byNewestStart)[0];
    if (!activation) return null;
    const parsed = liveActivation.safeParse({ _id: activation._id, activeUntil: activation.activeUntil });
    return parsed.success ? parsed.data : null;
  }

  async listPlacesByLayerSetId(layerSetId: string): Promise<OverlayPlaceDoc[]> {
    if (this.failWith) throw this.failWith;
    return this.places
      .filter((p) => p.layerSetId === layerSetId)
      .flatMap((p) => {
        const parsed = overlayPlaceDoc.safeParse(projected(p, OVERLAY_FIELDS));
        return parsed.success ? [parsed.data] : [];
      });
  }

  async listPlacesWithDetailByLayerSetId(layerSetId: string): Promise<SheetPlaceDoc[]> {
    if (this.failWith) throw this.failWith;
    return this.places
      .filter((p) => p.layerSetId === layerSetId && p.detail != null)
      .flatMap((p) => {
        const parsed = sheetPlaceDoc.safeParse(projected(p, SHEET_FIELDS));
        return parsed.success ? [parsed.data] : [];
      });
  }
}
