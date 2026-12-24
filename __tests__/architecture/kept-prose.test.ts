import { execFileSync } from "node:child_process";
import { ROOT } from "../helpers/architecture/ratchet";

const PROSE = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;

const KEPT: readonly RegExp[] = [
  /^(?:README|CLAUDE|CONTRIBUTING|SECURITY|CODE_OF_CONDUCT)\.md$/,
  /^\.github\/pull_request_template\.md$/,
  /^\.claude\/rules\/[^/]+\.md$/,
  /^docs\/decisions\/(?:\d{4}-[a-z0-9-]+|_template)\.md$/,
  /^docs\/reference\/miniapps-api\.md$/,
  /^perimeter-overlay\.empty\/README\.md$/,
  /^docs\/how-to\/(?:change-a-shuttle-timetable|configure-home|configure-map-overlays|edit-bus-stops|edit-runtime-data|raise-the-minimum-app-version|register-a-miniapp|resync-the-jongro-registry|run-the-server-locally|update-subway-timetables|verify-notices-changes)\.md$/,
];

const isProse = (file: string): boolean => file.startsWith("docs/") || PROSE.test(file);

export function strayProse(files: readonly string[]): string[] {
  return files.filter((file) => isProse(file) && !KEPT.some((kept) => kept.test(file)));
}

const trackedFiles = (): string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
    .split("\0")
    .filter((file) => file !== "");

describe("kept prose rule applies as specified", () => {
  it("passes a decision record, an entry file, an agent rule and the public protocol", () => {
    const kept = ["docs/decisions/0042-sample.md", "docs/decisions/_template.md", "README.md", ".claude/rules/tests.md", "docs/reference/miniapps-api.md", "src/bus/bus.rules.ts"];

    expect(strayProse(kept)).toEqual([]);
  });

  it.each([
    "docs/README.md",
    "docs/reference/logging.md",
    "docs/how-to/do-one-more-thing.md",
    "docs/explanation/bus-architecture.md",
    "docs/decisions/notes.md",
    "docs/diagram.svg",
    "NOTES.md",
    "src/bus/README.md",
    "cli/usage.txt",
  ])("rejects %s", (file) => {
    expect(strayProse([file])).toEqual([file]);
  });
});

describe("the tracked files", () => {
  it("hold no prose outside the kept kinds: write a check, a command or a decision record instead", () => {
    expect(strayProse(trackedFiles())).toEqual([]);
  });
});
