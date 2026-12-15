/**
 * REQUEST_AUTHENTICATOR (ADR 0023, D7): a request with no bearer credential is anonymous, and a bearer
 * credential that does not verify is rejected, never anonymous, so the binding answers it 401. An authentication
 * may carry fields for the request's access line: each value is a string, and none holds any part of the credential.
 */
import type { PerimeterDeps, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { itConstructsLikeThePoller, perimeterRequest, perimeterTestDeps, type RequestInit } from "./perimeter-deps";

// WHY: plain words, so a secret scanner does not read the sample credential as a real one.
const CREDENTIAL = "not-a-real-credential-for-the-contract";
const CREDENTIAL_PART_LENGTH = 6;

function partsOf(credential: string): string[] {
  return Array.from({ length: credential.length - CREDENTIAL_PART_LENGTH + 1 }, (_, from) => credential.slice(from, from + CREDENTIAL_PART_LENGTH));
}

export function describeRequestAuthenticatorContract(make: (deps: PerimeterDeps) => RequestAuthenticator): void {
  async function authenticate(init?: RequestInit) {
    const { accessLogFields, ...authentication } = await make(perimeterTestDeps()).authenticate(perimeterRequest(init));
    return { authentication, accessLogFields };
  }

  describe("the REQUEST_AUTHENTICATOR contract", () => {
    itConstructsLikeThePoller(make);

    it("treats a request without an Authorization header as anonymous", async () => {
      // Act
      const { authentication } = await authenticate();

      // Assert
      expect(authentication).toEqual({ kind: "anonymous" });
    });

    it("treats an Authorization header that is no bearer credential as anonymous", async () => {
      // Act
      const { authentication } = await authenticate({ headers: { Authorization: "Basic dXNlcjpwYXNz" } });

      // Assert
      expect(authentication).toEqual({ kind: "anonymous" });
    });

    it.each(["Bearer not-a-token", "Bearer "])("rejects the bearer credential %j, which does not verify", async (authorization) => {
      // Act
      const { authentication } = await authenticate({ headers: { Authorization: authorization } });

      // Assert
      expect(authentication).toEqual({ kind: "rejected" });
    });

    it.each([
      ["no Authorization header", {}],
      ["a header that is no bearer credential", { Authorization: `Basic ${CREDENTIAL}` }],
      ["a bearer credential that does not verify", { Authorization: `Bearer ${CREDENTIAL}` }],
    ])("gives access log fields of strings that hold no part of the credential, for %s", async (_case, headers) => {
      // Act
      const { accessLogFields } = await authenticate({ headers });

      // Assert
      const values = Object.values(accessLogFields ?? {});
      expect(values.every((value) => typeof value === "string")).toBe(true);
      for (const part of partsOf(CREDENTIAL)) expect(values.filter((value) => value.includes(part))).toEqual([]);
    });
  });
}
