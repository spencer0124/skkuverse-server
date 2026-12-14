import { applyDecorators, SetMetadata, UseGuards } from "@nestjs/common";
import type { AccessClass } from "../perimeter/perimeter.ports";
import { ACCESS_ROUTE_METADATA, AccessRouteGuard } from "./access-route.guard";

export const AccessRoute = (accessClass: AccessClass): MethodDecorator =>
  applyDecorators(SetMetadata(ACCESS_ROUTE_METADATA, accessClass), UseGuards(AccessRouteGuard));
