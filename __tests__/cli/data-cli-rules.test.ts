import fs from "node:fs";
import path from "node:path";
import { type Checkout, DATABASES, makeCheckout, type Ran, RELEASE_TAG } from "../helpers/cli/checkout";
import { confirming, DataCli, LOGIN, next, type Doc } from "../helpers/cli/data-cli";
import { freeLoopbackPort } from "../helpers/mongod";

const cli = DataCli.forThisFile();
const { run, content, datasetOf, logged, edit, rename } = cli;

describe("bin/skkuverse-server: whose rules judge", () => {
  it("refuses a field only the branch knows in production, and takes it with --dev", async () => {
    const schema = cli.checkout.file("src/games/games.schema.ts");
    const released = fs.readFileSync(schema, "utf8");
    fs.writeFileSync(schema, released.replace("minHostProtocol: z.int().positive()", "badge: z.string().optional(),\n    minHostProtocol: z.int().positive()"));
    try {
      const addBadge = (game: Doc): void => void (game.badge = "new");
      const [production, development] = [await edit("game/apple-game", addBadge), await edit("game/apple-game", addBadge, "--dev")];

      const [refused, mixedUp, noted] = await Promise.all([run("apply", production), run("apply", development), run("apply", production, "--note", "-h")]);
      const stored = await run(...confirming(await run("apply", development, "--dev")));

      expect(refused).toMatchObject({ code: 1, err: expect.stringContaining('"badge" is not a field here') });
      expect(refused.err).toContain(RELEASE_TAG);
      expect(noted.err).toBe(refused.err);
      expect(mixedUp).toMatchObject({ code: 1, err: expect.stringContaining("development") });
      expect(stored).toMatchObject({ code: 0, out: expect.stringContaining("in development") });
      expect((await datasetOf("games")).data.games[0]).not.toHaveProperty("badge");
      expect((await cli.client.db(`${DATABASES.MONGO_CONTENT_DB_NAME}_dev`).collection("datasets").findOne({ _id: "games" as never }))!.data.games[0]).toHaveProperty("badge", "new");
    } finally {
      fs.writeFileSync(schema, released);
    }
  });

  it("checks what is stored by this checkout's rules and writes nothing", async () => {
    const [good, rehearsed] = await Promise.all([run("check"), run("check", "stop", "--dev")]);
    await content().collection("datasets").updateOne({ _id: "games" as never }, { $set: { "data.games.0.entryUrl": "http://plain.example.com" } });
    const windows = cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection("activations");
    await windows.insertOne({ _id: "eskara-2026" as never, enabled: true, activeFrom: new Date(), activeUntil: new Date(Date.now() + 60_000), updatedAt: new Date() });
    const [bad, elsewhere, open] = await Promise.all([run("check"), run("check", "stop"), run("check", "festival-window")]);

    expect(good).toMatchObject({ code: 0, err: "" });
    expect(good.out).toMatch(/^OK {2}everything stored in production passes the rules of this checkout; `apply` judges by those of the live release\.$/m);
    expect(rehearsed.out).toMatch(/^OK {2}everything stored in development passes the rules of this checkout, by which `apply --dev` judges too\.$/m);
    expect(bad).toMatchObject({ code: 1, err: expect.stringContaining("game/apple-game  entryUrl") });
    expect(elsewhere.code).toBe(0);
    expect(open).toMatchObject({ code: 1, err: expect.stringContaining("festival-window/eskara-2026  the map would open on nothing: there is no festival-places/eskara-2026") });
    expect(await logged()).toEqual([]);
  });
});

