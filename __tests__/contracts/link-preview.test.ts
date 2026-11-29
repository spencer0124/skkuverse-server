/**
 * The server's zod mirror of the crawler's stored link preview (src/notices/link-previews/notices-link-previews.schema.ts)
 * against the vendored JSON Schema (contracts/consumed/link-preview.schema.json).
 *
 * Each fixture is judged by the vendored schema through Ajv and by the mirror. A value the crawler adds to `status`, a
 * key it renames, or a rule it tightens turns a verdict here. The mirror reads four keys and strips the rest, so the
 * differences from the schema are deliberate and pinned below:
 *   - an unknown key: the schema refuses it, the mirror strips it, as every reader of a crawler record does;
 *   - a key the mirror never reads (`url`, `finalUrl`, `reason`, `fetchedAt`, `attempts`): the schema requires it;
 *   - `title` and `siteName`: the schema requires them as a string or null, the mirror also takes them absent;
 *   - a status the schema does not list: the mirror keeps it open, so a status the crawler adds later parses.
 */
import Ajv2020 from "ajv/dist/2020";
import fs from "fs";
import path from "path";
import { storedLinkPreview } from "../../src/notices/link-previews/notices-link-previews.schema";

type Json = Record<string, unknown>;

const VENDORED = JSON.parse(fs.readFileSync(path.join(__dirname, "../../contracts/consumed/link-preview.schema.json"), "utf8")) as Json;
const schemaAccepts = new Ajv2020({ allErrors: true, validateFormats: false }).compile(VENDORED);
const mirrorAccepts = (preview: unknown): boolean => storedLinkPreview.safeParse(preview).success;

const URL = "https://example.com/event";
const OK = { _id: URL, url: URL, finalUrl: URL, title: "Info session", siteName: "Example", status: "ok", reason: null, fetchedAt: "2026-11-27T10:00:00.000Z", attempts: 1 };
const GENERIC = { ...OK, siteName: null, status: "generic", reason: "empty" };
const FAILED = { ...OK, finalUrl: null, title: null, siteName: null, status: "failed", reason: "http_404" };
const READ_KEYS = ["_id", "status", "title", "siteName"];
const without = (record: Json, key: string): Json => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const readOnly = (record: Json): Json => Object.fromEntries(Object.entries(record).filter(([name]) => READ_KEYS.includes(name)));
const schemaAt = (...keys: string[]): Json => keys.reduce<Json>((node, key) => node[key] as Json, VENDORED);

const WRITTEN: Array<[string, Json]> = [
  ["an ok preview", OK],
  ["an ok preview with no site name", { ...OK, siteName: null }],
  ["a generic preview with its title kept", { ...GENERIC, title: "Home" }],
  ["a failed preview", FAILED],
  ["a retried preview", { ...OK, attempts: 3, fetchedAt: "2026-11-27T19:00:00+09:00" }],
  ...(schemaAt("properties", "status").enum as string[]).map((status): [string, Json] => [`status ${status}`, { ...OK, status, reason: status === "ok" ? null : "empty", ...(status === "failed" ? { finalUrl: null, title: null, siteName: null, reason: "timeout" } : {}) }]),
  ...["empty", "site_name", "known_generic"].map((reason): [string, Json] => [`generic reason ${reason}`, { ...GENERIC, reason }]),
  ...["http_500", "timeout", "refused", "non_html", "too_many_redirects", "error", "parse_error"].map((reason): [string, Json] => [`failed reason ${reason}`, { ...FAILED, reason }]),
];

const BROKEN_BOTH: Array<[string, Json]> = [
  ["a preview with no _id", without(OK, "_id")],
  ["a preview with no status", without(OK, "status")],
  ["an empty _id", { ...OK, _id: "" }],
  ["a numeric _id", { ...OK, _id: 7 }],
  ["a status that is not a string", { ...OK, status: 1 }],
  ["a title that is a number", { ...OK, title: 3 }],
  ["a site name that is a number", { ...OK, siteName: 3 }],
];

describe("the link preview mirror accepts what the vendored schema accepts", () => {
  it.each(WRITTEN)("accepts %s and hands over the keys it reads", (_name, preview) => {
    // Arrange
    const stored = JSON.parse(JSON.stringify(preview)) as Json;

    // Act
    const parsed = storedLinkPreview.safeParse(stored);

    // Assert
    expect(schemaAccepts(stored)).toBe(true);
    expect(parsed.success && parsed.data).toEqual(readOnly(stored));
  });
});

describe("the link preview mirror refuses what the vendored schema refuses", () => {
  it.each(BROKEN_BOTH)("refuses %s", (_name, preview) => {
    // Act & Assert
    expect([schemaAccepts(preview), mirrorAccepts(preview)]).toEqual([false, false]);
  });
});

describe("the link preview mirror departs from the vendored schema only where it means to", () => {
  it("names the four keys it reads among the schema's required keys", () => {
    // Act & Assert
    expect(VENDORED.required).toEqual(expect.arrayContaining(READ_KEYS));
  });

  it("strips a key it does not know, which the schema refuses", () => {
    // Arrange
    const preview = { ...OK, score: 0.9 };

    // Act
    const parsed = storedLinkPreview.parse(preview);

    // Assert
    expect(schemaAccepts(preview)).toBe(false);
    expect(parsed).not.toHaveProperty("score");
  });

  it.each((VENDORED.required as string[]).filter((key) => !["_id", "status"].includes(key)))("reads a preview with no %s, which the schema requires", (key) => {
    // Arrange
    const preview = without(OK, key);

    // Act & Assert
    expect([schemaAccepts(preview), mirrorAccepts(preview)]).toEqual([false, true]);
  });

  it("reads a status the schema does not list", () => {
    // Arrange
    const preview = { ...OK, status: "blocked" };

    // Act & Assert
    expect([schemaAccepts(preview), mirrorAccepts(preview)]).toEqual([false, true]);
  });
});
