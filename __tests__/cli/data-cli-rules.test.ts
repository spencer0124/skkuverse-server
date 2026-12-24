import fs from "node:fs";
import { DATABASES, makeCheckout, type Ran, RELEASE_TAG } from "../helpers/cli/checkout";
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

  it("follows the newest tag name, even when it names an older commit", async () => {
    const other = makeCheckout();
    try {
      const first = other.git("rev-parse", "HEAD");
      fs.appendFileSync(other.file("cli/main.ts"), "\n");
      const newer = other.release("server/prod/2026-12-25T1000");
      await other.run(["list", "game"], cli.env);
      other.release("server/prod/2026-12-25T1100", first);

      const rolledBack = await other.run(["edit", "game/apple-game"], cli.env);
      const preview = await other.run(["apply", next(rolledBack)[1]!], cli.env);

      expect(fs.readdirSync(other.file(".data/released")).sort()).toEqual([first, newer].sort());
      expect(preview.out).toContain("the live release server/prod/2026-12-25T1100, live since 2026-12-25 11:00 KST");
    } finally {
      other.remove();
    }
  });

  it("takes only a release name for a release, and unpacks one anew when its copy is no longer what the commit holds", async () => {
    const other = makeCheckout();
    try {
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

      for (const refused of [strayTags, editedCopy]) expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/by the rules of the live release server\/prod\/2026-12-25T0900[\s\S]*"badge" is not a field here/) });
      expect(fs.readdirSync(other.file(".data/released")).sort()).toEqual([release, `${release}-2`, `${release}-3`]);
    } finally {
      other.remove();
    }
  });

  it("refuses to judge with other packages than the release was built with, and says how to get those", async () => {
    const other = makeCheckout();
    try {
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
    } finally {
      other.remove();
    }
  });

  it("starts for eight callers at once that all find the release not unpacked yet", async () => {
    const other = makeCheckout();
    try {
      const runs = await Promise.all(Array.from({ length: 8 }, () => other.run(["list", "game"], cli.env)));

      expect(runs.map((each) => [each.code, each.err])).toEqual(runs.map(() => [0, ""]));
      expect(fs.readdirSync(other.file(".data/released"))).toEqual([other.git("rev-parse", "HEAD")]);
    } finally {
      other.remove();
    }
  });

  it("touches no production data without a release tag (exit 1) or without the remote (exit 2)", async () => {
    const other = makeCheckout();
    try {
      other.withdraw(RELEASE_TAG);
      const untagged = await other.run(["list"], cli.env);
      other.git("remote", "set-url", "origin", other.file("nowhere.git"));
      const unreachable = await other.run(["edit", "stop/jeongja-exit3"], cli.env);
      const development = await other.run(["list", "--dev"], cli.env);

      expect(untagged).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED.*server\/prod/) });
      expect(unreachable).toMatchObject({ code: 2, err: expect.stringMatching(/^FAILED/) });
      expect(development.code).toBe(0);
    } finally {
      other.remove();
    }
  });

  it("checks what is stored by this checkout's rules and writes nothing", async () => {
    const good = await run("check");
    await content().collection("datasets").updateOne({ _id: "games" as never }, { $set: { "data.games.0.entryUrl": "http://plain.example.com" } });
    const windows = cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection("activations");
    await windows.insertOne({ _id: "eskara-2026" as never, enabled: true, activeFrom: new Date(), activeUntil: new Date(Date.now() + 60_000), updatedAt: new Date() });
    const [bad, elsewhere, open] = await Promise.all([run("check"), run("check", "stop"), run("check", "festival-window")]);

    expect(good).toMatchObject({ code: 0, err: "" });
    expect(good.out).toMatch(/^OK /m);
    expect(bad).toMatchObject({ code: 1, err: expect.stringContaining("game/apple-game  entryUrl") });
    expect(elsewhere.code).toBe(0);
    expect(open).toMatchObject({ code: 1, err: expect.stringContaining("festival-window/eskara-2026  the map would open on nothing: there is no festival-places/eskara-2026") });
    expect(await logged()).toEqual([]);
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

  it("teaches the whole order in --help, and every command by a summary and an example", async () => {
    const help = await run("--help");
    const each = await Promise.all(["list", "edit", "apply", "remove", "history", "undo", "check"].map((command) => run(command, "--help")));

    expect(help.out).toMatch(/list[\s\S]*edit[\s\S]*apply[\s\S]*--confirm/);
    expect(each.map(({ code, out }) => [code, /EXAMPLES/.test(out)])).toEqual(each.map(() => [0, true]));
  });
});