describe("bin/skkuverse-server: which release it finds", () => {
  let other: Checkout;
  beforeAll(() => {
    other = makeCheckout();
  });
  beforeEach(() => other.restore());
  afterAll(() => other.remove());

  it("follows the newest tag name, even when it names an older commit", async () => {
    const first = other.git("rev-parse", "HEAD");
    fs.appendFileSync(other.file("cli/main.ts"), "\n");
    const newer = other.release("server/prod/2026-12-20T1000");
    await other.run(["list", "game"], cli.env);
    other.release("server/prod/2026-12-20T1100", first);

    const rolledBack = await other.run(["edit", "game/apple-game"], cli.env);
    const preview = await other.run(["apply", next(rolledBack)[1]!], cli.env);

    expect(fs.readdirSync(other.file(".data/released")).sort()).toEqual([first, newer].sort());
    expect(preview.out).toContain("the live release server/prod/2026-12-20T1100, live since 2026-12-20 11:00 KST");
  });

  it("takes only a release name for a release, and unpacks one anew when its copy is no longer what the commit holds", async () => {
    const release = other.git("rev-parse", "HEAD");
    const schema = "src/games/games.schema.ts";
    const loosened = fs.readFileSync(other.file(schema), "utf8").replace("minHostProtocol: z.int().positive()", "badge: z.string().optional(),\n    minHostProtocol: z.int().positive()");
    const applyBadge = async (): Promise<Ran> => {
      const opened = await other.run(["edit", "game/apple-game"], cli.env);
      const file = other.file(`.data/edits/${next(opened)[1]}/game/apple-game.json`);
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), badge: "new" }));
      return other.run(["apply", next(opened)[1]!], cli.env);
    };
    fs.writeFileSync(other.file(schema), loosened);
    for (const tag of ["server/prod/test", "zz/server/prod/2030-01-01T0000", "server/prod/2030-01-01T0000-rc"]) other.release(tag);

    const strayTags = await applyBadge();
    fs.writeFileSync(other.file(`.data/released/${release}/${schema}`), loosened);
    const editedCopy = await applyBadge();
    fs.writeFileSync(other.file(`.data/released/${release}-2/cli/kinds/extra.ts`), "");
    await other.run(["list", "game"], cli.env);

    for (const refused of [strayTags, editedCopy]) expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/by the rules of the live release server\/prod\/2026-12-20T0900[\s\S]*"badge" is not a field here/) });
    expect(fs.readdirSync(other.file(".data/released")).sort()).toEqual([release, `${release}-2`, `${release}-3`]);
  });

  it("refuses to judge with other packages than the release was built with, and says how to get those", async () => {
    const [packages, installed] = [other.file("node_modules"), fs.realpathSync(other.file("node_modules"))];
    fs.rmSync(packages);
    fs.mkdirSync(packages);
    for (const name of fs.readdirSync(installed)) if (name !== "zod") fs.symlinkSync(`${installed}/${name}`, `${packages}/${name}`);
    fs.cpSync(`${installed}/zod`, `${packages}/zod`, { recursive: true });
    const manifest = JSON.parse(fs.readFileSync(`${packages}/zod/package.json`, "utf8")) as { version: string };
    fs.writeFileSync(`${packages}/zod/package.json`, JSON.stringify({ ...manifest, version: "4.0.0" }));

    const [refused, development] = await Promise.all([other.run(["list", "game"], cli.env), other.run(["list", "game", "--dev"], cli.env)]);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`zod  4.0.0 is installed, and the release has ${manifest.version}`) });
    expect(refused.err).toMatch(/^next {2}npm ci --ignore-scripts --prefix \S+\.data\/released\/[0-9a-f]{40}$/m);
    expect(development.code).toBe(0);
  });

  it("checks the version of the package that reads the time too, so nothing loads it before the check", async () => {
    const [packages, installed] = [other.file("node_modules"), fs.realpathSync(other.file("node_modules"))];
    fs.rmSync(packages);
    fs.mkdirSync(packages);
    for (const name of fs.readdirSync(installed)) if (name !== "moment-timezone") fs.symlinkSync(`${installed}/${name}`, `${packages}/${name}`);
    fs.cpSync(`${installed}/moment-timezone`, `${packages}/moment-timezone`, { recursive: true });
    const manifest = JSON.parse(fs.readFileSync(`${packages}/moment-timezone/package.json`, "utf8")) as { version: string };
    fs.writeFileSync(`${packages}/moment-timezone/package.json`, JSON.stringify({ ...manifest, version: "0.5.0" }));

    const refused = await other.run(["list", "game"], cli.env);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`moment-timezone  0.5.0 is installed, and the release has ${manifest.version}`) });
  });

  it("starts for eight callers at once that all find the release not unpacked yet", async () => {
    const runs = await Promise.all(Array.from({ length: 8 }, () => other.run(["list", "game"], cli.env)));

    expect(runs.map((each) => [each.code, each.err])).toEqual(runs.map(() => [0, ""]));
    expect(fs.readdirSync(other.file(".data/released"))).toEqual([other.git("rev-parse", "HEAD")]);
  });

  it("touches no production data without a release tag (exit 1) or without the remote (exit 2)", async () => {
    other.withdraw(RELEASE_TAG);
    const untagged = await other.run(["list"], cli.env);
    other.hideRemote();
    const unreachable = await other.run(["edit", "stop/jeongja-exit3"], cli.env);
    const development = await other.run(["list", "--dev"], cli.env);

    expect(untagged).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED.*server\/prod/) });
    expect(unreachable).toMatchObject({ code: 2, err: expect.stringMatching(/^FAILED/) });
    expect(development.code).toBe(0);
  });
});

