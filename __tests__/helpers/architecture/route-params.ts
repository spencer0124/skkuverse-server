// The query parameters each GET route declares, read from what its decorators tell Nest and the zod schema of its pipe.
import "reflect-metadata";
import path from "node:path";
import { CUSTOM_ROUTE_ARGS_METADATA, ROUTE_ARGS_METADATA } from "@nestjs/common/constants.js";
import { RouteParamtypes } from "@nestjs/common/enums/route-paramtypes.enum.js";
import { ROOT } from "./ratchet";
import { routeHandlersIn } from "./routes";
import { readSource, sourceFiles } from "./tree";

interface Schema {
  shape?: Record<string, Schema>;
  def: { type: string; entries?: Record<string, string>; innerType?: Schema; out?: Schema };
}

interface RouteArg {
  data?: unknown;
  pipes: readonly { schema?: Schema }[];
}

export interface QueryParam {
  name: string;
  /** Every value an enum parameter takes; none for any other. */
  values: readonly string[];
}

export interface GetRoute {
  path: string;
  query: () => QueryParam[];
}

function enumValuesOf(schema: Schema | undefined): string[] {
  if (schema === undefined) return [];
  const { type, entries, innerType, out } = schema.def;
  if (type === "enum") return Object.values(entries ?? {});
  return enumValuesOf(type === "pipe" ? out : innerType);
}

// A decorator of our own reads the query only through a pipe: @Lang() takes none and reads a header.
function readsQuery(key: string, { pipes }: RouteArg): boolean {
  const type = key.split(":")[0]!;
  if (type.includes(CUSTOM_ROUTE_ARGS_METADATA)) return pipes.length > 0;
  return Number(type) === RouteParamtypes.QUERY;
}

function queryParamsOfArg(where: string, arg: RouteArg): QueryParam[] {
  const shape = arg.pipes.map((pipe) => pipe.schema?.shape).find(Boolean);
  if (typeof arg.data === "string") return [{ name: arg.data, values: enumValuesOf(arg.pipes[0]?.schema) }];
  if (shape === undefined) throw new Error(`${where} takes query parameters that no zod object schema names`);
  return Object.entries(shape).map(([name, schema]) => ({ name, values: enumValuesOf(schema) }));
}

function queryParams(file: string, controller: string, handler: string, routePath: string): QueryParam[] {
  const type = require(path.join(ROOT, file))[controller];
  const args: Record<string, RouteArg> = Reflect.getMetadata(ROUTE_ARGS_METADATA, type, handler) ?? {};
  // A schema of the whole request names the path parameters too.
  const inPath = new Set(routePath.split("/").filter((part) => part.startsWith(":")).map((part) => part.slice(1)));
  return Object.entries(args)
    .filter(([key, arg]) => readsQuery(key, arg))
    .flatMap(([, arg]) => queryParamsOfArg(`${controller}.${handler}`, arg))
    .filter((param) => !inPath.has(param.name));
}

export function getRoutes(): GetRoute[] {
  return sourceFiles().flatMap((file) =>
    routeHandlersIn(file, readSource(file))
      .filter((route) => route.method === "GET")
      .map(({ controller, handler, path: routePath }) => ({
        path: routePath,
        query: () => queryParams(file, controller, handler.name.getText(), routePath),
      })),
  );
}
