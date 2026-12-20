import ts from "typescript";
import { importsOf, resolveRelative } from "./ast";
import { routeHandlersIn, type RouteHandler } from "./routes";

export interface WireTypeRef {
  wireFile: string;
  name: string;
}

export interface RouteWireRefs {
  route: string;
  refs: WireTypeRef[];
}

interface WireBinding {
  wireFile: string;
  imported: string | null;
}

const isWireSpecifier = (specifier: string) => /\.wire$/.test(specifier);

export const isExemptPath = (routePath: string) =>
  routePath === "health" || routePath.startsWith("health/") || routePath.startsWith("internal/");

function resolveWire(file: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  return `${resolveRelative(file, specifier) ?? specifier}.ts`;
}

function wireBindings(sf: ts.SourceFile): Map<string, WireBinding> {
  const bindings = new Map<string, WireBinding>();
  for (const i of importsOf(sf)) {
    if (i.kind !== "import" || !isWireSpecifier(i.specifier)) continue;
    bindings.set(i.local, { wireFile: resolveWire(sf.fileName, i.specifier), imported: i.imported === "*" ? null : i.imported });
  }
  return bindings;
}

const identifiersOf = (name: ts.EntityName): string[] =>
  ts.isIdentifier(name) ? [name.text] : [...identifiersOf(name.left), name.right.text];

function refOf(name: ts.EntityName, bindings: ReadonlyMap<string, WireBinding>): WireTypeRef | undefined {
  const [first, second] = identifiersOf(name);
  const binding = bindings.get(first!);
  if (!binding) return undefined;
  if (binding.imported !== null) return { wireFile: binding.wireFile, name: binding.imported };
  return second === undefined ? undefined : { wireFile: binding.wireFile, name: second };
}

function wireTypeRefs(type: ts.Node, bindings: ReadonlyMap<string, WireBinding>): WireTypeRef[] {
  const refs: WireTypeRef[] = [];
  const visit = (node: ts.Node): void => {
    let ref: WireTypeRef | undefined;
    if (ts.isTypeReferenceNode(node)) ref = refOf(node.typeName, bindings);
    else if (ts.isTypeQueryNode(node)) ref = refOf(node.exprName, bindings);
    else if (
      ts.isImportTypeNode(node) &&
      node.qualifier &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal) &&
      isWireSpecifier(node.argument.literal.text)
    ) {
      ref = {
        wireFile: resolveWire(node.getSourceFile().fileName, node.argument.literal.text),
        name: identifiersOf(node.qualifier)[0]!,
      };
    }
    if (ref) refs.push(ref);
    ts.forEachChild(node, visit);
  };
  visit(type);
  return refs;
}

const isReference = (type: ts.TypeNode | undefined, name: string): type is ts.TypeReferenceNode =>
  !!type && ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === name;

function payloadTypes(handler: ts.MethodDeclaration): Array<ts.TypeNode | undefined> {
  let type = handler.type;
  if (isReference(type, "Promise")) type = type.typeArguments?.[0];
  if (isReference(type, "WithMeta")) return [type.typeArguments?.[0], type.typeArguments?.[1]];
  return [type];
}

const decoratorNamed = (node: ts.HasDecorators, name: string): ts.CallExpression | undefined =>
  (ts.getDecorators(node) ?? [])
    .map((d) => d.expression)
    .find((e): e is ts.CallExpression => ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === name);

function callsSendSuccess(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "sendSuccess") return true;
  return ts.forEachChild(node, (child) => callsSendSuccess(child) || undefined) ?? false;
}

function writesOwnResponse(handler: ts.MethodDeclaration): boolean {
  const res = handler.parameters.map((p) => decoratorNamed(p, "Res") ?? decoratorNamed(p, "Response")).find(Boolean);
  if (!res || res.arguments.length > 0) return false;
  return !handler.body || !callsSendSuccess(handler.body);
}

const returnsFile = (handler: ts.MethodDeclaration): boolean => payloadTypes(handler).every((type) => isReference(type, "StreamableFile"));

const routeName = (r: RouteHandler) => `${r.method} ${r.path}`;

export function clientRoutes(file: string, source: string): RouteHandler[] {
  return routeHandlersIn(file, source).filter((r) => !isExemptPath(r.path) && !writesOwnResponse(r.handler) && !returnsFile(r.handler));
}

export function unwiredRoutes(file: string, source: string): string[] {
  return clientRoutes(file, source)
    .filter((r) => {
      const bindings = wireBindings(r.handler.getSourceFile());
      return !payloadTypes(r.handler).every((type) => type !== undefined && wireTypeRefs(type, bindings).length > 0);
    })
    .map(routeName);
}

export function routeWireRefs(file: string, source: string): RouteWireRefs[] {
  return routeHandlersIn(file, source).map((r) => {
    const bindings = wireBindings(r.handler.getSourceFile());
    const types = payloadTypes(r.handler).filter((type): type is ts.TypeNode => type !== undefined);
    return { route: routeName(r), refs: types.flatMap((type) => wireTypeRefs(type, bindings)) };
  });
}