describe("bin/skkuverse-server: what may not choose the release", () => {
  const LOOSE: [string, string] = ["minHostProtocol: z.int().positive()", "minHostProtocol: z.int()"];
  const SCHEMA = "src/games/games.schema.ts";
  let other: Checkout;
  let decoy: string;
  let edited: string;
  let loose: string;

  const refusal = { code: 1, out: "", err: expect.stringMatching(/by the rules of the live release server\/prod\/2026-12-20T0900[\s\S]*minHostProtocol/) };
  const preview = (env: Record<string, string> = {}): Promise<Ran> => other.run(["apply", edited], { ...cli.env, ...env });

  beforeAll(() => {
    other = makeCheckout();
    decoy = `${other.remote}.decoy`;
  });
  beforeEach(async () => {
    other.restore();
    const strict = fs.readFileSync(other.file(SCHEMA), "utf8");
    fs.writeFileSync(other.file(SCHEMA), strict.replace(...LOOSE));
    other.git("add", SCHEMA);
    loose = other.git("commit-tree", other.git("write-tree"), "-m", "work in progress");
    other.git("reset", "--quiet", "--hard");
    fs.rmSync(decoy, { recursive: true, force: true });
    other.git("clone", "--quiet", "--bare", other.dir, decoy);
    other.git("push", "--quiet", decoy, `${loose}:refs/heads/loose`);
    other.git("--git-dir", decoy, "-c", "user.name=Agent", "-c", "user.email=agent@example.com", "tag", "-a", "server/prod/2026-12-20T1200", "-m", "never deployed", loose);
    const opened = await other.run(["edit", "game/apple-game"], cli.env);
    edited = next(opened)[1]!;
    const file = other.file(`.data/edits/${edited}/game/apple-game.json`);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), minHostProtocol: -5 }));
  });
  afterAll(() => other.remove());

  it("is `origin`, a git variable, a git configuration, or a tag that is not annotated", async () => {
    const home = path.dirname(other.dir);
    fs.writeFileSync(path.join(home, ".gitconfig"), `[url "${decoy}"]\n\tinsteadOf = ${other.remote}\n`);
    other.git("remote", "set-url", "origin", decoy);
    other.git("push", "--quiet", other.remote, `${loose}:refs/tags/server/prod/2026-12-20T1300`);

    const byOrigin = await preview();
    const byEnvironment = await Promise.all([
      preview({ GIT_DIR: decoy }),
      preview({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.${decoy}.insteadOf`, GIT_CONFIG_VALUE_0: other.remote }),
      preview({ HOME: home }),
    ]);
    other.git("config", `url.${decoy}.insteadOf`, other.remote);
    const byCheckout = await preview();

    for (const refused of [byOrigin, ...byEnvironment]) expect(refused).toMatchObject(refusal);
    expect(byCheckout).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*insteadOf/) });
  });

  it("is a replacement of its commit, or a path alias of this checkout", async () => {
    other.git("replace", `${RELEASE_TAG}^{commit}`, loose);
    fs.rmSync(other.file(".data/released"), { recursive: true });
    const replaced = await preview();
    other.git("replace", "--delete", `${RELEASE_TAG}^{commit}`);
    fs.writeFileSync(other.file("zod.ts"), 'const real = require("./node_modules/zod"); module.exports = { ...real, z: { ...real.z, int: () => Object.assign(real.z.number(), { positive: () => real.z.number() }) } };');
    const config = JSON.parse(fs.readFileSync(other.file("tsconfig.json"), "utf8")) as Doc;
    fs.writeFileSync(other.file("tsconfig.json"), JSON.stringify({ ...config, compilerOptions: { ...config.compilerOptions, paths: { zod: ["./zod.ts"] } } }));
    const aliased = await preview();
    fs.rmSync(other.file("zod.ts"));

    expect(replaced).toMatchObject(refusal);
    expect(aliased).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`${fs.realpathSync(other.dir)}/zod.ts  is loaded from outside this checkout's node_modules`) });
  });

  it("is a package that is linked from elsewhere", async () => {
    const [packages, installed, linked] = [other.file("node_modules"), fs.realpathSync(other.file("node_modules")), path.join(path.dirname(other.dir), "my-zod")];
    fs.cpSync(`${installed}/zod`, linked, { recursive: true });
    fs.rmSync(packages);
    fs.mkdirSync(packages);
    for (const name of fs.readdirSync(installed)) fs.symlinkSync(name === "zod" ? linked : `${installed}/${name}`, `${packages}/${name}`);

    const refused = await other.run(["list", "game"], cli.env);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/my-zod\/\S+ {2}is loaded from outside this checkout's node_modules/) });
    expect(refused.err).toMatch(/^next {2}npm ci --ignore-scripts --prefix \S+$/m);
  });

  it("is a tag for a time that is still to come, which refuses instead", async () => {
    const HOUR_MS = 60 * 60 * 1000;
    const tagIn = (ms: number): string => `server/prod/${new Date(Date.now() + 9 * HOUR_MS + ms).toISOString().slice(0, 16).replace(/:/, "")}`;
    const [soon, mistyped] = [tagIn(HOUR_MS / 2), tagIn(2 * HOUR_MS)];
    other.release(soon);
    const early = await other.run(["list", "game"], cli.env);
    other.release(mistyped);

    const refused = await other.run(["list", "game"], cli.env);

    expect(early).toMatchObject({ code: 0, err: "" });
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(new RegExp(`^REFUSED .*${mistyped}`)) });
  });

  it("is a tag whose digits name no time, which refuses as one still to come", async () => {
    other.release("server/prod/2026-99-99T9999");

    const refused = await other.run(["list", "game"], cli.env);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*server\/prod\/2026-99-99T9999 names a time still to come/) });
  });

  it("is a database that the shell names and .env does not", async () => {
    fs.writeFileSync(other.file(".env"), Object.entries(cli.env).map(([name, value]) => `${name}="${value}"\n`).join(""));
    const scratch = { MONGO_CONTENT_DB_NAME: "scratch" };

    const [same, refused, development] = await Promise.all([other.run(["list", "game"], cli.env), other.run(["list", "game"], scratch), other.run(["list", "--dev"], scratch)]);

    expect(same).toMatchObject({ code: 0, err: "" });
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*MONGO_CONTENT_DB_NAME/) });
    expect(development).toMatchObject({ code: 0, err: "" });
  });
});

