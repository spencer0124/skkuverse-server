import type { OriginTrust, PerimeterDeps } from "../../../src/perimeter/perimeter.ports";
import { itConstructsLikeThePoller, perimeterTestDeps } from "./perimeter-deps";

export function describeOriginTrustContract(make: (deps: PerimeterDeps) => OriginTrust): void {
  describe("the ORIGIN_TRUST contract", () => {
    itConstructsLikeThePoller(make);

    it.each(["null", "https://attacker.example", "http://192.0.2.10:5173", ""])("does not trust %j", (origin) => {
      // Act & Assert
      expect(make(perimeterTestDeps()).isCorsOrigin(origin)).toBe(false);
    });
  });
}
