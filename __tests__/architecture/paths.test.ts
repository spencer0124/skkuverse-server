import fs from "fs";
import path from "path";
import { commentLines, commentsOf } from "../helpers/architecture/comments";
import { docPathOf, featureModules, parseDoc, rulesPathOf } from "../helpers/architecture/module-docs";
import { expectAllowlisted, ROOT } from "../helpers/architecture/ratchet";
import { escapeRegex } from "../../src/shared/regex.util";
import { dirsUnder, filesUnder, readSource, sourceFiles } from "../helpers/architecture/tree";

export function listedAssets(script: string): Map<string, string> {
  const code = script.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const pairs = [...code.matchAll(/\[\s*"(src\/[^"]+)",\s*"([^"]+)",?\s*\]/g)];
  return new Map(pairs.map((m) => [m[1]!, m[2]!]));
}

export function literalJsonReads(file: string, source: string): string[] {
  const dir = path.posix.dirname(file);
  return [...source.matchAll(/\bjoin\(\s*__dirname\s*((?:,\s*"[^"]+"\s*)+)\)/g)]
    .map((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((s) => s[1]!))
    .filter((segments) => segments.at(-1)!.endsWith(".json"))
    .map((segments) => path.posix.join(dir, ...segments));
}

const CITE = /src\/[\w./{},*<>@-]*/g;

function expandBraces(p: string): string[] {
  const m = p.match(/\{([^{}]*)\}/);
  if (!m) return [p];
  return m[1]!.split(",").flatMap((alt) => expandBraces(p.replace(m[0], alt)));
}

export function citedPaths(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(CITE)) {
    const before = line.slice(0, m.index);
    if (!/(?:^|[^\w/.-])(?:\.\.\/)*$/.test(before)) continue;
    const raw = m[0].replace(/[.,]+$/, "");
    if (/[*<>]/.test(raw)) continue;
    out.push(...expandBraces(raw));
  }
  return out;
}

const NAMED_PATH = /(?:<[\w-]+>|\{[\w,-]*\}|[\w.@$*:-])*(?:\/(?:<[\w-]+>|\{[\w,-]*\}|[\w.@$*:-])*)+/g;

export function deadFolders(line: string, home: string | undefined, folders: ReadonlySet<string>): string[] {
  const named = line.replace(/<br\s*\/?>/g, " ").match(NAMED_PATH) ?? [];
  return named
    .flatMap((token) => expandBraces(token.replace(/[.,:]+$/, "")))
    .flatMap((p) => {
      const parents = p.split("/").slice(0, -1);
      const first = parents[0]!;
      if (["", ".", ".."].includes(first) || first.startsWith("skkuverse")) return [];
      const stop = parents.findIndex((segment) => /[<*$]/.test(segment));
      const literal = parents.slice(0, stop === -1 ? undefined : stop).join("/");
      if (literal === "") return [];
      const isClaim = folders.has(first) || (home !== undefined && p.endsWith("/"));
      const isInside = (f: string): boolean => f === `src/${literal}` || (f.startsWith(`${home}/`) && f.endsWith(`/${literal}`));
      const resolves = folders.has(literal) || (home !== undefined && [...folders].some(isInside));
      return isClaim && !resolves ? [literal] : [];
    });
}

export function citedDocs(comment: string): string[] {
  return [...comment.matchAll(/(?:^|[^\w/.-])(docs\/[\w./-]+\.md)/g)].map((m) => m[1]!);
}

export interface CitedSection {
  doc: string;
  section: string;
  isAnchor: boolean;
}

const SECTION_CITE =
  /(?:^|[^\w/.-])(docs\/[\w./-]+\.md)(?:#([\w-]+)|\s?\(\s*"?([^")]+?)"?\s*\)|,\s*"([^"]+)"|\s?§\s?(\d+(?:\.\d+)*))/g;

export function citedSections(text: string): CitedSection[] {
  return [...text.replace(/\\"/g, '"').matchAll(SECTION_CITE)].map((m) => ({
    doc: m[1]!,
    section: (m[2] ?? m[3] ?? m[4] ?? m[5]!).trim(),
    isAnchor: m[2] !== undefined,
  }));
}

const NUMBERED_ID = /^\d+(?:\.\d+)*$/;

const slugOf = (heading: string): string =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

export function hasSection(headings: readonly string[], { section, isAnchor }: Pick<CitedSection, "section" | "isAnchor">): boolean {
  if (isAnchor) return headings.some((h) => slugOf(h) === section);
  const wanted = section.toLowerCase();
  const opensWithId = (h: string): boolean => NUMBERED_ID.test(section) && new RegExp(`^${escapeRegex(section)}(?:\\.|\\s)(?!\\d)`, "i").test(h);
  return headings.some((h) => h.trim().toLowerCase() === wanted || opensWithId(h.trim()));
}

function missingSections(file: string, texts: readonly string[]): string[] {
  return texts.flatMap(citedSections).flatMap((cite) => {
    if (!fs.existsSync(path.join(ROOT, cite.doc))) return [];
    const headings = parseDoc(readSource(cite.doc)).headings.map((h) => h.text);
    return hasSection(headings, cite) ? [] : [`${file}: ${cite.doc} (${cite.section})`];
  });
}

function scriptFiles(): string[] {
  return filesUnder("scripts").filter((f) => !f.startsWith("scripts/archive/") && /\.(?:js|json|py|sh|md)$/.test(f));
}

function docFiles(): string[] {
  return [
    ...filesUnder("docs").filter((f) => !f.startsWith("docs/archive/")),
    "CLAUDE.md",
    ...filesUnder(".claude/rules"),
  ].filter((f) => f.endsWith(".md"));
}

function existsAsFileOrModule(cited: string): boolean {
  return fs.existsSync(path.join(ROOT, cited)) || fs.existsSync(path.join(ROOT, `${cited}.ts`));
}

describe("path rules apply as specified", () => {
  it("reads the asset list", () => {
    const script = `const assets = [
      ["src/a/x.json", "dist/src/a/x.json"],
      [
        "src/b/y.json",
        "dist/src/b/y.json",
      ],
      // ["src/c/z.json", "dist/src/c/z.json"],
    ];`;
    expect([...listedAssets(script)]).toEqual([
      ["src/a/x.json", "dist/src/a/x.json"],
      ["src/b/y.json", "dist/src/b/y.json"],
    ]);
  });

  it("finds literal JSON reads and skips dynamic ones", () => {
    const source = [
      'fs.readFileSync(path.join(__dirname, "schedule-stops.json"), "utf8")',
      'readFileSync(join(__dirname, "config", "a.json"), "utf8")',
      "fs.readFileSync(path.join(__dirname, ...segments))",
      'path.join(__dirname, "config", fileName)',
    ].join("\n");
    expect(literalJsonReads("src/bus/stops/bus-stops.config.ts", source)).toEqual([
      "src/bus/stops/schedule-stops.json",
      "src/bus/stops/config/a.json",
    ]);
  });

  it.each([
    ["see `src/main.ts`.", ["src/main.ts"]],
    ["[link](../../src/infra/db.ts#L10)", ["src/infra/db.ts"]],
    ["`src/notices/{sources,categories}.json`", ["src/notices/sources.json", "src/notices/categories.json"]],
    ["src/infra/config.ts:42", ["src/infra/config.ts"]],
    ["`src/**/*.spec.ts` and `src/<module>/`", []],
    ["apps/mobile/src/features and https://x.dev/blob/main/src/a.ts", []],
  ])("cites %j as %j", (line, expected) => {
    expect(citedPaths(line)).toEqual(expected);
  });

  const FOLDERS: ReadonlySet<string> = new Set([
    "__tests__",
    "__tests__/nest",
    "src",
    "src/bus",
    "src/bus/eta",
    "src/bus/eta/live",
    "src/bus/realtime",
    "src/bus/realtime/hssc",
    "src/journey",
    "src/map",
    "src/map/campus",
  ]);

  it.each([
    ["a folder", "under `__tests__/ratchets/`", ["__tests__/ratchets"]],
    ["the folder of a file", "`__tests__/ratchets/rule.json`", ["__tests__/ratchets"]],
    ["a glob, up to its last literal folder", "`src/gone/**` and `src/**/*.spec.ts`", ["src/gone"]],
    ["a placeholder, up to its last literal folder", "`__tests__/gone/<module>/` and `__tests__/nest/<module>/fixtures/`", ["__tests__/gone"]],
    ["each branch of a brace", "`src/{bus,gone}/`", ["src/gone"]],
    ["no URL, link, other repository or line break", "`GET /x/:id/:key`, ../how-to/a.md, `skkuverse-app/apps/x/`, up[\"campus<br/>map\"]", []],
    ["no relative folder where the doc has no module", "a `controller/` folder", []],
  ])("in any doc, reads %s", (_case, line, expected) => {
    expect(deadFolders(line, undefined, FOLDERS)).toEqual(expected);
  });

  it.each([
    ["a sub-module at any depth", "`eta/` (with `live/`), `eta/live/` and `hssc/`", []],
    ["a folder written from src/", "no door yet under `bus/eta/`", []],
    ["a sub-module the module lacks", "`eta/`, `overview/` and `campus/`", ["overview", "campus"]],
    ["a label inside a flowchart", "|\"live/, smart/: fixed runs\"|", ["smart"]],
    ["no word pair with a slash", "a `text/html` page in Asia/Seoul", []],
  ])("in a module doc, reads %s", (_case, line, expected) => {
    expect(deadFolders(line, "src/bus", FOLDERS)).toEqual(expected);
  });

  it.each([
    ["// Why: docs/decisions/0006-building-search-relevance-ranking.md.", ["docs/decisions/0006-building-search-relevance-ranking.md"]],
    ["/** See docs/explanation/map-architecture.md#campus-shapes */", ["docs/explanation/map-architecture.md"]],
    ["// apps/web/docs/x.md and map-architecture.md", []],
  ])("a comment %j cites %j", (comment, expected) => {
    expect(citedDocs(comment)).toEqual(expected);
  });
});

describe("section citations apply as specified", () => {
  it.each([
    ["// SEE: docs/explanation/map-architecture.md (Caching): an ops change", { doc: "docs/explanation/map-architecture.md", section: "Caching", isAnchor: false }],
    ['/** SEE: docs/explanation/map-architecture.md ("Campus shapes"): a layer */', { doc: "docs/explanation/map-architecture.md", section: "Campus shapes", isAnchor: false }],
    ['// field on buildings: docs/explanation/map-architecture.md, "Campus shapes".', { doc: "docs/explanation/map-architecture.md", section: "Campus shapes", isAnchor: false }],
    ["// SEE: docs/reference/event-places.md §2 for each field", { doc: "docs/reference/event-places.md", section: "2", isAnchor: false }],
    ['"_about": "docs/reference/map-overlays-api.md, \\"How to author\\""', { doc: "docs/reference/map-overlays-api.md", section: "How to author", isAnchor: false }],
    ["/** See docs/explanation/map-architecture.md#campus-shapes */", { doc: "docs/explanation/map-architecture.md", section: "campus-shapes", isAnchor: true }],
  ])("reads %j", (text, expected) => {
    expect(citedSections(text)).toEqual([expected]);
  });

  it("reads no section from a bare pointer or a path that is not a doc", () => {
    expect(citedSections("// SEE: docs/decisions/0006-x.md: why the tiers. And apps/docs/x.md (Y).")).toEqual([]);
  });

  const HEADINGS = ["Map Architecture", "Structure", "2. `places` — one place", "5. Authoring", "5.1 The old keys", "6.2 The window — and the kill switch"];

  it.each([
    ["the exact text, ignoring case", "structure"],
    ["a heading with code spans", "2. `places` — one place"],
    ["a section number", "2"],
    ["a subsection number", "6.2"],
    ["a section number whose subsections exist too", "5"],
  ])("finds %s", (_case, section) => {
    expect(hasSection(HEADINGS, { section, isAnchor: false })).toBe(true);
  });

  it.each([
    ["a heading the doc lacks", "Caching"],
    ["a prefix that is not a numbered id", "Map"],
    ["a section number with no heading of its own", "6"],
    ["a subsection number that does not exist", "5.3"],
  ])("misses %s", (_case, section) => {
    expect(hasSection(HEADINGS, { section, isAnchor: false })).toBe(false);
  });

  it("matches an anchor against each heading's slug", () => {
    expect(hasSection(["Campus shapes", "6.2 The window"], { section: "campus-shapes", isAnchor: true })).toBe(true);
    expect(hasSection(["Campus shapes", "6.2 The window"], { section: "62-the-window", isAnchor: true })).toBe(true);
    expect(hasSection(["Campus shapes"], { section: "caching", isAnchor: true })).toBe(false);
  });
});

describe("JSON assets", () => {
  const listed = listedAssets(readSource("scripts/copy-build-assets.js"));

  it("every JSON file under src/ is copied by copy-build-assets.js, to the same path under dist/", () => {
    const json = filesUnder("src").filter((f) => f.endsWith(".json"));
    expectAllowlisted("assets-listed", [
      ...json.filter((f) => !listed.has(f)).map((f) => `${f}: not listed`),
      ...[...listed]
        .filter(([src, dest]) => dest !== `dist/${src}`)
        .map(([src, dest]) => `${src}: copied to ${dest}`),
      ...[...listed.keys()]
        .filter((src) => !fs.existsSync(path.join(ROOT, src)))
        .map((src) => `${src}: listed but missing`),
    ]);
  });

  it("every literal path.join(__dirname, ...json) names a listed file", () => {
    expectAllowlisted(
      "assets-read",
      sourceFiles().flatMap((f) =>
        literalJsonReads(f, readSource(f))
          .filter((json) => !listed.has(json))
          .map((json) => `${f}: ${json}`),
      ),
    );
  });
});

describe("docs", () => {
  it("cite only src/ paths that exist", () => {
    const stale = docFiles().flatMap((doc) =>
      readSource(doc)
        .split("\n")
        .flatMap(citedPaths)
        .filter((p) => !existsAsFileOrModule(p))
        .map((p) => `${doc}: ${p}`),
    );
    expectAllowlisted("docs-paths", stale);
  });

  it("name only folders that exist, in the rule files and the module architecture docs", () => {
    const folders = new Set(dirsUnder("."));
    const homes = new Map(featureModules().flatMap((m) => [docPathOf(m), rulesPathOf(m)].map((doc) => [doc, `src/${m}`] as const)));
    const docs = [...filesUnder(".claude/rules"), ...filesUnder("docs/explanation").filter((f) => f.endsWith("-architecture.md"))];

    const dead = docs.flatMap((doc) =>
      readSource(doc)
        .split("\n")
        .flatMap((line) => deadFolders(line, homes.get(doc), folders))
        .map((folder) => `${doc}: ${folder}/`),
    );

    expect(homes.size).toBeGreaterThan(1);
    expectAllowlisted("doc-folders", dead);
  });

  it("are cited from src/ comments and scripts/ only by sections they have", () => {
    const fromSrc = sourceFiles().map((file) => [file, commentsOf(file, readSource(file)).map((c) => commentLines(c).join(" "))] as const);
    const fromScripts = scriptFiles().map((file) => [file, readSource(file).split("\n")] as const);

    const missing = [...fromSrc, ...fromScripts].flatMap(([file, texts]) => missingSections(file, texts));

    expectAllowlisted("doc-sections", missing);
  });

  it("are cited from src/ comments only by paths that exist", () => {
    const stale = sourceFiles().flatMap((file) =>
      commentsOf(file, readSource(file))
        .flatMap((c) => citedDocs(c.raw))
        .filter((doc) => !fs.existsSync(path.join(ROOT, doc)))
        .map((doc) => `${file}: ${doc}`),
    );
    expectAllowlisted("src-docs-paths", stale);
  });
});

describe("scripts", () => {
  it("cite only src/ paths that exist", () => {
    const stale = scriptFiles().flatMap((file) =>
      readSource(file)
        .split("\n")
        .flatMap(citedPaths)
        .filter((p) => !existsAsFileOrModule(p))
        .map((p) => `${file}: ${p}`),
    );

    expectAllowlisted("scripts-paths", stale);
  });
});
