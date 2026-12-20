import type { AxiosRequestConfig } from "axios";
import type { RequestHandler } from "express";
import type { Logger } from "pino";
import type { LinkActionType } from "../shared/link-action.wire";

export const PERIMETER_PORTS_VERSION = 5;

export const PERIMETER_MODES = ["overlay", "local-dev", "test"] as const;
export type PerimeterMode = (typeof PERIMETER_MODES)[number];

export interface PerimeterRequest {
  readonly method: string;
  readonly target: string;
  readonly ip: string | undefined;
  header(name: string): string | undefined;
}

export type Principal =
  | { readonly kind: "anonymous" }
  | { readonly kind: "user"; readonly uid: string; readonly signInProvider: string; readonly emailDomain: string | null }
  | { readonly kind: "service"; readonly serviceId: string };

export type Authentication = (Principal | { readonly kind: "rejected" }) & { readonly accessLogFields?: Readonly<Record<string, string>> };

export abstract class RequestAuthenticator {
  abstract authenticate(request: PerimeterRequest): Promise<Authentication>;
}

export const RATE_LIMIT_CLASSES = ["general", "notices"] as const;
export type RateLimitClass = (typeof RATE_LIMIT_CLASSES)[number];

export const RATE_LIMITED_BODY = { error: { code: "RATE_LIMIT", message: "Too many requests" } } as const;

export abstract class RateLimitPolicy {
  abstract handlerFor(limitClass: RateLimitClass): RequestHandler;
}

export const ACCESS_CLASSES = ["notices-list", "notices-item"] as const;
export type AccessClass = (typeof ACCESS_CLASSES)[number];

export type AccessDecision = { readonly allowed: true } | { readonly allowed: false; readonly reason: "unauthenticated" | "forbidden" };

export abstract class AccessPolicy {
  abstract decide(accessClass: AccessClass, principal: Principal, request: PerimeterRequest): AccessDecision;
}

export const INTERNAL_SCOPES = ["notices.dispatch", "subway.accuracy"] as const;
export type InternalScopeName = (typeof INTERNAL_SCOPES)[number];

export abstract class InternalAuthorizer {
  abstract authorize(scope: InternalScopeName, request: PerimeterRequest): Promise<boolean>;
}

export const PUSH_SCOPES = ["push.send", "push.history"] as const;
export type PushScope = (typeof PUSH_SCOPES)[number];

export const SENDER_STATUSES = ["pending", "active", "suspended"] as const;

export interface SenderCredentials {
  readonly status: (typeof SENDER_STATUSES)[number];
  readonly scopes: readonly PushScope[];
  readonly signingKeys: ReadonlyArray<{ readonly keyId: string; readonly publicKey: string }>;
}

export interface PushCall {
  readonly senderId: string;
  readonly scope: PushScope;
  readonly request: PerimeterRequest;
  readonly rawBody: Buffer | undefined;
  readonly credentials: SenderCredentials | null;
}

export function isVerifiableSignedBody({ request, rawBody }: PushCall): boolean {
  return request.header("content-encoding") === undefined && !(request.method === "POST" && rawBody === undefined);
}

export type PushAuthorization =
  | { readonly allowed: true; readonly keyId: string | null }
  | { readonly allowed: false; readonly reason: "unauthenticated" | "forbidden" };

export abstract class MiniAppPushAuthorizer {
  abstract authorize(call: PushCall): Promise<PushAuthorization>;
}

export type QuotaDecision = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

export abstract class MiniAppPushQuota {
  abstract take(senderId: string): Promise<QuotaDecision>;
}

export interface NotificationDraft {
  title_ko?: unknown;
  body_ko?: unknown;
  title_en?: unknown;
  body_en?: unknown;
  actionType?: unknown;
  actionValue?: unknown;
}

export interface NotificationContent {
  title_ko: string;
  body_ko: string;
  title_en: string | null;
  body_en: string | null;
  actionType?: LinkActionType;
  actionValue?: string;
}

export type DraftCheck = { problems: string[] } | { content: NotificationContent };

