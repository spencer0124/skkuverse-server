import "reflect-metadata";
import path from "path";
import ts from "typescript";
import { z } from "zod";
import { ROOT } from "../architecture/ratchet";
import { readSource, sourceFiles } from "../architecture/tree";
import { routeHandlersIn } from "../architecture/routes";
import { CACHE_CONTROL_METADATA } from "../../../src/http/cache-control.decorator";
import { isExemptPath, routeWireRefs, type RouteWireRefs, type WireTypeRef } from "../architecture/wire-routes";

export const INDEX_FILE = "index.json";
export const SCHEMA_SUFFIX = ".schema.json";
export const CACHE_CONTROL_FILE = "cache-control.json";

export interface RouteHandlerFn {
  route: string;
  handler: unknown;
}

export interface WireModule {
  file: string;
  source: string;
  exports: Readonly<Record<string, unknown>>;
}

export interface WireSchema {
  id: string;
  source: string;
  exportName: string;
  schema: z.ZodType;
  names: ReadonlySet<string>;
}

export interface IndexEntry {
  source: string;
  export: string;
  routes: string[];
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const serialize = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

export function wireModules(): WireModule[] {
  return sourceFiles()
    .filter((file) => file.endsWith(".wire.ts"))
    .sort(byString)
    .map((file) => ({
      file,
      source: readSource(file),
      exports: require(path.join(ROOT, file)) as Record<string, unknown>,
    }));
}

function zodInputAliases(file: string, source: string): Map<string, string> {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, false);
  const aliases = new Map<string, string>();
  for (const s of sf.statements) {
    if (!ts.isTypeAliasDeclaration(s) || !ts.isTypeReferenceNode(s.type) || !ts.isQualifiedName(s.type.typeName)) continue;
    const { left, right } = s.type.typeName;
    const arg = s.type.typeArguments?.[0];
    if (ts.isIdentifier(left) && left.text === "z" && right.text === "input" && arg && ts.isTypeQueryNode(arg)) {
      if (ts.isIdentifier(arg.exprName)) aliases.set(s.name.text, arg.exprName.text);
    }
  }
  return aliases;
}

export function wireSchemas(modules: readonly WireModule[]): WireSchema[] {
  const schemas: WireSchema[] = [];
  const sourceOfId = new Map<string, string>();
  for (const m of [...modules].sort((a, b) => byString(a.file, b.file))) {
    const aliases = [...zodInputAliases(m.file, m.source)];
    for (const exportName of Object.keys(m.exports).sort(byString)) {
      const schema = m.exports[exportName];
      if (!(schema instanceof z.ZodType)) continue;
      const id = `${path.posix.basename(m.file, ".wire.ts")}.${exportName}`;
      const taken = sourceOfId.get(id);
      if (taken !== undefined) {
        throw new Error(`[contracts] id ${id} comes from both ${taken} and ${m.file}; rename one file or export`);
      }
      sourceOfId.set(id, m.file);
      const names = new Set([exportName, ...aliases.filter(([, target]) => target === exportName).map(([alias]) => alias)]);
      schemas.push({ id, source: m.file, exportName, schema, names });
    }
  }
  return schemas;
}

export function schemaArtifact(schema: z.ZodType): string {
  return serialize(z.toJSONSchema(schema, { io: "input", target: "draft-7" }));
}

const isNamedBy = (s: WireSchema, ref: WireTypeRef) => ref.wireFile === s.source && s.names.has(ref.name);

export function contractIndex(schemas: readonly WireSchema[], routes: readonly RouteWireRefs[]): Record<string, IndexEntry> {
  const index: Record<string, IndexEntry> = {};
  for (const s of [...schemas].sort((a, b) => byString(a.id, b.id))) {
    const served = routes
      .filter((r) => r.refs.some((ref) => isNamedBy(s, ref)))
      .map((r) => r.route);
    index[s.id] = { source: s.source, export: s.exportName, routes: [...new Set(served)].sort(byString) };
  }
  return index;
}

export function unpublishedWireRefs(schemas: readonly WireSchema[], routes: readonly RouteWireRefs[]): string[] {
  const unpublished = routes.flatMap((r) =>
    r.refs.filter((ref) => !schemas.some((s) => isNamedBy(s, ref))).map((ref) => `${r.route}: ${ref.wireFile}#${ref.name}`),
  );
  return [...new Set(unpublished)];
}

export function cacheControlByRoute(handlers: readonly RouteHandlerFn[]): Record<string, string> {
  const declared = new Map<string, string>();
  for (const { route, handler } of handlers) {
    const value: unknown = typeof handler === "function" ? Reflect.getMetadata(CACHE_CONTROL_METADATA, handler) : undefined;
    if (typeof value !== "string") continue;
    const taken = declared.get(route);
    if (taken !== undefined && taken !== value) throw new Error(`[contracts] ${route} declares both "${taken}" and "${value}" as its Cache-Control`);
    declared.set(route, value);
  }
  return Object.fromEntries([...declared].sort(([a], [b]) => byString(a, b)));
}

export function controllerCacheControl(): Record<string, string> {
  const handlers = sourceFiles()
    .filter((file) => file.endsWith(".controller.ts"))
    .flatMap((file) => {
      const exports = require(path.join(ROOT, file)) as Record<string, { prototype?: Record<string, unknown> } | undefined>;
      return routeHandlersIn(file, readSource(file)).filter((r) => !isExemptPath(r.path)).map((r) => ({
        route: `${r.method} ${r.path}`,
        handler: exports[r.controller]?.prototype?.[r.handler.name.getText()],
      }));
    });
  return cacheControlByRoute(handlers);
}

export function producedFiles(
  schemas: readonly WireSchema[],
  routes: readonly RouteWireRefs[],
  cacheControl?: Readonly<Record<string, string>>,
): Map<string, string> {
  const files = new Map([[INDEX_FILE, serialize(contractIndex(schemas, routes))]]);
  for (const s of schemas) files.set(`${s.id}${SCHEMA_SUFFIX}`, schemaArtifact(s.schema));
  if (cacheControl !== undefined) files.set(CACHE_CONTROL_FILE, serialize(cacheControl));
  return files;
}

export function sourceRoutes(): RouteWireRefs[] {
  return sourceFiles().flatMap((file) => routeWireRefs(file, readSource(file)));
}
