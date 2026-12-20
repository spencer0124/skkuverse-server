import type { MiniAppTarget } from "./miniapp-target.types";
import { isRootRelativePath } from "./link-target.util";

const TARGET_RE = /^([a-z0-9-]+)(\/.*)?$/;

export function parseMiniAppTarget(value: unknown): MiniAppTarget | null {
  if (typeof value !== "string") return null;
  const match = TARGET_RE.exec(value);
  const id = match?.[1];
  if (id === undefined) return null;
  const path = match?.[2];
  if (path === undefined) return { id };
  return isRootRelativePath(path) ? { id, path } : null;
}
