import type { Request } from "express";
import type { PerimeterRequest } from "../perimeter/perimeter.ports";

export function toPerimeterRequest(req: Request): PerimeterRequest {
  return { method: req.method, target: req.originalUrl, ip: req.ip, header: (name) => req.get(name) };
}
