import type { UpstreamFailure } from "./types";

export class UpstreamError extends Error {
  readonly headerCd?: string;
  readonly headerMsg?: string;
  readonly failure?: UpstreamFailure;

  constructor(
    message: string,
    readonly upstream: string,
    answered: { headerCd?: string; headerMsg?: string; failure?: UpstreamFailure } = {},
  ) {
    super(message);
    this.name = "UpstreamError";
    this.headerCd = answered.headerCd;
    this.headerMsg = answered.headerMsg;
    this.failure = answered.failure;
  }
}
