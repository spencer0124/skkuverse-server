import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { refuse, Stop } from "./output/answer";
import type { Launch } from "./session";

const REMOTE = "origin";
const TAGS = "server/prod/";
/** An annotated tag has a second line, whose hash is the commit and not the tag. */
const PEELED = "^{}";
const GIT_TIMEOUT_MS = 60_000;
const CODE = ["cli", "src", "package.json", "tsconfig.json", ":(exclude)*.spec.ts"];

type Release = NonNullable<Launch["release"]>;

function git(checkout: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: checkout,
    encoding: "utf8",
    timeout: GIT_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

function fromRemote(checkout: string, args: string[]): string {
  try {
    return git(checkout, args);
  } catch {
    throw new Stop({ answer: "failed", why: `the git remote "${REMOTE}" did not answer, so the released rules are unknown and production is not touched` });
  }
}

/** The newest name wins, not the newest commit: a rollback tags an older commit again. */
function latestRelease(checkout: string): Release {
  const lines = fromRemote(checkout, ["ls-remote", "--tags", "--sort=-v:refname", REMOTE, `${TAGS}*`]).split("\n").filter(Boolean);
  const refs = lines.map((line) => line.split("\t") as [string, string]);
  const newest = refs.find(([, ref]) => !ref.endsWith(PEELED))?.[1];
  if (newest === undefined) throw refuse({ why: `no release is tagged ${TAGS}* on the git remote "${REMOTE}", so the live server's rules are unknown and production is not touched` });
  const [commit] = refs.find(([, ref]) => ref === `${newest}${PEELED}`) ?? refs.find(([, ref]) => ref === newest) ?? [""];
  return { tag: newest.replace("refs/tags/", ""), commit };
}

const hasCommit = (checkout: string, commit: string): boolean => {
  try {
    git(checkout, ["cat-file", "-e", `${commit}^{commit}`]);
    return true;
  } catch {
    return false;
  }
};

/** The folder of the newest release's code, unpacked once under the checkout so that its `node_modules` serves it. */
export function releasedCode(checkout: string): Release & { dir: string } {
  const release = latestRelease(checkout);
  const released = path.join(checkout, ".data", "released");
  const dir = path.join(released, release.commit);
  if (fs.existsSync(dir)) return { ...release, dir };
  if (!hasCommit(checkout, release.commit)) {
    fromRemote(checkout, ["-c", "gc.auto=0", "-c", "maintenance.auto=false", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", REMOTE, `refs/tags/${release.tag}`]);
  }
  const unpacking = path.join(released, `.${release.commit}-${randomUUID()}`);
  fs.mkdirSync(unpacking, { recursive: true });
  const archive = `${unpacking}.tar`;
  try {
    git(checkout, ["archive", "--format=tar", `--output=${archive}`, release.commit, "--", ...CODE]);
    execFileSync("tar", ["-xf", archive, "-C", unpacking]);
    fs.renameSync(unpacking, dir);
  } catch (error) {
    fs.rmSync(unpacking, { recursive: true, force: true });
    if (!fs.existsSync(dir)) throw refuse({ why: `the release ${release.tag} holds no data CLI this checkout can start (${(error as NodeJS.ErrnoException).code ?? "git archive failed"})` });
  } finally {
    fs.rmSync(archive, { force: true });
  }
  return { ...release, dir };
}
