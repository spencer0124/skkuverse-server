import type { JongroRouteAttributes } from "../bus.types";

export interface JongroRouteAttributesData {
  routes: Record<string, JongroRouteAttributes>;
}

export interface RouteAttributesIssue {
  path: Array<string | number>;
  message: string;
}

export interface RouteAttributesSnapshot {
  revision: number;
  attributesOf(routeId: string): JongroRouteAttributes | undefined;
}
