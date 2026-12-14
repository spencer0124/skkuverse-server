/**
 * AccessRouteGuard.canActivate: it asks ACCESS_POLICY for the class the handler declares, with the request's
 * principal, and renders a refusal as the public 401 or 403. A handler taking the guard without a class, or a request
 * reaching it without a principal, is a wiring bug, so it throws instead of answering anyone.
 */
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { FakeAccessPolicy } from "../../__tests__/helpers/fakes/perimeter/access-policy.fake";
import { asReal } from "../../__tests__/helpers/fakes/public-of";
import type { Principal } from "../perimeter/perimeter.ports";
import { AccessRoute } from "./access-route.decorator";
import { AccessRouteGuard } from "./access-route.guard";
import { AppError } from "./app.error";

class Handlers {
  @AccessRoute("notices-item")
  declared(): void {}

  undeclared(): void {}
}

const USER: Principal = { kind: "user", uid: "u-1", signInProvider: "google.com", emailDomain: "example.edu" };

function contextOf(handler: () => void, principal: Principal | undefined): ExecutionContext {
  const req = { method: "GET", originalUrl: "/notices/a/1", ip: "203.0.113.7", get: () => undefined, principal } as unknown as Request;
  return {
    getHandler: () => handler,
    getClass: () => Handlers,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

describe("AccessRouteGuard.canActivate", () => {
  it("allows a request the policy allows, asking for the declared class with the request's principal", () => {
    // Arrange
    const policy = new FakeAccessPolicy();
    const guard = new AccessRouteGuard(new Reflector(), asReal(policy));

    // Act
    const allowed = guard.canActivate(contextOf(Handlers.prototype.declared, USER));

    // Assert
    expect(allowed).toBe(true);
    expect(policy.calls).toEqual([{ accessClass: "notices-item", principal: USER, request: expect.objectContaining({ method: "GET", target: "/notices/a/1" }) }]);
  });

  it.each([
    ["unauthenticated", 401, "UNAUTHORIZED"],
    ["forbidden", 403, "FORBIDDEN"],
  ] as const)("throws a %s refusal as %i %s", (reason, httpStatus, code) => {
    // Arrange
    const policy = new FakeAccessPolicy();
    policy.decision = { allowed: false, reason };
    const guard = new AccessRouteGuard(new Reflector(), asReal(policy));

    // Act
    const refuse = () => guard.canActivate(contextOf(Handlers.prototype.declared, { kind: "anonymous" }));

    // Assert
    expect(refuse).toThrow(expect.objectContaining({ code, httpStatus }));
    expect(refuse).toThrow(AppError);
  });

  it("throws, asking the policy nothing, for a handler that takes the guard without @AccessRoute", () => {
    // Arrange
    const policy = new FakeAccessPolicy();
    const guard = new AccessRouteGuard(new Reflector(), asReal(policy));

    // Act
    const check = () => guard.canActivate(contextOf(Handlers.prototype.undeclared, USER));

    // Assert
    expect(check).toThrow(/takes AccessRouteGuard without @AccessRoute/);
    expect(policy.calls).toEqual([]);
  });

  it("throws, asking the policy nothing, for a request that reached the guard with no principal", () => {
    // Arrange
    const policy = new FakeAccessPolicy();
    const guard = new AccessRouteGuard(new Reflector(), asReal(policy));

    // Act
    const check = () => guard.canActivate(contextOf(Handlers.prototype.declared, undefined));

    // Assert
    expect(check).toThrow(/without a principal/);
    expect(policy.calls).toEqual([]);
  });
});
