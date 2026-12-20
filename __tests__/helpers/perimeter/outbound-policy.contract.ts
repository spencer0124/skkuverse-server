import { OUTBOUND_PURPOSES, type OutboundPolicy, type PerimeterDeps } from "../../../src/perimeter/perimeter.ports";
import { itConstructsLikeThePoller, perimeterTestDeps } from "./perimeter-deps";

export function describeOutboundPolicyContract(make: (deps: PerimeterDeps) => OutboundPolicy): void {
  describe("the OUTBOUND_POLICY contract", () => {
    itConstructsLikeThePoller(make);

    it.each(OUTBOUND_PURPOSES)("refuses a URL that is no http or https URL for %s", (purpose) => {
      const policy = make(perimeterTestDeps());

      const allowed = ["file:///etc/passwd", "ftp://files.example/a.pdf", "not a url", "javascript:alert(1)"].map((url) => policy.allows(purpose, url));

      expect(allowed).toEqual([false, false, false, false]);
    });

    it.each(OUTBOUND_PURPOSES)("refuses a URL whose host is a non-public address for %s", (purpose) => {
      const policy = make(perimeterTestDeps());

      const allowed = ["http://127.0.0.1/a.pdf", "http://[::1]/a.pdf", "http://169.254.169.254/", "http://192.168.0.10/a.pdf"].map((url) => policy.allows(purpose, url));

      expect(allowed).toEqual([false, false, false, false]);
    });

    it.each(OUTBOUND_PURPOSES)("hands out a fresh request config object for %s on every call", (purpose) => {
      const policy = make(perimeterTestDeps());

      const first = policy.requestConfig(purpose);
      const second = policy.requestConfig(purpose);

      expect(typeof first).toBe("object");
      expect(second).not.toBe(first);
    });

    it("does not report an ordinary failure, or nothing, as a refusal", () => {
      const policy = make(perimeterTestDeps());

      expect([policy.isBlocked(new Error("socket hang up")), policy.isBlocked(undefined)]).toEqual([false, false]);
    });
  });
}
