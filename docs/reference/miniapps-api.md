---
title: Mini-App Signed Calls
type: reference
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# Mini-App Signed Calls

> How a mini app's own backend signs a push send and a history read. Nothing else in this repository states the signing protocol, which a mini app's developer implements from this page. The request and response bodies are the `.wire` types in `src/miniapps/notifications/miniapps-notifications.wire.ts`; how to register a key is [register-a-miniapp.md](../how-to/register-a-miniapp.md), "Register a signing key".

## Signed calls

A mini app's own backend sends and reads its history on public routes, signing each call with an
Ed25519 key whose public half is registered in its registry entry. The server stores only public keys.

| Route | Scope |
| --- | --- |
| `POST /miniapps/:id/notifications` | `push.send` |
| `GET /miniapps/:id/notifications/history` | `push.history` |

History is not `GET /miniapps/:id/notifications`: that path is the public feed, which takes no
signature and answers `Cache-Control: private, max-age=3`.

### Headers

Every call carries these headers:

| Header | Value |
| --- | --- |
| `X-Skkuverse-Key-Id` | The `keyId` of the registered key that signed |
| `X-Skkuverse-Timestamp` | The current time in whole Unix seconds, as 1 to 12 decimal digits with no leading zero |
| `X-Skkuverse-Signature` | The Ed25519 signature of the string to sign, base64url without padding (86 characters) |
| `Idempotency-Key` | Required on `POST`: 1 to 128 characters of `A-Z`, `a-z`, `0-9`, `_` and `-`. Not sent on `GET` |

### The string to sign

The string to sign is UTF-8 text of six fields joined by `:`:

```text
v1:{timestamp}:{method}:{target}:{idempotency key}:{body sha256}
```

- `timestamp`: the value of `X-Skkuverse-Timestamp`, exactly as sent.
- `method`: `POST` or `GET`, upper case.
- `target`: the request target exactly as sent: the path, then `?` and the query string when the URL has
  one, with no normalization. The query is signed so that a parameter cannot be changed in flight.
  Send the path exactly as listed above: lower case, no trailing slash. Any other spelling arrives
  without its raw body and is refused.
- `idempotency key`: the `Idempotency-Key` value; empty on `GET`. Its format holds no `:`.
- `body sha256`: the lowercase hex SHA-256 of the body bytes exactly as sent. A `GET` has no body, so
  it is the hash of zero bytes, `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

A `GET` history call therefore signs `v1:{timestamp}:GET:/miniapps/<id>/notifications/history::e3b0…b855`.
Because the idempotency key is signed, a captured send cannot be replayed under a new key, and a
replay under its own key answers the stored outcome without sending again.

### Refusals

The server refuses, in this order:

| Status | Code | When |
| --- | --- | --- |
| `401` | `UNAUTHORIZED` | A header is missing or malformed; the timestamp is more than 300 seconds from the server's clock; the key id is not registered to the path's `:id` (another mini app's key included, and any key for an unregistered `:id`, so `401` comes before `404`); the signature does not verify; the body was sent with a `Content-Encoding` |
| `403` | `FORBIDDEN` | The signature verifies, but the mini app's `status` is not `active`, or its `scopes` lack the route's scope |
| `404` | `MINIAPP_NOT_FOUND` | Only after a call is authenticated |
| `400` | `INVALID_IDEMPOTENCY_KEY` | A signed send without `Idempotency-Key`, or one in the wrong format |

These routes take no `X-Internal-Token`: a call with no signature is `401`, whatever token it carries.
No route under `/internal/miniapps` exists ([ADR 0020](../decisions/0020-miniapp-push-link-policy.md), D6).

### Signing in Node

With nothing but `node:crypto`:

```js
import crypto from "node:crypto";

// privateKeyPem: the PKCS#8 PEM the key-issuing tool wrote; keyId: the keyId it printed.
export async function sendPush({ miniAppId, keyId, privateKeyPem, notification, idempotencyKey }) {
  const target = `/miniapps/${miniAppId}/notifications`;
  const body = JSON.stringify(notification);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodySha256 = crypto.createHash("sha256").update(body, "utf8").digest("hex");
  const stringToSign = `v1:${timestamp}:POST:${target}:${idempotencyKey}:${bodySha256}`;
  const signature = crypto.sign(null, Buffer.from(stringToSign, "utf8"), crypto.createPrivateKey(privateKeyPem)).toString("base64url");
  return fetch(`https://api.skkuverse.com${target}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
      "X-Skkuverse-Key-Id": keyId,
      "X-Skkuverse-Timestamp": timestamp,
      "X-Skkuverse-Signature": signature,
    },
    body,
  });
}
```

Send the same `body` string you hashed: a client that serializes the object again may produce other
bytes. Keep the `Idempotency-Key` of a send you retry, so a retry after a timeout answers the first
send's outcome instead of pushing twice.

#### Known-answer vector

Check a signer against this vector before it calls the server. The key is the published test key of
[RFC 8032](https://www.rfc-editor.org/rfc/rfc8032#section-7.1) section 7.1, TEST 1 (secret
`9d61b19d…7f60`, public `d75a9801…511a`), so never register it. Ed25519 signatures are deterministic:
the same key and string give the same `signature`. The server's tests read this block.

```json
{
  "privateKeyPem": "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g\n-----END PRIVATE KEY-----\n",
  "publicKey": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
  "keyId": "21fe31dfa154a261",
  "method": "POST",
  "target": "/miniapps/example/notifications",
  "timestamp": "1761451200",
  "idempotencyKey": "send-0001",
  "body": "{\"title_ko\":\"test\",\"body_ko\":\"hello\"}",
  "stringToSign": "v1:1761451200:POST:/miniapps/example/notifications:send-0001:a0ee18224314140664804d4d8e896ce7e34dd1a10e42192a89dfe35037ff4540",
  "signature": "Elb1RB3MM5W2Wb_5Hd_UmdXNHqYW95uXkXTD76ZUM_TRjF-uSobVutN8h1oBhkQ-q1NKcY_6XpTWTjN01qINDQ"
}
```
