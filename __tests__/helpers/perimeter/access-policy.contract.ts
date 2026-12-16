/**
 * ACCESS_POLICY (ADR 0023, D7): a decision is an allowance or a refusal with one of the two public reasons, never a
 * throw, for every class and every principal the authenticator can hand over, so the guard answers 401 or 403 instead
 * of 500. Which principal a class admits is policy, tested beside the implementation that holds it.
 */
import { ACCESS_CLASSES, type AccessPolicy, type PerimeterDeps, type Principal } from "../../../src/perimeter/perimeter.ports";
import { itConstructsLikeThePoller, perimeterRequest, perimeterTestDeps } from "./perimeter-deps";

const PRINCIPALS: ReadonlyArray<readonly [string, Principal]> = [
  ["an anonymous caller", { kind: "anonymous" }],
  ["a user with no verified email", { kind: "user", uid: "u-1", signInProvider: "anonymous", emailDomain: null }],
  ["a user with a verified email domain", { kind: "user", uid: "u-2", signInProvider: "google.com", emailDomain: "example.edu" }],
  ["a user of another provider with an email domain", { kind: "user", uid: "u-3", signInProvider: "password", emailDomain: "example.com" }],
  ["a user whose uid is empty", { kind: "user", uid: "", signInProvider: "", emailDomain: null }],
  ["one of our services", { kind: "service", serviceId: "a-service" }],
];

const WELL_FORMED = [{ allowed: true }, { allowed: false, reason: "unauthenticated" }, { allowed: false, reason: "forbidden" }];

export function describeAccessPolicyContract(make: (deps: PerimeterDeps) => AccessPolicy): void {
  describe("the ACCESS_POLICY contract", () => {
    itConstructsLikeThePoller(make);

    describe.each(ACCESS_CLASSES)("for %s", (accessClass) => {
      it.each(PRINCIPALS)("answers %s with a well-formed decision, without throwing", (_label, principal) => {
        // Act
        const decision = make(perimeterTestDeps()).decide(accessClass, principal, perimeterRequest({ target: "/v2/notices?limit=1" }));

        // Assert
        expect(WELL_FORMED).toContainEqual(decision);
      });
    });
  });
}
