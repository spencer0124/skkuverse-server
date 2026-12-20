import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.join(__dirname, "../../..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { private?: boolean; scripts: Record<string, string> };
const knip = JSON.parse(fs.readFileSync(path.join(root, "knip.json"), "utf8")) as { entry: string[] };

describe("the perimeter build (ADR 0023, D4)", () => {
  it("empties dist/ first, so a stale overlay entry from an earlier build cannot load", () => {
    const [clean, ...rest] = pkg.scripts.build!.split(" && ");
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "perimeter-build-"));
    const stale = path.join(scratch, "dist/src/private/perimeter.overlay.js");
    fs.mkdirSync(path.dirname(stale), { recursive: true });
    fs.writeFileSync(stale, "module.exports = {};");

    try {
      execFileSync("/bin/sh", ["-c", clean!], { cwd: scratch });

      expect(fs.existsSync(path.join(scratch, "dist"))).toBe(false);
      expect(rest[0]).toBe("tsc -p tsconfig.build.json");
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  it("names no overlay entry for knip", () => {
    expect(knip.entry.filter((entry) => /^src\/(?:private|perimeter\/current)\//.test(entry))).toEqual([]);
  });

  it("is a private package", () => {
    expect(pkg.private).toBe(true);
  });
});

function buildBlocks(yaml: string): string[] {
  return [...yaml.matchAll(/^( *)build:\n((?:\1 {2}.*\n)*)/gm)].map((m) => m[2]!.replace(new RegExp(`^${m[1]!} {2}`, "gm"), ""));
}

const read = (rel: string): string => fs.readFileSync(path.join(root, rel), "utf8");

describe("the overlay build context", () => {
  it("tracks no file under src/private/ and ignores what lands there", () => {
    const tracked = execFileSync("git", ["ls-files", "src/private"], { cwd: root, encoding: "utf8" });
    const ignored = spawnSync("git", ["check-ignore", "src/private/perimeter.overlay.ts"], { cwd: root, encoding: "utf8" });

    expect(tracked).toBe("");
    expect(ignored.stdout.trim()).toBe("src/private/perimeter.overlay.ts");
  });

  it("copies the perimeter-overlay context to src/private/ before the build", () => {
    const lines = read("Dockerfile").split("\n");
    const at = (line: string): number => lines.indexOf(line);

    const builder = at("FROM node:26-alpine AS builder");
    const source = at("COPY . .");
    const overlay = at("COPY --from=perimeter-overlay . src/private/");
    const build = at("RUN npm run build");

    expect([builder, source, overlay, build].every((i) => i >= 0)).toBe(true);
    expect(builder).toBeLessThan(source);
    expect(source).toBeLessThan(overlay);
    expect(overlay).toBeLessThan(build);
  });

  it("declares no stage the perimeter-overlay context could fall back to", () => {
    const stages = [...read("Dockerfile").matchAll(/^FROM\s.*\bAS\s+(\S+)\s*$/gim)].map((m) => m[1]!.toLowerCase());

    expect(stages).toEqual(["builder", "runtime"]);
  });

  it("labels the image with the overlay commit, `none` when the build names none", () => {
    const runtime = read("Dockerfile").split("AS runtime\n")[1] ?? "";

    expect(runtime).toContain("\nARG PERIMETER_OVERLAY_SHA\n");
    expect(runtime).toContain("\nENV PERIMETER_OVERLAY_SHA=${PERIMETER_OVERLAY_SHA:-none}\n");
    expect(runtime).toContain("\nLABEL org.skkuverse.perimeter-overlay=${PERIMETER_OVERLAY_SHA:-none}\n");
  });

  it("keeps a local overlay and the empty default out of the main context", () => {
    const entries = read(".dockerignore").split("\n");

    expect(entries).toEqual(expect.arrayContaining(["src/private", "perimeter-overlay.empty"]));
  });

  it("gives every compose build the overlay context, the empty folder by default, and the overlay commit", () => {
    const blocks = buildBlocks(read("docker-compose.yml"));

    const missing = blocks.filter(
      (block) =>
        !block.includes("additional_contexts:\n  perimeter-overlay: ${PERIMETER_OVERLAY_DIR:-./perimeter-overlay.empty}\n") ||
        !block.includes("\n  - PERIMETER_OVERLAY_SHA\n"),
    );

    expect(blocks).toHaveLength(2);
    expect(missing).toEqual([]);
  });

  it("holds no source in the empty default, so a build from it carries no entry", () => {
    const folder = path.join(root, "perimeter-overlay.empty");
    const files = fs.existsSync(folder) ? fs.readdirSync(folder) : [];

    expect(files).toEqual(["README.md"]);
  });
});

describe("the boot lines", () => {
  it("name the overlay build in both roles' boot events", () => {
    const main = read("src/main.ts");

    const fieldsByEvent = new Map(
      [...main.matchAll(/logger\.info\(\s*\{([^}]*)\}/g)].map((m) => [/event: "([^"]+)"/.exec(m[1]!)?.[1], m[1]!] as const),
    );

    for (const event of ["app.poller_mode", "app.started"]) {
      expect(fieldsByEvent.get(event)).toContain("overlayBuild: config.perimeter.overlayBuild");
    }
  });
});
