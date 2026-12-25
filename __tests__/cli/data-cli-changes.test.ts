import fs from "node:fs";
import { DATABASES, RELEASE_TAG } from "../helpers/cli/checkout";
import { DataCli, MEDIA, confirming, next, type Doc } from "../helpers/cli/data-cli";

const NEW_PHOTO = `${MEDIA}/commute/stops/jeongja-exit3/original-new.jpg`;

const cli = DataCli.forThisFile();
const { run, content, datasetOf, stopOf, logged, edit, rename, store } = cli;

describe("bin/skkuverse-server: finding a thing", () => {
  it("lists every kind with a sentence, the things of a kind, and the things a text matches", async () => {
    const [kinds, stops, found] = await Promise.all([run("list"), run("list", "stop"), run("list", "정자역", "3번")]);

    expect([kinds, stops, found].map((each) => each.code)).toEqual([0, 0, 0]);
    expect(kinds.out).toMatch(/^stop +\d+ things +A shuttle or HSSC stop's page/m);
    expect(stops.out).toMatch(/^stop\/jeongja-exit3 +정자역 3번 출구$/m);
    expect(found.out).toContain("stop/jeongja-exit3");
    expect(found.out).not.toContain("stop/hssc-600th");
  });

  it("lists the mini apps as the app sorts them, not as they are stored", async () => {
    const { data } = await datasetOf("miniapps");
    const stored: Array<{ id: string; order: number }> = data.index.miniApps;
    const reversed = stored.map(({ id }, i) => ({ id, order: stored.length - i }));
    for (const [i, { order }] of reversed.entries()) await content().collection("datasets").updateOne({ _id: "miniapps" as never }, { $set: { [`data.index.miniApps.${i}.order`]: order } });

    const listed = await run("list", "mini-app");

    expect([...listed.out.matchAll(/^mini-app\/(\S+)/gm)].map(([, id]) => id)).toEqual(stored.map(({ id }) => id).reverse());
  });

  it("finds a thing by a text inside its value when no name matches", async () => {
    const found = await run("list", "apple-game.game.skkuverse.com");

    expect(found.out).toMatch(/^game\/apple-game /m);
    expect(next(found)).toEqual(["edit", "game/apple-game"]);
  });

  it("refuses an unknown thing, kind or command with exit code 1 and a command that helps", async () => {
    const [thing, kind, command] = await Promise.all([run("remove", "stop/nowhere"), run("edit", "bus/x"), run("push", "stop")]);

    expect([thing, kind, command].map((each) => [each.code, each.out, each.err.split(" ")[0], next(each)[0]])).toEqual([
      [1, "", "REFUSED", "list"],
      [1, "", "REFUSED", "list"],
      [1, "", "REFUSED", "--help"],
    ]);
  });
});

describe("bin/skkuverse-server: changing a thing", () => {
  it("stores nothing before the code of the preview comes back, then stores exactly that, and logs it", async () => {
    const before = await datasetOf("bus-stops");
    const edited = await rename("jeongja-exit3", "Jeongja Exit 3");

    const preview = await run("apply", edited);
    const untouched = await datasetOf("bus-stops");
    const stored = await run(...confirming(preview, "shorter name"));

    expect(preview.out).toMatch(/^PREVIEW {2}in production {2}1 thing would change\. Nothing was written\.$/m);
    expect(preview.out).toContain(`the live release ${RELEASE_TAG}, live since 2026-12-20 09:00 KST`);
    expect(preview.out).toContain('~ name.en  "Jeongja Stn. Exit 3" -> "Jeongja Exit 3"');
    expect(untouched).toEqual(before);
    expect(stored).toMatchObject({ code: 0, out: expect.stringMatching(/^STORED {2}in production {2}change 1: stop\/jeongja-exit3\./) });
    expect(stored.out).toMatch(/^to put it back .* undo 1$/m);
    expect(stored.out).not.toMatch(/^next/m);
    const after = await datasetOf("bus-stops");
    expect(after).toMatchObject({ revision: before.revision + 1, updatedBy: "agent@example.com" });
    expect(after.data).toEqual({ ...before.data, stops: before.data.stops.map((stop: Doc) => (stop.id === "jeongja-exit3" ? { ...stop, name: { ...stop.name, en: "Jeongja Exit 3" } } : stop)) });
    expect(await logged()).toEqual([
      expect.objectContaining({
        _id: 1,
        by: "agent@example.com",
        note: "shorter name",
        target: "production",
        release: RELEASE_TAG,
        things: [{ thing: "stop/jeongja-exit3", before: expect.objectContaining({ id: "jeongja-exit3" }), after: expect.objectContaining({ name: expect.objectContaining({ en: "Jeongja Exit 3" }) }) }],
      }),
    ]);
  });

  it("asks for a note, and refuses a code that is no longer the preview's", async () => {
    const edited = await rename("jeongja-exit3", "First");
    const preview = await run("apply", edited);
    const code = confirming(preview)[3]!;
    const withoutNote = await run("apply", edited, "--confirm", code);
    fs.writeFileSync(cli.checkout.file(`.data/edits/${edited}/stop/jeongja-exit3.json`), JSON.stringify({ ...(await stopOf("jeongja-exit3")), detail: { ko: "다른 곳" } }));

    const stale = await run(...confirming(preview));

    expect(withoutNote).toMatchObject({ code: 1, err: expect.stringContaining("--note") });
    expect(stale).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED.*no longer/) });
    expect(next(stale)).toEqual(["apply", edited]);
    expect(await logged()).toEqual([]);
  });

  it("says that nothing would change for an untouched file, and exits 0", async () => {
    const edited = await edit("stop/jeongja-exit3", () => undefined);

    const preview = await run("apply", edited);

    expect(preview).toMatchObject({ code: 0, out: expect.stringContaining("nothing would change") });
    expect(preview.out).not.toContain("--confirm");
  });

  it("adds a thing that is not there yet and removes one, telling both field by field", async () => {
    const opened = await run("edit", "taxi-place/library");
    const edited = await edit("taxi-place/library", (place) => {
      place.label = "도서관";
    });
    const added = await run("apply", edited);
    await run(...confirming(added));
    const removal = await run("remove", "taxi-place/library");
    const removed = await run(...confirming(removal));

    expect(opened.out).toContain("taxi-place/library  (new: not stored yet)");
    expect(added.out).toContain("taxi-place/library  (new)");
    expect(removal.out).toContain("taxi-place/library  (removed)");
    expect(removed).toMatchObject({ code: 0, out: expect.stringContaining("change 2") });
    expect((await datasetOf("taxi-pool-places")).data).toEqual({ places: expect.not.arrayContaining([expect.objectContaining({ id: "library" })]) });
  });

  it("checks things of one edit together and stores them as one change", async () => {
    const opened = await run("edit", "home-banners", "app-version/ios", "stop/jeongja-exit3");
    const edited = next(opened)[1]!;
    const write = (file: string, change: (value: Doc) => void): void => {
      const at = cli.checkout.file(`.data/edits/${edited}/${file}.json`);
      const value = JSON.parse(fs.readFileSync(at, "utf8"));
      change(value);
      fs.writeFileSync(at, JSON.stringify(value));
    };
    write("home-banners", (value) => value.items.push({ type: "image", id: "notice", imageUrl: `${MEDIA}/banner.webp`, alt: { ko: "공지" } }));
    write("app-version/ios", (value) => (value.minVersion = "3.7.0"));

    const stored = await store(edited);

    expect(stored).toMatchObject({ code: 0, err: "" });
    expect((await logged()).map((change) => change.things.map((each: Doc) => each.thing))).toEqual([["home-banners", "app-version/ios"]]);
    expect((await datasetOf("home-layout")).data.sections[0].items).toHaveLength(2);
    expect((await datasetOf("app-platform-gates")).data.ios.minVersion).toBe("3.7.0");
  });

  it("changes one table of a dataset kept in parts, keeping the other parts and the old one", async () => {
    const before = await datasetOf("subway-timetables");
    const edited = await edit("subway-timetable/S1-4-weekday", (table) => {
      table.source.revision = "2027-01-02";
    });

    const preview = await run("apply", edited);
    const stored = await run(...confirming(preview));

    expect(preview.out).toContain("trains unchanged");
    expect(stored.code).toBe(0);
    const after = await datasetOf("subway-timetables");
    const idsOf = (doc: Doc): Record<string, string> => Object.fromEntries(doc.data.parts.map((part: Doc) => [part.key, part.partId]));
    const [oldIds, newIds] = [idsOf(before), idsOf(after)];
    expect(Object.keys(newIds).filter((key) => oldIds[key] !== newIds[key])).toEqual(["S1-4-weekday"]);
    expect(after.data.parts.find((part: Doc) => part.key === "S1-4-weekday").summary.source.revision).toBe("2027-01-02");
    expect(await content().collection("dataset_parts").countDocuments({ _id: { $in: [oldIds["S1-4-weekday"], newIds["S1-4-weekday"]] as never[] } })).toBe(2);
  });
});

