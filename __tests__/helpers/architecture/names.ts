export const ROLES = new Set([
  "module",
  "controller",
  "service",
  "repository",
  "client",
  "poller",
  "rules",
  "mapper",
  "query",
  "config",
  "schema",
  "wire",
  "ports",
  "types",
  "document",
  "constants",
  "error",
  "middleware",
  "filter",
  "interceptor",
  "guard",
  "pipe",
  "decorator",
  "bootstrap",
  "util",
]);

export const CLASS_ROLES = new Set([
  "module",
  "controller",
  "service",
  "repository",
  "client",
  "poller",
  "error",
  "middleware",
  "filter",
  "interceptor",
  "guard",
  "pipe",
]);

export const EXEMPT = new Set([
  "src/main.ts",
  "src/instrument.ts",
  "src/app.module.ts",
  "src/types.d.ts",
  "src/notices/notices.topics.ts",
]);

export interface ParsedName {
  parts: string[];
  dir: string;
}

export function parse(file: string): ParsedName {
  const slash = file.lastIndexOf("/");
  let parts = file.slice(slash + 1).replace(/\.ts$/, "").split(".");
  if (parts.at(-1) === "spec") parts = parts.slice(0, -1);
  if (parts.at(-1) === "generated") parts = parts.slice(0, -1);
  return { parts, dir: file.slice(0, slash) };
}

