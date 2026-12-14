import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { RequestAuthenticator, type Authentication, type PerimeterDeps, type PerimeterRequest } from "../perimeter.ports";
import { announceLocalDev } from "./local-dev-banner";

function createVerifier(projectId: string) {
  const app = initializeApp({ projectId }, "perimeter-local-dev");
  return (idToken: string) => getAuth(app).verifyIdToken(idToken);
}

// WHY: a named app of its own, made on first use, so constructing touches no Firebase state and the default app
// another module initializes is never reused or replaced.
let verifyLocalDevToken: ReturnType<typeof createVerifier> | undefined;

function verifiedEmailDomain({ email, email_verified: isVerified }: { email?: string; email_verified?: boolean }): string | null {
  if (isVerified !== true || email === undefined) return null;
  const at = email.lastIndexOf("@");
  const domain = email.slice(at + 1).toLowerCase();
  return at < 0 || domain === "" ? null : domain;
}

export class LocalDevRequestAuthenticator extends RequestAuthenticator {
  constructor(private readonly deps: PerimeterDeps) {
    super();
    announceLocalDev(deps, "requestAuthenticator");
  }

  async authenticate(request: PerimeterRequest): Promise<Authentication> {
    const authorization = request.header("authorization");
    if (!authorization?.startsWith("Bearer ")) return { kind: "anonymous" };
    verifyLocalDevToken ??= createVerifier(this.deps.firebaseProjectId);
    try {
      const decoded = await verifyLocalDevToken(authorization.slice("Bearer ".length));
      return { kind: "user", uid: decoded.uid, signInProvider: decoded.firebase.sign_in_provider, emailDomain: verifiedEmailDomain(decoded) };
    } catch {
      return { kind: "rejected" };
    }
  }
}
