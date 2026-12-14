import type { AccessClass, AccessDecision, AccessPolicy, PerimeterRequest, Principal } from "../../../../src/perimeter/perimeter.ports";
import type { PublicOf } from "../public-of";

/** Answers every call with `decision`, allowed until a test sets it, and keeps the class, principal and request of each call. */
export class FakeAccessPolicy implements PublicOf<AccessPolicy> {
  decision: AccessDecision = { allowed: true };
  readonly calls: Array<{ accessClass: AccessClass; principal: Principal; request: PerimeterRequest }> = [];

  decide(accessClass: AccessClass, principal: Principal, request: PerimeterRequest): AccessDecision {
    this.calls.push({ accessClass, principal, request });
    return this.decision;
  }
}
