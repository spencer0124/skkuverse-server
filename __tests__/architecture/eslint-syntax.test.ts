import fs from "fs";
import path from "path";
import { Linter } from "eslint";
import { SHARED_LAYERS } from "../helpers/architecture/ast";
import { ROOT } from "../helpers/architecture/ratchet";
import { moduleScopes } from "../helpers/architecture/scopes";
import { readSource, sourceFiles } from "../helpers/architecture/tree";

const tsparser = require("@typescript-eslint/parser");
const config: Linter.Config[] = require("../../eslint.config.js");

function block(name: string): Linter.Config {
  const found = config.find((c) => c.name === name);
  if (!found) throw new Error(`no ESLint block named ${name}`);
  return found;
}

function lint(name: string, file: string, source: string): Linter.LintMessage[] {
  const { plugins, rules } = block(name);
  return new Linter({ configType: "flat" }).verify(
    source,
    [{ files: ["**/*.ts"], languageOptions: { parser: tsparser }, ...(plugins ? { plugins } : {}), rules }],
    file,
  );
}

describe("zod/issue-path", () => {
  const file = "src/x/x.schema.ts";

  it("passes an issue that names its path, the root's included", () => {
    const sources = [
      'ctx.addIssue({ code: "custom", path: ["items", i, "id"], message: "duplicate" });',
      'ctx.addIssue({ code: "custom", path: [], message: "is not a web view URL" });',
      "ctx.addIssue({ code: 'custom', path: at, message });",
      "ctx.addIssue(issue);",
      'addIssue(ctx, [["lat"], "swapped"]);',
      'ctx.addIssue({ code: "custom", "path": ["a"], message: "dup" });',
      'ctx.issues.push({ code: "custom", path: ["a"], message: "dup", input: v });',
      'ctx["addIssue"]({ code: "custom", path: [], message: "dup" });',
      'z.object({}).superRefine((v, { addIssue }) => addIssue({ code: "custom", path: ["a"], message: "m" }));',
      "items.push({ code: 'custom', message: 'not an issue list' });",
    ];

    const reported = sources.filter((source) => lint("zod/issue-path", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("rejects an issue without its own path, a spread or a nested one included, and a bare message", () => {
    const sources = [
      'ctx.addIssue({ code: "custom", message: "duplicate id" });',
      'ctx.addIssue({ code: "custom", ...issue });',
      'ctx.addIssue({ code: "custom", params: { path: ["x"] }, message: "m" });',
      'ctx.addIssue("duplicate id");',
      "ctx.addIssue(`duplicate ${id}`);",
      'ctx.issues.push({ code: "custom", message: "dup", input: v });',
      'ctx["addIssue"]({ code: "custom", message: "dup" });',
      'ctx.addIssue({ code: "custom", path: undefined, message: "dup" });',
      'z.object({}).superRefine((v, { addIssue }) => addIssue({ code: "custom", message: "m" }));',
      'z.object({}).check((ctx) => { ctx.issues.push({ code: "custom", message: "m", input: ctx.value }); });',
    ];

    const counts = sources.map((source) => lint("zod/issue-path", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("rejects an object-level refine without a path, and passes one with a path or on a field", () => {
    const refusals = [
      'z.object({ a: z.string(), b: z.string() }).refine((v) => v.a !== v.b, "a and b differ");',
      "z.strictObject({ a: z.string() }).refine((v) => v.a !== '', { message: 'blank' });",
      "z.looseObject({}).refine((v) => isX(v));",
      "z.object({}).extend({ b: z.string() }).refine((v) => v.b !== '', { error: () => 'blank' });",
      "z.object({}).refine((v) => isX(v), { path: [] }).refine((v) => isY(v), { message: 'y' });",
    ];
    const passes = [
      "z.object({ start: hhmm, end: hhmm }).refine((w) => w.start !== w.end, { path: [], error: () => 'equal' });",
      "z.object({ a: z.string() }).refine((v) => v.a !== '', { message: 'blank', path: ['a'] });",
      'z.string().refine((text) => text.trim() !== "", "must be non-blank text");',
      "z.number().refine(isSkkuId);",
      "z.string().refine(isA).refine(isB);",
      "z.array(z.object({}).refine((v) => isX(v), { path: [] })).refine((all) => all.length > 0);",
    ];

    const counts = refusals.map((source) => lint("zod/issue-path", file, source).length);
    const reported = passes.filter((source) => lint("zod/issue-path", file, source).length > 0);

    expect(counts).toEqual(refusals.map(() => 1));
    expect(reported).toEqual([]);
  });

  it("applies to src/ but not to its specs", () => {
    const { files, ignores } = block("zod/issue-path");

    expect(files).toEqual(["src/**/*.ts"]);
    expect(ignores).toEqual(["src/**/*.spec.ts"]);
  });
});

describe("boundaries/literals", () => {
  const file = "src/x/x.mapper.ts";

  it("rejects a hex color (with #, mixing letters and digits, or named as a color), rgb(), 0x…, and a web view path, as a string or a template", () => {
    const sources = [
      'const color = "003626";',
      'const color = "#FFFFFF";',
      "const color = 'e65100';",
      "const color = `1565C0`;",
      'const path = "/skku/lostandfound";',
      "const url = `/skku/${page}`;",
      'type Color = "4CAF50";',
      'const color = "#FF003626";',
      'const tint = "FF003626";',
      'const style = { textColor: "003626" };',
      'const color = "rgb(0, 54, 38)";',
      "const color = `rgba(0, 54, 38, ${alpha})`;",
      "const color = 0x003626;",
      "const url = `${origin}/skku/lostandfound`;",
      'const path = "skku/lostandfound";',
    ];

    const counts = sources.map((source) => lint("boundaries/literals", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes other strings: short or long hex, all-digit ids and all-letter words outside a color, non-hex words, other paths and a path inside a URL", () => {
    const sources = [
      'const short = "#FFF";',
      'const longer = "0036261";',
      'const word = "GGGGGG";',
      'const route = "/webview";',
      'const url = "https://www.skku.edu/skku/campus/support/lost_and_found_2.do";',
      "const url = `${origin}${LOST_AND_FOUND_PATH}`;",
      "const mixed = `${a}003626`;",
      'const since = "202610";',
      'const routeId = "100100";',
      'const kind = "facade";',
      'const era = "decade";',
      "const mask = 0xff;",
      'const label = "rgb is a color model";',
      "const url = `${origin}/webview/x`;",
    ];

    const reported = sources.filter((source) => lint("boundaries/literals", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("leaves .constants files and specs out", () => {
    const { ignores = [] } = block("boundaries/literals");

    expect(ignores).toEqual(expect.arrayContaining(["src/**/*.spec.ts", "src/**/*.constants.ts"]));
  });
});

describe("schemas/no-double-cast", () => {
  const file = "src/x/x.schema.ts";

  it("rejects a cast through unknown or any in a .schema, which certifies fields the schema never checks", () => {
    const sources = [
      "export const toX = (raw: Raw) => raw as unknown as XDoc;",
      "export const toY = (raw: Raw) => (raw as any) as YDoc;",
      "export const toZ = (raw: Raw) => <ZDoc>(<unknown>raw);",
    ];

    const counts = sources.map((source) => lint("schemas/no-double-cast", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes a single cast and a satisfies, and leaves specs out", () => {
    const source = 'export const x = z.object({}) satisfies z.ZodType<X>;\nexport const k = "a" as const;';
    const { ignores = [] } = block("schemas/no-double-cast");

    expect(lint("schemas/no-double-cast", file, source)).toEqual([]);
    expect(ignores).toEqual(["src/**/*.spec.ts"]);
  });
});

describe("boundaries/pure-schema", () => {
  const file = "src/map/x/map-x.rules.ts";

  it("rejects a runtime import of a .schema from a .rules or .mapper file", () => {
    const sources = [
      'import { webviewUrl } from "../map.schema";',
      'import { webviewUrl, type BannerImageRaw } from "./ui.schema";',
      'import * as schema from "../map.schema";',
      'import schema from "./x.schema";',
      'import "./x.schema";',
    ];

    const counts = sources.map((source) => lint("boundaries/pure-schema", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes a type import of a .schema and a runtime import of anything else", () => {
    const sources = [
      'import type { BannerImageRaw } from "./ui.schema";',
      'import { type A, type B } from "../map.schema";',
      'import { toWebviewUrl } from "../../shared/webview-url.util";',
      'import { LOST_AND_FOUND_PATH } from "../map.constants";',
    ];

    const reported = sources.filter((source) => lint("boundaries/pure-schema", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("covers .rules and .mapper files", () => {
    expect(block("boundaries/pure-schema").files).toEqual(["src/**/*.rules.ts", "src/**/*.mapper.ts"]);
  });
});

describe("specs/fixed-clock", () => {
  it("rejects the real Clock in a spec, and passes a fixed fake", () => {
    const file = "src/map/layer-set/map-layer-set.service.spec.ts";

    const real = lint("specs/fixed-clock", file, "const service = new MapLayerSetService(repository, new Clock());");
    const fake = lint("specs/fixed-clock", file, "const clock: Clock = { now: () => NOW };\nnew MapLayerSetService(repository, clock);");

    expect(real).toHaveLength(1);
    expect(fake).toEqual([]);
  });

  it.each([
    ["an aliased import", 'import { Clock as RealClock } from "../../infra/clock";\nnew Service(repo, new RealClock());'],
    ["a namespace import", 'import * as clock from "../../infra/clock";\nnew clock.Clock();'],
    ["a Nest-built Clock in providers", "Test.createTestingModule({ providers: [MapLayerSetService, MapRepository, Clock] });"],
    ["a Nest-built Clock through useClass", "Test.createTestingModule({ providers: [{ provide: Clock, useClass: Clock }] });"],
  ])("rejects the real Clock through %s", (_case, source) => {
    const messages = lint("specs/fixed-clock", "src/map/layer-set/map-layer-set.service.spec.ts", source);

    expect(messages).toHaveLength(1);
  });

  it.each([
    ["an alias the name check cannot see, built with new", 'import { Clock as Tick } from "../../infra/clock";\nnew Tick();'],
    ["an alias provided to Nest", 'import { Clock as Tick } from "../../infra/clock";\nTest.createTestingModule({ providers: [Tick] });'],
    ["an alias through useClass", 'import { Clock as Tick } from "../../infra/clock";\nTest.createTestingModule({ providers: [{ provide: Clock, useClass: Tick }] });'],
    ["an alias that reads as a fake", 'import { Clock as FixedClock } from "../../infra/clock";\nnew FixedClock();'],
    ["a fake class that extends the real one", "class FixedClock extends Clock {}\nnew FixedClock();"],
  ])("rejects the real Clock through %s", (_case, source) => {
    const messages = lint("specs/fixed-clock", "src/map/layer-set/map-layer-set.service.spec.ts", source);

    expect(messages).toHaveLength(1);
  });

  it("passes Clock imported by its name or as a type under another", () => {
    const messages = lint(
      "specs/fixed-clock",
      "src/map/layer-set/map-layer-set.service.spec.ts",
      'import { Clock } from "../../infra/clock";\nimport type { Clock as Now } from "../../infra/clock";\nconst clock: Clock = { now: () => NOW };',
    );

    expect(messages).toEqual([]);
  });

  it("passes a fake provided in place of Clock, and a fixed fake class", () => {
    const file = "src/map/layer-set/map-layer-set.service.spec.ts";

    const messages = lint(
      "specs/fixed-clock",
      file,
      "Test.createTestingModule({ providers: [{ provide: Clock, useValue: fakeClock }] });\nnew FixedClock(NOW);\nnew FakeClock(NOW);",
    );

    expect(messages).toEqual([]);
  });

  it("covers the module scopes' specs and route tests", () => {
    const { files = [] } = block("specs/fixed-clock");

    expect(files).toEqual(expect.arrayContaining(["src/map/**/*.spec.ts", "__tests__/nest/map/**/*.ts", "__tests__/nest/infra/**/*.ts"]));
    const scopes = moduleScopes();
    const nestModules = files.map((glob) => /^__tests__\/nest\/([^/]+)\//.exec(String(glob))?.[1]).filter((m): m is string => !!m);
    expect(nestModules.filter((m) => !scopes.includes(`src/${m}/`))).toEqual([]);
  });
});

describe("migrated/syntax-clock", () => {
  it("covers every feature module and no shared layer, from the module scopes", () => {
    const scopes = moduleScopes();
    const features = scopes.filter((scope) => !SHARED_LAYERS.some((layer) => scope.startsWith(`src/${layer}/`)));

    const { files = [] } = block("migrated/syntax-clock");

    expect(features.length).toBeGreaterThan(0);
    expect(files).toEqual(expect.arrayContaining(features.map((scope) => (scope.endsWith("/") ? `${scope}**/*.ts` : scope))));
    expect(files.filter((glob) => SHARED_LAYERS.some((layer) => String(glob).startsWith(`src/${layer}/`)))).toEqual([]);
  });

  it("rejects Date.now() in a feature service", () => {
    const messages = lint("migrated/syntax-clock", "src/building/x/x.service.ts", "const at = Date.now();");

    expect(messages.map((m) => m.message)).toEqual([expect.stringContaining("Clock")]);
  });

  it.each([
    ["migrated/syntax-clock", "src/bus/x/bus-x.service.ts"],
    ["migrated/syntax-pure-clock", "src/bus/x/bus-x.rules.ts"],
    ["boundaries/pure", "src/bus/x/bus-x.rules.ts"],
    ["boundaries/query", "src/bus/x/bus-x.query.ts"],
  ])("%s rejects moment reading the clock, and passes moment over a given instant", (name, file) => {
    const reads = ["moment();", 'moment.tz("Asia/Seoul");', "moment.tz();", "moment.utc();", "moment.now();"];
    const parses = ["moment(now);", 'moment(now).tz("Asia/Seoul");', 'moment.tz(day, "YYYY-MM-DD", "Asia/Seoul");', 'moment.tz(now, "Asia/Seoul");', "moment.utc(ms);"];

    const counts = reads.map((source) => lint(name, file, source).length);
    const reported = parses.filter((source) => lint(name, file, source).length > 0);

    expect(counts).toEqual(reads.map(() => 1));
    expect(reported).toEqual([]);
  });

  it.each([
    ["migrated/syntax-clock", "src/bus/x/bus-x.service.ts"],
    ["migrated/syntax-pure-clock", "src/bus/x/bus-x.rules.ts"],
    ["boundaries/pure", "src/bus/x/bus-x.rules.ts"],
    ["boundaries/query", "src/bus/x/bus-x.query.ts"],
  ])("%s rejects Temporal and a bare Date() reading the clock, and passes them over a given instant", (name, file) => {
    const reads = ["Temporal.Now.instant();", 'Temporal.Now.zonedDateTimeISO("Asia/Seoul");', "Temporal.Now.plainDateISO();", "Date();"];
    const parses = ["Temporal.Instant.from(at);", "Temporal.PlainDate.from(day);", "Date.parse(day);", "new Date(ms);"];

    const counts = reads.map((source) => lint(name, file, source).length);
    const reported = parses.filter((source) => lint(name, file, source).length > 0);

    expect(counts).toEqual(reads.map(() => 1));
    expect(reported).toEqual([]);
  });
});

describe("readability/src", () => {
  it("rejects a comma operator, parenthesised or not, and passes a comma that separates", () => {
    const file = "src/x/x.mapper.ts";

    const packed = lint("readability/src", file, "function f(d: string[]) { return (d.push('x'), null); }");
    const bare = lint("readability/src", file, "let a = 0; let b = 0; a++, b++;");
    const separated = lint("readability/src", file, "const [a, b] = [1, 2]; f(a, b); for (let i = 0, j = 1; i < j; i++) {}");

    expect(packed).toHaveLength(1);
    expect(bare).toHaveLength(1);
    expect(separated).toEqual([]);
  });
});

describe("logging/lines", () => {
  const file = "src/x/x.service.ts";

  it("passes an event of two or three snake_case words joined by dots, and a computed one", () => {
    const sources = [
      'logger.info({ event: "app.started" }, "Started");',
      'logger.warn({ event: "bus.hssc.fetch_failed", err }, "HSSC fetch failed");',
      'this.logger.warn({ event: "db.connected" }, "Connected");',
      'logger.info({ event: `${scope}.indexes.ensured` }, "Indexes ensured");',
      "logger.error({ event: opts.readFailedEvent, err }, 'Dataset unreadable');",
    ];

    const reported = sources.filter((source) => lint("logging/lines", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("rejects an event of any other shape", () => {
    const names = ["started", "bus.hsscFetch.failed", "Bus.hssc.failed", "bus.hssc.fetch-failed", "bus hssc failed", "bus..failed", "a.b.c.d", ""];

    const counts = names.map((name) => lint("logging/lines", file, `logger.warn({ event: "${name}" }, "m");`).length);

    expect(counts).toEqual(names.map(() => 1));
  });

  it("passes the caught error, a rejection's reason and an error built in place", () => {
    const sources = [
      "try { f(); } catch (err) { logger.warn({ event: 'a.b', err }, 'm'); }",
      "p.catch((err: unknown) => logger.warn({ event: 'a.b', err }, 'm'));",
      "p.catch((reason) => logger.warn({ event: 'a.b', err: reason }, 'm'));",
      "const cause = err instanceof ReadError ? err.cause : err; logger.warn({ event: 'a.b', err: cause }, 'm');",
      "const err = new Error('x'); logger.warn({ event: 'a.b', err }, 'm');",
      "const err = String(e); logger.warn({ event: 'a.b', reason: err }, 'm');",
      "logger.warn({ event: 'a.b', err: importedError }, 'm');",
    ];

    const reported = sources.filter((source) => lint("logging/lines", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("rejects a variable that holds the error's text as `err`", () => {
    const sources = [
      "const err = e.message; logger.warn({ event: 'a.b', err }, 'm');",
      "const text = String(e); logger.warn({ event: 'a.b', err: text }, 'm');",
      "const err = e.toString(); logger.warn({ event: 'a.b', err }, 'm');",
      "const err = `failed: ${e}`; logger.warn({ event: 'a.b', err }, 'm');",
      "const err = 'failed: ' + e; logger.warn({ event: 'a.b', err }, 'm');",
      "const err = 'failed'; logger.warn({ event: 'a.b', err }, 'm');",
      "const err = e instanceof Error ? e.message : String(e); logger.warn({ event: 'a.b', err }, 'm');",
      "const err = e?.message ?? 'unknown'; logger.warn({ event: 'a.b', err }, 'm');",
      "const { message: err } = e; logger.warn({ event: 'a.b', err }, 'm');",
      "function fail(err: string) { this.logger.warn({ event: 'a.b', err }, 'm'); }",
    ];

    const counts = sources.map((source) => lint("logging/lines", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });
});

describe("naming/generic-names", () => {
  it("rejects a name that says nothing on its own, and passes one with its domain noun", () => {
    const file = "src/map/map.mapper.ts";

    const generic = ["const info = 1;", "function f(obj: unknown) {}", "const tmp = [];", "const helper = () => 1;", "let manager;"].map(
      (source) => lint("naming/generic-names", file, source).length,
    );
    const named = lint("naming/generic-names", file, "const placeInfo = 1; const upsertResult = 2;");

    expect(generic).toEqual([1, 1, 1, 1, 1]);
    expect(named).toEqual([]);
  });
});

describe("firebase/no-credential", () => {
  const file = "src/http/x.middleware.ts";

  it("passes the calls a project id serves", () => {
    const sources = [
      'import { initializeApp } from "firebase-admin/app"; initializeApp({ projectId: config.firebase.projectId });',
      'import { getAuth } from "firebase-admin/auth"; async function f(app: App, idToken: string) { return getAuth(app).verifyIdToken(idToken); }',
    ];

    const reported = sources.filter((source) => lint("firebase/no-credential", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("rejects a credential, a revocation check and every call that needs a credential", () => {
    const sources = [
      'initializeApp({ projectId: "p", credential: applicationDefault() });',
      'initializeApp({ serviceAccountId: "sa@p.example" });',
      "initializeApp();",
      "getAuth(app).verifyIdToken(idToken, true);",
      "getAuth(app).getUser(uid);",
      "getAuth(app).revokeRefreshTokens(uid);",
      'import { getFirestore } from "firebase-admin/firestore";',
      'import { getMessaging } from "firebase-admin/messaging";',
      'import { applicationDefault } from "firebase-admin/app";',
    ];

    const counts = sources.map((source) => lint("firebase/no-credential", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("rejects the root import in any form, which has no namespace to call though its types declare one", () => {
    const sources = [
      'import admin from "firebase-admin"; admin.initializeApp({ projectId: "p" });',
      'import fb from "firebase-admin";',
      'import * as admin from "firebase-admin";',
      'import { initializeApp } from "firebase-admin";',
    ];

    const counts = sources.map((source) => lint("firebase/no-credential", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes a named app's init with a project id alone, and the auth of that app", () => {
    const sources = [
      'import { initializeApp } from "firebase-admin/app"; initializeApp({ projectId: "p" }, "perimeter-local-dev");',
      'import { initializeApp } from "firebase-admin/app"; import { getAuth } from "firebase-admin/auth"; const app = initializeApp({ projectId: deps.firebaseProjectId }, "perimeter-local-dev"); const verify = (t: string) => getAuth(app).verifyIdToken(t);',
    ];

    const reported = sources.filter((source) => lint("firebase/no-credential", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("rejects a named app whose name is no literal, whose options carry a credential, or with a third argument", () => {
    const sources = [
      'initializeApp({ projectId: "p" }, name);',
      'initializeApp({ projectId: "p", credential: cert(key) }, "local");',
      'initializeApp({ projectId: "p" }, "local", extra);',
      'initializeApp(options, "local");',
    ];

    const counts = sources.map((source) => lint("firebase/no-credential", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("rejects the ways around the call checks: another name, a namespace, an alias, a spread and a re-export", () => {
    const sources = [
      'import { getAuth as auth } from "firebase-admin/auth";',
      'import * as firebaseAuth from "firebase-admin/auth";',
      'import firebaseApp from "firebase-admin/app";',
      "const auth = getAuth(app);",
      "getAuth(app).verifyIdToken(...args);",
      "const verify = getAuth(app).verifyIdToken;",
      "getAuth(app).verifyIdToken.call(auth, idToken, true);",
      'export { getAuth } from "firebase-admin/auth";',
      'export { initializeApp as init } from "firebase-admin/app";',
      'export { getFirestore } from "firebase-admin/firestore";',
      'export * from "firebase-admin/firestore";',
      'export { default as fb } from "firebase-admin";',
    ];

    const counts = sources.map((source) => lint("firebase/no-credential", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("rejects getAuth and initializeApp read as values or exported, which a later call would use unchecked", () => {
    const sources = [
      "const init = initializeApp; init({ credential: c });",
      "register(getAuth);",
      'import { getAuth } from "firebase-admin/auth"; export { getAuth };',
    ];

    const counts = sources.map((source) => lint("firebase/no-credential", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes getAuth and initializeApp as property names, which are no use of Firebase", () => {
    const sources = [
      "const auth = service.getAuth();",
      "const flags = { initializeApp: true };",
      "type Hooks = { getAuth: () => void };",
      "class Setup { initializeApp() {} }",
    ];

    const reported = sources.filter((source) => lint("firebase/no-credential", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("applies to src/ but not to its specs", () => {
    const { files, ignores } = block("firebase/no-credential");

    expect(files).toEqual(["src/**/*.ts"]);
    expect(ignores).toEqual(["src/**/*.spec.ts"]);
  });
});

function blockGlobsWithPrivateFolder(present: boolean): unknown[] {
  const src = path.join(ROOT, "src");
  const realReaddir = fs.readdirSync;
  const spy = jest.spyOn(fs, "readdirSync").mockImplementation(((dir: fs.PathLike, options?: unknown) => {
    const entries = (realReaddir as (d: fs.PathLike, o?: unknown) => fs.Dirent[])(dir, options);
    if (path.resolve(String(dir)) !== src) return entries;
    const others = entries.filter((entry) => entry.name !== "private");
    return present ? [...others, { name: "private", isDirectory: () => true, isFile: () => false }] : others;
  }) as typeof fs.readdirSync);
  try {
    let fresh: Linter.Config[] = [];
    jest.isolateModules(() => {
      fresh = require("../../eslint.config.js");
    });
    return fresh.map((b) => ({ name: b.name, files: b.files, ignores: b.ignores }));
  } finally {
    spy.mockRestore();
  }
}

describe("boundaries/perimeter-overlay", () => {
  const ruleIdsFor = (source: string): (string | null)[] =>
    new Linter({ configType: "flat", cwd: ROOT }).verify(source, config, path.join(ROOT, "src/private/x.ts")).map((m) => m.ruleId);

  it("binds no module scope, feature or spec glob to a src/private/ folder", () => {
    const withOverlay = blockGlobsWithPrivateFolder(true);
    const without = blockGlobsWithPrivateFolder(false);

    expect(withOverlay).toEqual(without);
  });

  it("covers the overlay's sources at src/private/, its specs left out", () => {
    const { files, ignores } = block("boundaries/perimeter-overlay");

    expect(files).toEqual(["src/private/**/*.ts"]);
    expect(ignores).toEqual(["src/**/*.spec.ts"]);
  });

  it("lets the overlay read the clock, as src/perimeter/ does", () => {
    const ruleIds = ruleIdsFor("export const at = (): number => Date.now() + new Date().getTime();");

    expect(ruleIds).toEqual([]);
  });

  it("holds the overlay to the log rules and the TypeScript rules", () => {
    const sources = [
      'export const warn = (req: { log: { warn: (m: string) => void } }): void => req.log.warn("plain");',
      "export function untyped(a: number) { return a; }",
      "export const value = (a?: { b: number }): number => a!.b;",
      "export const info = 1;",
    ];

    const ruleIds = sources.map(ruleIdsFor);

    expect(ruleIds).toEqual([
      ["no-restricted-syntax"],
      ["@typescript-eslint/explicit-module-boundary-types"],
      ["@typescript-eslint/no-non-null-assertion"],
      ["src-syntax/generic-names"],
    ]);
  });
});

describe("specs/perimeter-overlay", () => {
  const ruleIdsAt = (file: string, source: string): (string | null)[] =>
    new Linter({ configType: "flat", cwd: ROOT }).verify(source, config, path.join(ROOT, file)).map((m) => m.ruleId);
  const ruleIdsFor = (source: string): (string | null)[] => ruleIdsAt("src/private/x.spec.ts", source);

  it("rejects the real Clock in an overlay spec", () => {
    expect(ruleIdsFor("export const policy = new RateLimitPolicy(settings, new Clock());")).toEqual(["src-syntax/spec-clock"]);
  });

  it("lets an overlay spec import a feature module, and still refuses one in an overlay source", () => {
    const source = 'import { MiniappsModule } from "../miniapps/miniapps.module";\nexport const used = MiniappsModule;';

    const inSpec = ruleIdsFor(source);
    const inSource = ruleIdsAt("src/private/x.ts", source);

    expect(inSpec).toEqual([]);
    expect(inSource).toEqual(["src-syntax/perimeter-implementation-imports"]);
  });

  it("passes a fixed clock and the ports", () => {
    const source = 'import { RATE_LIMIT_POLICY } from "../perimeter/perimeter.ports";\nconst clock = { now: () => NOW };\nexport const used = [RATE_LIMIT_POLICY, clock];';

    expect(ruleIdsFor(source)).toEqual([]);
  });
});

describe("perimeter/calls", () => {
  const file = "src/http/x.middleware.ts";

  it("rejects building a limiter, verifying a token or comparing in constant time", () => {
    const sources = [
      'import { rateLimit } from "express-rate-limit"; const limiter = rateLimit({ limit: 5 });',
      "const limiter = expressRateLimit.rateLimit({ limit: 5 });",
      "await admin.auth().verifyIdToken(idToken);",
      'import crypto from "crypto"; crypto.timingSafeEqual(a, b);',
      'import { timingSafeEqual } from "node:crypto"; timingSafeEqual(a, b);',
    ];

    const counts = sources.map((source) => lint("perimeter/calls", file, source).length);

    expect(counts).toEqual(sources.map(() => 1));
  });

  it("passes the port calls that stand for them", () => {
    const sources = ['const limiter = policy.handlerFor("general");', "await authenticator.authenticate(request);", "await authorizer.authorize(scope, request);"];

    const reported = sources.filter((source) => lint("perimeter/calls", file, source).length > 0);

    expect(reported).toEqual([]);
  });

  it("covers src/ but the perimeter and the overlay's build output, and no spec", () => {
    const { files, ignores } = block("perimeter/calls");

    expect(files).toEqual(["src/**/*.ts"]);
    expect(ignores).toEqual(["src/**/*.spec.ts", "src/perimeter/**", "src/private/**"]);
  });
});

describe("time/forms", () => {
  const messagesAt = (file: string, source: string): string[] =>
    new Linter({ configType: "flat", cwd: ROOT })
      .verify(source, config, path.join(ROOT, file))
      .filter((m) => m.fatal || m.ruleId?.startsWith("src-syntax/time-"))
      .map((m) => m.message);

  const BANNED: ReadonlyArray<readonly [string, string]> = [
    ['import moment from "moment-timezone";', "kst-date.util"],
    ['import type moment from "moment-timezone";', "kst-date.util"],
    ['import moment from "moment";', "kst-date.util"],
    ['import "moment/locale/ko";', "kst-date.util"],
    ['export * from "moment-timezone";', "calendar-date.util"],
    ['export const format = "YYYY-MM-DD";', "CALENDAR_DATE_FORMAT"],
    ["export const format = `YYYY-MM-DD`;", "CALENDAR_DATE_FORMAT"],
    ['export const zone = "Asia/Seoul";', "KST_TIME_ZONE"],
    ["export const options = { timeZone: `Asia/Seoul` };", "KST_TIME_ZONE"],
    ["export const at = (day: string) => new Date(`${day}T00:00:00+09:00`);", "withKstOffset"],
    ["export const at = (day: string, time: string) => `${day}T${time}+09:00`;", "withKstOffset"],
    ['export const at = (day: string) => day + "T23:59:59+09:00";', "withKstOffset"],
    ['export const at = (utc: string) => utc.replace(/Z$/, "+09:00");', "withKstOffset"],
    ['export const at = (tag: string) => tag.replace(/(\\d{2})$/, ":$1+09:00");', "withKstOffset"],
    ["export const OFFSET_MS = 9 * 60 * 60 * 1000;", "kst-date.util"],
    ["export const OFFSET_MS = 9 * 60 * 60_000;", "kst-date.util"],
    ["export const OFFSET_MS = 9 * 3_600_000;", "kst-date.util"],
    ["export const OFFSET_MS = 9 * HOUR_MS;", "kst-date.util"],
    ["export const OFFSET_MS = 9 * 60 * MINUTE_MS;", "kst-date.util"],
    ["export const OFFSET_MS = 32_400_000;", "kst-date.util"],
  ];

  it.each([
    "src/bus/x/bus-x.rules.ts",
    "src/bus/x/bus-x.mapper.ts",
    "src/bus/x/bus-x.query.ts",
    "src/bus/x/bus-x.service.ts",
    "src/bus/x/bus-x.controller.ts",
    "src/bus/x/bus-x.repository.ts",
    "src/bus/x/bus-x.client.ts",
    "src/bus/x/bus-x.poller.ts",
    "src/bus/x/bus-x.schema.ts",
    "src/bus/x/bus-x.wire.ts",
    "src/bus/x/bus-x.types.ts",
    "src/bus/x/bus-x.constants.ts",
    "src/bus/x/bus-x.config.ts",
    "src/main.ts",
    "src/infra/x.ts",
    "src/http/x.middleware.ts",
    "src/perimeter/local-dev/x.ts",
    "src/private/x.ts",
    "cli/kinds/x.ts",
    "cli/output/print.ts",
    "cli/launch.ts",
  ])("refuses every hand-written KST and calendar-date form in %s, naming what to use", (file) => {
    const messages = BANNED.map(([source]) => messagesAt(file, source));

    expect(messages).toEqual(BANNED.map(([, named]) => [expect.stringContaining(named)]));
  });

  it("passes a sentence, an upstream's format, an example in a text, a written instant and an hour that is no offset", () => {
    const sources = [
      'export const message = "from must be YYYY-MM-DD";',
      'export const FEED_FORMAT = "YYYY-MM-DD HH:mm:ss";',
      'export const startAt = z.string().describe("Opens, as 2027-05-20T18:00:00+09:00");',
      "export const message = `must carry an explicit offset (e.g. +09:00)`;",
      "export const message = (name: string) => `${name} opens, as 2027-05-20T18:00:00+09:00`;",
      'export const CUTOFF = "2026-10-01T00:00:00+09:00";',
      'export const label = "Asia/Seoul is nine hours ahead";',
      "export const OPENS_AT_MINUTE = 9 * 60;",
      "export const CLOSES_AT_SEC = 29 * 3600;",
      'import Holidays from "date-holidays";',
    ];

    const messages = sources.map((source) => messagesAt("src/bus/x/bus-x.rules.ts", source));

    expect(messages).toEqual(sources.map(() => []));
  });

  it.each(["src/shared/x.util.ts", "src/bus/x/bus-x.rules.spec.ts", "cli/kinds/x.spec.ts"])("leaves %s out", (file) => {
    const messages = BANNED.flatMap(([source]) => messagesAt(file, source));

    expect(messages).toEqual([]);
  });
});

describe("the one require in src/", () => {
  const LOADER = "src/perimeter/perimeter-overlay.rules.ts";

  it("is the overlay loader's require of OVERLAY_ENTRY, built from its own folder", () => {
    const sources = sourceFiles().map((file) => ({ file, text: readSource(file) }));

    const requires = sources.flatMap(({ file, text }) => [...text.matchAll(/\brequire\(([^)]*)\)/g)].map((m) => `${file}: require(${m[1]})`));
    const disables = sources.flatMap(({ file, text }) => [...text.matchAll(/eslint-disable-next-line @typescript-eslint\/no-require-imports/g)].map(() => file));

    expect(requires).toEqual([`${LOADER}: require(OVERLAY_ENTRY)`]);
    expect(disables).toEqual([LOADER]);
    expect(readSource(LOADER)).toContain('export const OVERLAY_ENTRY = path.join(__dirname, "..", "private", "perimeter.overlay");');
  });
});
