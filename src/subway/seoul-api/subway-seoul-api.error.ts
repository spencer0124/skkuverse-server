// The API key sits in the request path and an AxiosError carries that URL in its config and request, so the original
// error is never wrapped.
export class SubwaySeoulApiError extends Error {
  readonly source = "seoul-subway-api";

  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(`seoul-subway-api: ${message}`);
    this.name = "SubwaySeoulApiError";
  }
}
