/**
 * The binding of REQUEST_AUTHENTICATOR (ADR 0023, D1): a middleware, not a guard, so the principal is on the request
 * before a limiter keys on it. A rejected credential answers 401 AUTH_INVALID and never reaches the next handler, so
 * the limiter does not count it; a user or an anonymous caller goes on with its principal set. The access-line fields
 * an authentication carries are set on the request first, on every path, and never become part of the principal.
 */
import type { Request, Response } from "express";
import { FakeRequestAuthenticator } from "../../__tests__/helpers/fakes/perimeter/request-authenticator.fake";
import { asReal } from "../../__tests__/helpers/fakes/public-of";
import type { RequestAuthenticator } from "../perimeter/perimeter.ports";
import { RequestAuthenticationMiddleware } from "./request-authentication.middleware";

interface ResStub {
  statusCode: number | undefined;
  body: unknown;
  headers: Record<string, string>;
}

function makeReq(headers: Record<string, string> = {}): Request {
  return { method: "GET", originalUrl: "/notices/tabs?x=1", ip: "203.0.113.7", get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
}

function makeRes(): ResStub & Response {
  const stub: ResStub = { statusCode: undefined, body: undefined, headers: {} };
  const res = {
    ...stub,
    setHeader(name: string, value: string) {
      res.headers[name] = value;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res as unknown as ResStub & Response;
}

function middlewareOver(authenticator: FakeRequestAuthenticator): RequestAuthenticationMiddleware {
  return new RequestAuthenticationMiddleware(asReal<RequestAuthenticator>(authenticator));
}

describe("RequestAuthenticationMiddleware.use", () => {
  it("asks the authenticator with the request as received", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();

    // Act
    await middlewareOver(authenticator).use(makeReq({ authorization: "Bearer t" }), makeRes(), jest.fn());

    // Assert
    expect(authenticator.requests.map((r) => [r.method, r.target, r.ip, r.header("Authorization")])).toEqual([["GET", "/notices/tabs?x=1", "203.0.113.7", "Bearer t"]]);
  });

  it("sets the user principal and goes on", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();
    authenticator.answer = () => ({ kind: "user", uid: "alice", signInProvider: "anonymous", emailDomain: null });
    const req = makeReq({ authorization: "Bearer t" });
    const next = jest.fn();

    // Act
    await middlewareOver(authenticator).use(req, makeRes(), next);

    // Assert
    expect(req.principal).toEqual({ kind: "user", uid: "alice", signInProvider: "anonymous", emailDomain: null });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("sets the anonymous principal and goes on", async () => {
    // Arrange
    const req = makeReq();
    const next = jest.fn();

    // Act
    await middlewareOver(new FakeRequestAuthenticator()).use(req, makeRes(), next);

    // Assert
    expect(req.principal).toEqual({ kind: "anonymous" });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("answers a rejected credential 401 AUTH_INVALID with its response time, and does not go on", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();
    authenticator.answer = () => ({ kind: "rejected" });
    const req = makeReq({ authorization: "Bearer bad" });
    const res = makeRes();
    const next = jest.fn();

    // Act
    await middlewareOver(authenticator).use(req, res, next);

    // Assert
    expect(res.statusCode).toBe(401);
    expect(res.body).toEqual({ error: { code: "AUTH_INVALID", message: "Invalid auth token" } });
    expect(res.headers["X-Response-Time"]).toMatch(/ms$/);
    expect(next).not.toHaveBeenCalled();
    expect(req.principal).toBeUndefined();
  });

  it("sets the access-line fields on the request before it answers a rejected credential", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();
    authenticator.answer = () => ({ kind: "rejected", accessLogFields: { sample_kind: "denied" } });
    const req = makeReq({ authorization: "Bearer bad" });
    const res = makeRes();
    let fieldsWhenAnswered: unknown;
    const answer = res.json.bind(res);
    res.json = (payload: unknown) => {
      fieldsWhenAnswered = req.accessLogFields;
      return answer(payload);
    };

    // Act
    await middlewareOver(authenticator).use(req, res, jest.fn());

    // Assert
    expect(res.statusCode).toBe(401);
    expect(fieldsWhenAnswered).toEqual({ sample_kind: "denied" });
  });

  it("sets the access-line fields on the request before it goes on", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();
    authenticator.answer = () => ({ kind: "user", uid: "alice", signInProvider: "anonymous", emailDomain: null, accessLogFields: { sample_kind: "member", sample_ref: "r-1" } });
    const req = makeReq({ authorization: "Bearer t" });
    let fieldsWhenCalled: unknown;
    const next = jest.fn(() => {
      fieldsWhenCalled = req.accessLogFields;
    });

    // Act
    await middlewareOver(authenticator).use(req, makeRes(), next);

    // Assert
    expect(next).toHaveBeenCalledTimes(1);
    expect(fieldsWhenCalled).toEqual({ sample_kind: "member", sample_ref: "r-1" });
  });

  it("keeps the access-line fields out of the principal", async () => {
    // Arrange
    const authenticator = new FakeRequestAuthenticator();
    authenticator.answer = () => ({ kind: "user", uid: "alice", signInProvider: "anonymous", emailDomain: null, accessLogFields: { sample_kind: "member" } });
    const req = makeReq({ authorization: "Bearer t" });

    // Act
    await middlewareOver(authenticator).use(req, makeRes(), jest.fn());

    // Assert
    expect(req.principal).toStrictEqual({ kind: "user", uid: "alice", signInProvider: "anonymous", emailDomain: null });
  });

  it("leaves the access-line fields unset when the authentication carries none", async () => {
    // Arrange
    const req = makeReq();

    // Act
    await middlewareOver(new FakeRequestAuthenticator()).use(req, makeRes(), jest.fn());

    // Assert
    expect(req.accessLogFields).toBeUndefined();
  });
});
