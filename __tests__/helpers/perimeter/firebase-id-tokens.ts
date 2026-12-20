import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { LoopbackServers } from "../nest/loopback-servers";

// firebase-admin's token verifier fetches the ID-token signing keys from this URL over node:https.
const KEY_HOST = "www.googleapis.com";
const KEY_PATH = "/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const KEY_ID = "test-signing-key";

export interface IdTokenClaims {
  projectId: string;
  uid: string;
  signInProvider: string;
  email?: string;
  emailVerified?: boolean;
}

export interface SignOptions {
  key?: KeyObject;
  isExpired?: boolean;
}

export class LocalFirebaseSigningKey {
  private readonly servers = new LoopbackServers();
  private readonly keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  private redirect: jest.SpyInstance | undefined;
  // A 503 from the key endpoint fails the same way, after firebase-admin retries it for about 7 s.
  isKeyEndpointDown = false;

  async start(): Promise<void> {
    const publicKey = this.keyPair.publicKey.export({ type: "spki", format: "pem" });
    // firebase-admin caches the keys per app for max-age.
    const server = await this.servers.serve((_req, res) => {
      if (this.isKeyEndpointDown) {
        res.writeHead(500).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json", "cache-control": "max-age=0" });
      res.end(JSON.stringify({ [KEY_ID]: publicKey }));
    });
    const { port } = server.address() as AddressInfo;
    const realRequest = https.request.bind(https) as (...args: unknown[]) => http.ClientRequest;
    this.redirect = jest.spyOn(https, "request").mockImplementation(((...args: unknown[]) => {
      const [options, callback] = args as [http.RequestOptions, (res: http.IncomingMessage) => void];
      if (options.hostname !== KEY_HOST || options.path !== KEY_PATH) return realRequest(...args);
      return http.request({ host: "127.0.0.1", port, path: options.path, method: options.method, headers: options.headers }, callback);
    }) as unknown as typeof https.request);
  }

  async stop(): Promise<void> {
    this.redirect?.mockRestore();
    this.redirect = undefined;
    await this.servers.closeAll();
  }

  sign(claims: IdTokenClaims, { key = this.keyPair.privateKey, isExpired = false }: SignOptions = {}): string {
    // firebase-admin checks iat and exp against its own clock, which a test cannot fix.
    const issuedAtSeconds = Math.floor(Date.now() / 1000) - (isExpired ? 7200 : 0);
    const header = encode({ alg: "RS256", kid: KEY_ID, typ: "JWT" });
    const payload = encode({
      iss: `https://securetoken.google.com/${claims.projectId}`,
      aud: claims.projectId,
      sub: claims.uid,
      user_id: claims.uid,
      iat: issuedAtSeconds,
      auth_time: issuedAtSeconds,
      exp: issuedAtSeconds + 3600,
      ...(claims.email === undefined ? {} : { email: claims.email, email_verified: claims.emailVerified ?? false }),
      firebase: { identities: {}, sign_in_provider: claims.signInProvider },
    });
    const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), key).toString("base64url");
    return `${header}.${payload}.${signature}`;
  }
}

export function strangerSigningKey(): KeyObject {
  return generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
}

function encode(part: object): string {
  return Buffer.from(JSON.stringify(part)).toString("base64url");
}
