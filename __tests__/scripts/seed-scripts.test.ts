import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoClient } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startMongod, type TestMongod } from "../helpers/mongod";

const SCRIPTS = path.join(__dirname, "../../scripts");
const BASE = "skku_building";
const RING = [[126.9944, 37.5873], [126.9954, 37.5873], [126.9954, 37.5883], [126.9944, 37.5873]];
const SHAPE = { id: "yard", campus: "hssc", layerId: "building_labels", geometry: { type: "Polygon", coordinates: [RING] }, title: "마당", skkuId: null, order: 0 };

let mongod: TestMongod;
let client: MongoClient;
let workDir: string;
let sheet: string;

beforeAll(async () => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "seed-scripts-"));
  sheet = path.join(workDir, "shapes.json");
  fs.writeFileSync(sheet, JSON.stringify({ shapes: [SHAPE] }));
  mongod = await startMongod();
  client = await MongoClient.connect(mongod.uri);
}, MONGOD_START_TIMEOUT_MS);

afterAll(async () => {
  await client?.close();
  await mongod?.stop();
  fs.rmSync(workDir, { recursive: true, force: true });
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  for (const name of [BASE, `${BASE}_dev`]) {
    const db = client.db(name);
    await db.dropDatabase();
    await db.collection("buildings").insertMany([
      { _id: 1 as never, campus: "hssc", name: { ko: "법학관" } },
      { _id: 2 as never, campus: "hssc", name: { ko: "수선관" } },
    ]);
  }
});

function run(script: string, args: string[], nodeEnv: string): { status: number | null; output: string } {
  const env = { ...process.env, MONGO_URL: mongod.uri, MONGO_BUILDING_DB_NAME: BASE, NODE_ENV: nodeEnv };
  const child = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { cwd: workDir, encoding: "utf8", env, timeout: 30_000 });
  return { status: child.status, output: child.stdout + child.stderr };
}

describe.each([
  ["import-campus-shapes.js", "campus_shapes", (): string[] => ["--file", sheet]],
  ["seed-connections.js", "connections", (): string[] => []],
])("%s", (script, collection, ownArgs) => {
  const stored = async (): Promise<{ production: number; development: number }> => ({
    production: await client.db(BASE).collection(collection).countDocuments(),
    development: await client.db(`${BASE}_dev`).collection(collection).countDocuments(),
  });

  it.each([
    ["writes nothing without --apply", [], "development", { production: 0, development: 0 }],
    ["writes nothing to production without --apply", ["--prod"], "development", { production: 0, development: 0 }],
    ["writes the _dev database with --apply", ["--apply"], "development", { production: 0, development: 1 }],
    ["writes production only with --apply --prod", ["--apply", "--prod"], "development", { production: 1, development: 0 }],
    ["picks no database by NODE_ENV", ["--apply"], "production", { production: 0, development: 1 }],
  ])("%s", async (_what, args, nodeEnv, expected) => {
    const { status, output } = run(script, [...ownArgs(), ...args], nodeEnv);

    expect({ status, output }).toMatchObject({ status: 0 });
    expect(await stored()).toEqual(expected);
  });

  it("refuses an argument it does not know, before it writes", async () => {
    const { status, output } = run(script, [...ownArgs(), "--apply", "--production"], "development");

    expect(status).toBe(1);
    expect(output).toContain("unknown argument: --production");
    expect(await stored()).toEqual({ production: 0, development: 0 });
  });
});