describe("bin/skkuverse-server: refusing a change", () => {
  it("names every unknown key and every broken rule at once, with the thing, the field and why", async () => {
    const edited = await edit("stop/jeongja-exit3", (stop) => {
      stop.photo.orignal = stop.photo.original;
      stop.guide.places[0].labels = "x";
      stop.panorama.pan = "left";
    });

    const refused = await run("apply", edited);

    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toMatch(/^REFUSED {2}stop\/jeongja-exit3/);
    expect(refused.err).toContain('photo.orignal  "orignal" is not a field here; the fields are original, localized');
    expect(refused.err).toContain("guide.places[0].labels");
    expect(refused.err).toContain("panorama.pan");
    expect(next(refused)).toEqual(["apply", edited]);
  });

  it("refuses a new picture while the old one stays for a language, which those riders would still see", async () => {
    const edited = await edit("stop/jeongja-exit3", (stop) => {
      stop.photo.original = NEW_PHOTO;
    });

    const refused = await run("apply", edited);
    fs.writeFileSync(cli.checkout.file(`.data/edits/${edited}/stop/jeongja-exit3.json`), JSON.stringify({ ...(await stopOf("jeongja-exit3")), photo: { original: NEW_PHOTO } }));
    const stored = await store(edited);

    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining("photo.localized.ko") });
    expect(refused.err).toContain("photo.localized.zh");
    expect(stored.code).toBe(0);
    expect((await stopOf("jeongja-exit3")).photo).toEqual({ original: NEW_PHOTO });
  });

  it.each([
    ["does not answer", "missing.jpg"],
    ["is no picture", "page.jpg"],
  ])("refuses a banner whose picture %s", async (_label, file) => {
    const edited = await edit("home-banners", (carousel) => {
      carousel.items.push({ type: "image", id: "notice", imageUrl: `${MEDIA}/${file}`, alt: { ko: "공지" } });
    });

    const refused = await run("apply", edited);

    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining(file) });
    expect(refused.err).toContain("home-banners");
  });

  it("refuses an iOS floor above the App Store, and lets one at it through", async () => {
    const above = await edit("app-version/ios", (gate) => void (gate.minVersion = "3.10.0"));
    const at = await edit("app-version/ios", (gate) => void (gate.minVersion = "3.7.0"));

    const [refused, preview] = [await run("apply", above), await run("apply", at)];

    expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/minVersion.*3\.7\.0/) });
    expect(preview.code).toBe(0);
  });

  it("refuses to remove a festival whose window is open, and what the app always needs", async () => {
    const festival = (await datasetOf("map-layer-sets")).data.layerSets[0].layerSetId as string;
    await cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection("activations").insertOne({ _id: festival as never, enabled: true, activeFrom: null, activeUntil: null });

    const [open, always] = [await run("remove", `festival/${festival}`), await run("remove", "app-version/ios")];
    await cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection("activations").updateOne({ _id: festival as never }, { $set: { enabled: false } });
    const closed = await run("remove", `festival/${festival}`);

    expect(open).toMatchObject({ code: 1, err: expect.stringContaining("window") });
    expect(always).toMatchObject({ code: 1, err: expect.stringContaining("REFUSED  app-version/ios") });
    expect(closed).toMatchObject({ code: 0, out: expect.stringContaining("(removed)") });
  });

  it("refuses to drop a thing others name, and says where each of them does", async () => {
    const refused = await run("remove", "stop/hssc-bus-lot");

    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toContain("shuttle-route/campus-inja  regular");
    expect(refused.err).toContain("journey-routes  routes[0]");
    expect((await stopOf("hssc-bus-lot")).id).toBe("hssc-bus-lot");
  });

  it("refuses an order that leaves a place out, and home sections that drop the banners' place", async () => {
    const order = await run("edit", "taxi-place-order");
    const sections = await run("edit", "home-sections");
    const fileOf = (opened: { out: string }): string => /^ {2}(\/.*\.json)$/m.exec(opened.out)![1]!;
    const ids = JSON.parse(fs.readFileSync(fileOf(order), "utf8")) as string[];
    fs.writeFileSync(fileOf(order), JSON.stringify(ids.slice(1)));
    const layout = JSON.parse(fs.readFileSync(fileOf(sections), "utf8")) as Doc;
    fs.writeFileSync(fileOf(sections), JSON.stringify({ ...layout, sections: layout.sections.slice(1) }));

    const [short, dropped] = [await run("apply", next(order)[1]!), await run("apply", next(sections)[1]!)];
    fs.writeFileSync(fileOf(order), JSON.stringify([...ids].reverse()));
    const turned = await store(next(order)[1]!);

    expect(short).toMatchObject({ code: 1, err: expect.stringContaining("REFUSED  taxi-place-order") });
    expect(dropped).toMatchObject({ code: 1, err: expect.stringContaining("would also change home-banners") });
    expect(turned.code).toBe(0);
    expect((await datasetOf("taxi-pool-places")).data.places.map((place: Doc) => place.id)).toEqual([...ids].reverse());
  });

  it("refuses a file that is no JSON, one that is gone, and one the edit did not open", async () => {
    const edited = await edit("stop/jeongja-exit3", () => undefined);
    const file = cli.checkout.file(`.data/edits/${edited}/stop/jeongja-exit3.json`);
    fs.writeFileSync(cli.checkout.file(`.data/edits/${edited}/stop/jeongja-exit4.json`), "{}");
    const extra = await run("apply", edited);
    fs.rmSync(cli.checkout.file(`.data/edits/${edited}/stop/jeongja-exit4.json`));
    fs.writeFileSync(file, '{ "id": ');
    const broken = await run("apply", edited);
    fs.rmSync(file);
    const gone = await run("apply", edited);

    expect([extra, broken, gone].map((each) => each.code)).toEqual([1, 1, 1]);
    expect(extra.err).toContain("stop/jeongja-exit4");
    expect(broken.err).toContain("not valid JSON");
    expect(gone.err).toMatch(/remove/);
  });
});
