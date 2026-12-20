import type { ModuleMetadata } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { bootstrapHttpApp } from "../../../src/http/http-app.bootstrap";
import { RAW_BODY_ROUTE_PATHS } from "../../../src/miniapps/notifications/miniapps-notifications.constants";
import { PerimeterModule } from "../../../src/perimeter/perimeter.module";
import { toTestStub } from "../../../src/perimeter/perimeter-registry.rules";
import { AccessPolicy, OriginTrust, RateLimitPolicy } from "../../../src/perimeter/perimeter.ports";
import { FakeAccessPolicy } from "../fakes/perimeter/access-policy.fake";
import { FakeRateLimitPolicy } from "../fakes/perimeter/rate-limit-policy.fake";

export const COLD_APP_TEST_TIMEOUT_MS = 15_000;

export interface OverrideSpec {
  provide: unknown;
  useValue: unknown;
}

export interface TestAppOptions {
  imports: NonNullable<ModuleMetadata["imports"]>;
  overrides?: readonly OverrideSpec[];
  role?: "api" | "poller" | "combined";
}

class UnfakedOriginTrust extends OriginTrust {
  readonly askedOrigins: string[] = [];
  private readonly stub = toTestStub("originTrust");

  isCorsOrigin(origin: string): boolean {
    this.askedOrigins.push(origin);
    return this.stub.isCorsOrigin(origin);
  }
}

export async function buildTestApp({ imports, overrides = [], role }: TestAppOptions): Promise<NestExpressApplication> {
  const restoreRole = role === undefined ? () => undefined : setRole(role);

  const builder = Test.createTestingModule({ imports: [PerimeterModule, ...imports] });
  for (const o of overrides) {
    builder.overrideProvider(o.provide as never).useValue(o.useValue);
  }
  const unfakedOriginTrust = overrides.some((o) => o.provide === OriginTrust) ? undefined : new UnfakedOriginTrust();
  if (unfakedOriginTrust) builder.overrideProvider(OriginTrust).useValue(unfakedOriginTrust);
  if (!overrides.some((o) => o.provide === RateLimitPolicy)) builder.overrideProvider(RateLimitPolicy).useValue(new FakeRateLimitPolicy());
  if (!overrides.some((o) => o.provide === AccessPolicy)) builder.overrideProvider(AccessPolicy).useValue(new FakeAccessPolicy());
  const moduleRef = await builder.compile();

  const app = await bootstrapHttpApp(
    (adapter, options) => moduleRef.createNestApplication<NestExpressApplication>(adapter, options),
    RAW_BODY_ROUTE_PATHS,
  );
  const close = app.close.bind(app);
  app.close = async (): Promise<void> => {
    try {
      await close();
    } finally {
      restoreRole();
    }
    if (unfakedOriginTrust && unfakedOriginTrust.askedOrigins.length > 0) {
      const asked = unfakedOriginTrust.askedOrigins.join(", ");
      throw new Error(`ORIGIN_TRUST was asked about ${asked} with no fake, so CORS refused it silently: pass FakeOriginTrust in buildTestApp's overrides`);
    }
  };

  await app.listen(0, "127.0.0.1");
  return app;
}

function setRole(role: string): () => void {
  const previous = process.env.ROLE;
  process.env.ROLE = role;
  return () => {
    if (previous === undefined) delete process.env.ROLE;
    else process.env.ROLE = previous;
  };
}
