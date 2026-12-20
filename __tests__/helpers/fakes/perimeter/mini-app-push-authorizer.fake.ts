import type { MiniAppPushAuthorizer, PushAuthorization, PushCall } from "../../../../src/perimeter/perimeter.ports";
import type { PublicOf } from "../public-of";

export class FakeMiniAppPushAuthorizer implements PublicOf<MiniAppPushAuthorizer> {
  authorization: PushAuthorization = { allowed: true, keyId: null };
  readonly calls: PushCall[] = [];

  authorize(call: PushCall): Promise<PushAuthorization> {
    this.calls.push(call);
    return Promise.resolve(this.authorization);
  }
}
