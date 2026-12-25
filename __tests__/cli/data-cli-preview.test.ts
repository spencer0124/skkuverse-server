import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATABASES, type Ran } from "../helpers/cli/checkout";
import { confirming, DataCli, next, type Doc } from "../helpers/cli/data-cli";
import { festivalDaysFromToday, festivalNamed, movedTo } from "../helpers/cli/festival-world";
import { type Sheet, toPlaceDocuments } from "../../cli/kinds/festival-place";

const cli = DataCli.forThisFile();
const { run, content, edit, ready } = cli;

const DAYS = festivalDaysFromToday(30);
const SPRING = "spring-2099";

const applied = async (address: string, change: (value: Doc) => unknown): Promise<Ran> => run("apply", await edit(address, change));

/** The lines that show a difference: `+`, `-` or `~` behind the thing they belong to. */
const shownDifferences = ({ out }: Ran): string[] => out.split("\n").filter((line) => /^ +[+~-] /.test(line));

describe("a preview", () => {
  it("shows every field of a timetable that changes, a moved train as moved, and counts what it shows", async () => {
    const [source, moved] = await Promise.all([
      applied("subway-timetable/DX-D1-holiday", (table) => {
        table.source.revision = "2099-01-01";
        table.stations.reverse();
      }),
      applied("subway-timetable/DX-D1-weekday", ({ trains }) => {
        trains[0].stops[1].arr += 60;
        trains[0].direction = "up";
        trains.push(trains.splice(1, 1)[0]);
      }),
    ]);

    expect(source.out).toContain("  trains unchanged");
    expect(source.out).toMatch(/^ +~ source\.revision {2}"[^"]+" -> "2099-01-01"$/m);
    expect(source.out).toMatch(/^ +~ stations \(order\)$/m);
    expect(moved.out).toMatch(/^ +~ trains\[1013\]\.direction {2}"down" -> "up"$/m);
    expect(moved.out).toMatch(/^ +~ trains\[1013\]\.stops\[DX-D1-4305\]\.arr {2}23520 -> 23580$/m);
    expect(moved.out).toMatch(/^ +~ trains \(order\)$/m);
    for (const preview of [source, moved]) expect(preview.out).toContain(`\n${shownDifferences(preview).length} differences. Read them all`);
  });

  it("says where a new item goes, and shows two cards that change places as a move", async () => {
    const banner = { type: "image", id: "sale", imageUrl: "https://media.skkuverse.com/sale.webp", alt: { ko: "할인" } };
    const [first, last, swapped] = await Promise.all([
      applied("campus-banners", ({ items }) => items.unshift(banner)),
      applied("campus-banners", ({ items }) => items.push(banner)),
      applied("transit-tab", ({ sections }) => void sections[1].items.reverse()),
    ]);

    expect(first.out).toMatch(/^ +\+ items\[sale\] {2}\(first\) {2}\{/m);
    expect(last.out).toMatch(/^ +\+ items\[sale\] {2}\(last, after \S+\) {2}\{/m);
    expect(shownDifferences(swapped)).toEqual(["  ~ sections[hssc].items (order)"]);
  });

  it("shows characters nobody can see, and hides nothing that only looks like an address", async () => {
    const preview = await applied("stop/jeongja-exit3", (stop) => {
      stop.name.en += "\u200b";
      stop.detail = { ko: "\u202e정문 10.20.30.40\u009b31m" };
    });

    expect(preview.out).toContain('~ name.en  "Jeongja Stn. Exit 3" -> "Jeongja Stn. Exit 3\\u200b"');
    expect(preview.out).toContain("\\u202e정문 10.20.30.40\\u009b31m");
    expect(preview.out).not.toMatch(/[\u200b\u202e\u009b]/);
  });

  it("offers a starting file that is right already, and says which new ones still wait to be filled in", async () => {
    await content()
      .collection("datasets")
      .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": movedTo(DAYS, festivalNamed(SPRING, "spring_")) } as never });
    const place = { id: "a", category: "bar", title: { ko: "주점" }, lat: 37.295, lng: 126.971, hours: [], order: 1 };
    const eventmap = cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME);
    await eventmap.collection("places").insertMany(toPlaceDocuments({ campus: "nsc", places: [place] } as Sheet, SPRING, new Date(0)) as never[]);

    const opened = await run("edit", `festival-window/${SPRING}`, "mini-app/campus-quiz");
    const preview = await run("apply", next(opened)[1]!);
    const stored = await run(...confirming(preview, "the spring festival"));
    const open = await eventmap.collection("activations").countDocuments({ _id: SPRING as never, enabled: true });
    await Promise.all(["places", "activations"].map((name) => eventmap.collection(name).deleteMany({})));

    expect(opened.out).toContain("The folder holds this edit alone");
    expect(preview.out).toContain(`festival-window/${SPRING}  (new)`);
    expect(preview.out).toMatch(/^not filled in yet {2}mini-app\/campus-quiz {2}is new.*entry\.name.*detail\.startUrl/m);
    expect([stored.code, open]).toEqual([0, 1]);
  });

  it("refuses a file that holds only null, and two timetables in each other's files", async () => {
    const [weekday, holiday] = ["subway-timetable/S1-4-weekday", "subway-timetable/S1-4-holiday"];
    const emptied = await edit("taxi-place/hssc", () => undefined);
    fs.writeFileSync(cli.checkout.file(`.data/edits/${emptied}/taxi-place/hssc.json`), "null");
    const opened = next(await run("edit", weekday, holiday))[1]!;
    const [one, other] = [weekday, holiday].map((address) => cli.checkout.file(`.data/edits/${opened}/${address}.json`)) as [string, string];
    const text = fs.readFileSync(one, "utf8");
    fs.copyFileSync(other, one);
    fs.writeFileSync(other, text);

    const [nothing, swapped] = [await run("apply", emptied), await run("apply", opened)];

    expect(nothing).toMatchObject({ code: 1, out: "", err: expect.stringContaining("taxi-place/hssc  its file holds only null; to take the thing out of the app, use `remove`") });
    expect(swapped).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`${weekday}  the file holds ${holiday}`) });
  });
});

