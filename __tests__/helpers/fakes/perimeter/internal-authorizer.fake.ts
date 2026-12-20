import type { InternalAuthorizer, InternalScopeName, PerimeterRequest } from "../../../../src/perimeter/perimeter.ports";
import type { PublicOf } from "../public-of";

export class FakeInternalAuthorizer implements PublicOf<InternalAuthorizer> {
  allowed = true;
  readonly calls: Array<{ scope: InternalScopeName; request: PerimeterRequest }> = [];

  authorize(scope: InternalScopeName, request: PerimeterRequest): Promise<boolean> {
    this.calls.push({ scope, request });
    return Promise.resolve(this.allowed);
  }
}