export interface PushContentScope {
  readonly senderId: string;
  readonly gameIds: readonly string[];
  isKnownMiniAppTarget(value: string): boolean;
}

export abstract class PushContentPolicy {
  abstract check(draft: NotificationDraft, scope: PushContentScope): Promise<DraftCheck>;
}

export abstract class OriginTrust {
  abstract isCorsOrigin(origin: string): boolean;
}

export const OUTBOUND_PURPOSES = ["notice-attachment"] as const;
export type OutboundPurpose = (typeof OUTBOUND_PURPOSES)[number];

export abstract class OutboundPolicy {
  abstract allows(purpose: OutboundPurpose, url: string): boolean;
  abstract requestConfig(purpose: OutboundPurpose): AxiosRequestConfig;
  abstract isBlocked(err: unknown): boolean;
}

export type AbuseSignal = {
  readonly kind: "auth.rejected" | "internal.rejected" | "push.refused" | "rate.limited";
  readonly request: PerimeterRequest;
  readonly principal?: Principal;
};

export abstract class AbuseSignals {
  abstract report(signal: AbuseSignal): void;
}

export interface PerimeterPorts {
  requestAuthenticator: RequestAuthenticator;
  rateLimitPolicy: RateLimitPolicy;
  accessPolicy: AccessPolicy;
  internalAuthorizer: InternalAuthorizer;
  miniAppPushAuthorizer: MiniAppPushAuthorizer;
  miniAppPushQuota: MiniAppPushQuota;
  pushContentPolicy: PushContentPolicy;
  originTrust: OriginTrust;
  outboundPolicy: OutboundPolicy;
  abuseSignals: AbuseSignals;
}

export type PortName = keyof PerimeterPorts;

type PortToken<P> = abstract new (...args: never[]) => P;

export const PORT_TOKENS: { readonly [K in PortName]: PortToken<PerimeterPorts[K]> } = {
  requestAuthenticator: RequestAuthenticator,
  rateLimitPolicy: RateLimitPolicy,
  accessPolicy: AccessPolicy,
  internalAuthorizer: InternalAuthorizer,
  miniAppPushAuthorizer: MiniAppPushAuthorizer,
  miniAppPushQuota: MiniAppPushQuota,
  pushContentPolicy: PushContentPolicy,
  originTrust: OriginTrust,
  outboundPolicy: OutboundPolicy,
  abuseSignals: AbuseSignals,
};

export const PORT_NAMES = Object.keys(PORT_TOKENS) as readonly PortName[];

export const PORT_LABELS: { readonly [K in PortName]: string } = {
  requestAuthenticator: "REQUEST_AUTHENTICATOR",
  rateLimitPolicy: "RATE_LIMIT_POLICY",
  accessPolicy: "ACCESS_POLICY",
  internalAuthorizer: "INTERNAL_AUTHORIZER",
  miniAppPushAuthorizer: "MINIAPP_PUSH_AUTHORIZER",
  miniAppPushQuota: "MINIAPP_PUSH_QUOTA",
  pushContentPolicy: "PUSH_CONTENT_POLICY",
  originTrust: "ORIGIN_TRUST",
  outboundPolicy: "OUTBOUND_POLICY",
  abuseSignals: "ABUSE_SIGNALS",
};

export interface PerimeterCounters {
  increment(key: string, windowSeconds: number): Promise<{ readonly count: number; release(): Promise<void> }>;
}

export const PERIMETER_SETTINGS_RE = /^PERIMETER_SETTINGS(_[A-Z]+)*$/;

export interface PerimeterDeps {
  readonly logger: Logger;
  readonly now: () => Date;
  readonly host: string | null;
  readonly firebaseProjectId: string;
  readonly settings: Readonly<Record<string, string>>;
  readonly counters: PerimeterCounters;
  internalToken(scope: InternalScopeName): string;
}

export type PerimeterClasses = { readonly [K in PortName]: new (deps: PerimeterDeps) => PerimeterPorts[K] };

export interface PerimeterOverlay {
  readonly portsVersion: number;
  readonly classes: PerimeterClasses;
  settingsErrors(settings: PerimeterDeps["settings"]): string[];
}
