export class SubwaySeoulTrainmapError extends Error {
  readonly source = "seoul-trainmap";

  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(`seoul-trainmap: ${message}`);
    this.name = "SubwaySeoulTrainmapError";
  }
}