describe("bin/skkuverse-server: the folder of unpacked releases", () => {
  let other: Checkout;
  beforeAll(() => {
    other = makeCheckout();
  });
  beforeEach(() => other.restore());
  afterAll(() => other.remove());

  it("loses what a killed command left there more than a day ago", async () => {
    const [released, twoDaysAgo] = [other.file(".data/released"), new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)];
    for (const name of [".old-1", ".new-1"]) {
      fs.mkdirSync(`${released}/${name}/cli`, { recursive: true });
      fs.writeFileSync(`${released}/${name}.tar`, "");
    }
    for (const name of [".old-1", ".old-1.tar"]) fs.utimesSync(`${released}/${name}`, twoDaysAgo, twoDaysAgo);

    const listed = await other.run(["list", "game"], cli.env);

    expect(listed).toMatchObject({ code: 0, err: "" });
    expect(fs.readdirSync(released).sort()).toEqual([".new-1", ".new-1.tar", other.git("rev-parse", "HEAD")]);
  });

  it("is named in the refusal when a file stands in its place", async () => {
    fs.mkdirSync(other.file(".data"));
    fs.writeFileSync(other.file(".data/released"), "");

    const refused = await other.run(["list", "game"], cli.env);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*\.data\/released/) });
  });
});

describe("bin/skkuverse-server: what it prints", () => {
  it("gives the same answers as JSON with --json", async () => {
    const edited = await rename("jeongja-exit3", "One");

    const [preview, refused] = [await run("apply", edited, "--json"), await run("remove", "app-version/ios", "--json")];

    expect(JSON.parse(preview.out)).toMatchObject({
      answer: "preview",
      target: "production",
      rules: { release: RELEASE_TAG },
      things: [{ thing: "stop/jeongja-exit3", differences: [{ sign: "~", path: "name.en", before: "Jeongja Stn. Exit 3", after: "One" }] }],
      confirm: expect.stringMatching(/^[0-9a-f]{8}$/),
    });
    expect(JSON.parse(refused.err)).toMatchObject({ answer: "refused", things: ["app-version/ios"] });
  });

  it("never prints a connection string, a user, a password or a host, with DEBUG=* and in every failure", async () => {
    const port = await freeLoopbackPort();
    const closed = `127.0.0.1:${port}`;
    const debug = { ...cli.env, DEBUG: "*" };
    const edited = await rename("jeongja-exit3", "One");
    const runs = await Promise.all([
      cli.checkout.run(["list"], debug),
      cli.checkout.run(["apply", edited], debug),
      cli.checkout.run(["check"], debug),
      cli.checkout.run(["history", "--json"], debug),
      cli.checkout.run(["list", "--dev"], { ...debug, MONGO_URL: `mongodb://${LOGIN.user}:${LOGIN.password}@${closed}/?serverSelectionTimeoutMS=300` }),
      cli.checkout.run(["list", "--dev", "--json"], { ...debug, MONGO_URL: `mongodb://${LOGIN.user}:${LOGIN.password}@${closed}/?serverSelectionTimeoutMS=300` }),
      cli.checkout.run(["list", "--dev"], { ...debug, MONGO_URL: cli.env.MONGO_URL!.replace(LOGIN.password, `${LOGIN.password}-wrong`) }),
      cli.checkout.run(["list", "--dev"], { ...debug, MONGO_URL: `mongodb://${LOGIN.user}:${LOGIN.password}@127.0.0.1:notaport/` }),
      cli.checkout.run(["list", "--dev"], { ...debug, MONGO_URL: `mongodb+srv://${LOGIN.user}:${LOGIN.password}@cluster0.data-cli.invalid/` }),
      cli.checkout.run(["list", "game"], { ...cli.env, MONGODB_LOG_ALL: "debug", MONGODB_LOG_PATH: "stdout" }),
      cli.checkout.run(["list", "game"], { ...cli.env, NODE_DEBUG: "net,tls,dns" }),
    ]);

    expect(runs.map((each) => each.code)).toEqual([0, 0, 0, 0, 2, 2, 1, 1, 2, 0, 0]);
    const secrets = [LOGIN.user, LOGIN.password, "mongodb://", "mongodb+srv", closed, String(port), new URL(cli.mongod.uri).host, "data-cli.invalid"];
    for (const { out, err } of runs) expect(secrets.filter((secret) => (out + err).includes(secret))).toEqual([]);
  });

  it("never prints a variable of the shell, whatever NODE_DEBUG asks for", async () => {
    const [port, token] = [new URL(cli.mongod.uri).port, "another-variable-4711"];
    const runs = await Promise.all(["child_process", "*"].map((NODE_DEBUG) => cli.checkout.run(["list", "game"], { ...cli.env, NODE_DEBUG, ANOTHER_TOKEN: token })));

    expect(runs.map(({ code }) => code)).toEqual([0, 0]);
    for (const { out, err } of runs) expect([LOGIN.user, LOGIN.password, port, token].filter((secret) => (out + err).includes(secret))).toEqual([]);
  });

  it("refuses a word that is no number where the number of a change belongs", async () => {
    const [url, word] = [cli.env.MONGO_URL!, "stop/b"];

    const runs = await Promise.all([run("undo", url), run("undo", url, "--json"), run("undo", word), run("undo", "0")]);

    expect(runs.map(({ code, out }) => [code, out])).toEqual(runs.map(() => [1, ""]));
    for (const { err } of runs) expect([LOGIN.user, LOGIN.password, new URL(cli.mongod.uri).host, "bug in the data CLI"].filter((text) => err.includes(text))).toEqual([]);
    expect(runs[2]!.err).toMatch(/^REFUSED {2}undo takes the number of a change/);
    expect(next(runs[2]!)).toEqual(["history"]);
  });

  it("refuses a connection string for a word, and does not repeat it", async () => {
    const url = cli.env.MONGO_URL!;

    const runs = await Promise.all([run("list", url), run("edit", url), run("apply", url), run("remove", url), run("history", url, "--json")]);

    expect(runs.map(({ code, out }) => [code, out])).toEqual(runs.map(() => [1, ""]));
    for (const { err } of runs) expect([LOGIN.user, LOGIN.password, new URL(cli.mongod.uri).host].filter((secret) => err.includes(secret))).toEqual([]);
  });

  it("takes no word from stdin", async () => {
    const [history, removal, check] = await Promise.all([["history"], ["remove"], ["check"]].map((words) => cli.checkout.start(words, cli.env, "taxi-place/hssc\nstop/b\n").done));

    expect(history).toMatchObject({ code: 0, err: "" });
    expect(removal).toMatchObject({ code: 1, out: "", err: expect.stringContaining("Missing 1 required arg") });
    expect(check).toMatchObject({ code: 0, err: "" });
  });

  it("teaches the whole order in --help, and every command by a summary and an example", async () => {
    const help = await run("--help");
    const each = await Promise.all(["list", "edit", "apply", "remove", "history", "undo", "check"].map((command) => run(command, "--help")));

    expect(help.out).toMatch(/list[\s\S]*edit[\s\S]*apply[\s\S]*--confirm/);
    for (const { out } of [help, each[1]!]) expect(out.replace(/\s+/g, " ")).toContain("edit <kind>/<new name>` opens a new thing");
    expect(each.map(({ code, out }) => [code, /EXAMPLES/.test(out)])).toEqual(each.map(() => [0, true]));
  });
});