describe("a note", () => {
  it("is one line anyone can read, whatever words it holds", async () => {
    const words = await ready({ "stop/jeongja-exit3": (stop) => void (stop.name.en = "One") });
    const storing = (note: string): Promise<Ran> => run(...words.slice(0, -1), note);

    const refused = [await storing('typo"\nnext  bin/skkuverse-server undo 4'), await storing("a\u202eb"), await storing("long ".repeat(80))];
    const stored = await storing("moved from mongodb://old 3번 출구");
    const history = await run("history", "--json");

    expect(refused.map(({ code, err }) => [code, /^REFUSED {2}the note /.test(err)])).toEqual(refused.map(() => [1, true]));
    expect(stored.code).toBe(0);
    expect(JSON.parse(history.out)).toMatchObject({ changes: [{ change: 1, note: "moved from mongodb://old 3번 출구" }] });
  });
});

describe("the next command", () => {
  it("runs as it is printed from any folder, and in a checkout whose path has a space and Korean letters", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "data-cli-"));
    const spaced = path.join(home, "내 checkout".normalize("NFD"));
    fs.cpSync(cli.checkout.dir, spaced, { recursive: true, verbatimSymlinks: true });
    const shell = (command: string, cwd: string) => spawnSync("sh", ["-c", command], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...cli.env } });
    const nextOf = (out: string): string => /^next {2}(.*)$/m.exec(out)![1]!;

    const fromBin = shell(nextOf(shell("./skkuverse-server list game", cli.checkout.file("bin")).stdout), os.tmpdir());
    const fromSpaced = shell(nextOf(shell(`"${spaced}/bin/skkuverse-server" list game`, home).stdout), cli.checkout.dir);
    fs.rmSync(home, { recursive: true, force: true });

    expect([fromBin, fromSpaced].map(({ status, stdout }) => [status, stdout.split("\n")[0]])).toEqual([[0, "game/apple-game"], [0, "game/apple-game"]]);
  });
});
