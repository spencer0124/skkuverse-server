export class MapLayerSetsUnavailableError extends Error {
  constructor() {
    super("The map layer sets are unavailable");
    this.name = "MapLayerSetsUnavailableError";
  }
}

export class MapLayerSetsReadError extends Error {
  constructor(cause: unknown) {
    super(`The map layer sets dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "MapLayerSetsReadError";
  }
}
