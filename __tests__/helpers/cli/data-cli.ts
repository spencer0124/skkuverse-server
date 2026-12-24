import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { MongoClient, type Db } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startMongod, type TestMongod } from "../mongod";
import { confirming, DATABASES, makeCheckout, next, type Checkout, type Outside, type Ran } from "./checkout";

type StoredData = typeof import("./stored-data");

export { confirming, next };

export type Doc = Record<string, any>;

const TEST_TIMEOUT_MS = 120_000;

export const MEDIA = "https://media.skkuverse.com";
export const LOGIN = { user: "dataclitester", password: randomUUID() };

const OUTSIDE: Outside = {
  [`${MEDIA}/missing.jpg`]: { status: 404, type: "text/plain" },
  [`${MEDIA}/page.jpg`]: { type: "text/html" },
  "https://itunes.apple.com/lookup?id=6446813434&country=kr": { body: { results: [{ version: "3.7.0", minimumOsVersion: "16.4" }] } },
};

export class DataCli {
  mongod!: TestMongod;
  client!: MongoClient;
  checkout!: Checkout;
  env!: Record<string, string>;
  private restore!: () => Promise<void>;

  private constructor(
    private readonly outside: Outside,
    private readonly settings: Record<string, string>,
  ) {}

  static forThisFile({ outside = {}, settings = {} }: { outside?: Outside; settings?: Record<string, string> } = {}): DataCli {
    const cli = new DataCli(outside, settings);
    jest.setTimeout(TEST_TIMEOUT_MS);
    beforeAll(() => cli.start(), MONGOD_START_TIMEOUT_MS * 2);
    beforeEach(() => cli.restore());
    afterAll(() => cli.stop(), MONGOD_STOP_TIMEOUT_MS);
    return cli;
  }

  run = (...args: string[]): Promise<Ran> => this.checkout.run(args, this.env);

  content = (): Db => this.client.db(DATABASES.MONGO_CONTENT_DB_NAME);

  datasetOf = async (name: string): Promise<Doc> => (await this.content().collection("datasets").findOne({ _id: name as never })) as Doc;

  stopOf = async (id: string): Promise<Doc> => ((await this.datasetOf("bus-stops")).data.stops as Doc[]).find((stop) => stop.id === id) as Doc;

  logged = (): Promise<Doc[]> => this.content().collection("data_changes").find().sort({ _id: 1 }).toArray();

  edit = async (address: string, change: (value: Doc) => unknown, ...flags: string[]): Promise<string> => {
    const opened = await this.run("edit", address, ...flags);
    const file = /^ {2}(\/.*\.json)$/m.exec(opened.out)?.[1];
    if (opened.code !== 0 || file === undefined) throw new Error(`edit ${address} failed: ${opened.err}`);
    const value = JSON.parse(fs.readFileSync(file, "utf8")) as Doc;
    change(value);
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
    return next(opened)[1] as string;
  };

  rename = (stop: string, en: string): Promise<string> =>
    this.edit(`stop/${stop}`, (value) => {
      value.name.en = en;
    });

  store = async (edited: string, note?: string, ...flags: string[]): Promise<Ran> => {
    const preview = await this.run("apply", edited, ...flags);
    if (preview.code !== 0) throw new Error(`the preview of ${edited} failed: ${preview.err}`);
    return this.run(...confirming(preview, note));
  };

  private async start(): Promise<void> {
    this.mongod = await startMongod(undefined, LOGIN);
    const url = `${this.mongod.uri.replace("mongodb://", `mongodb://${LOGIN.user}:${LOGIN.password}@`)}?authSource=admin`;
    this.client = await MongoClient.connect(url);
    this.env = { ...DATABASES, ...this.settings, MONGO_URL: url };
    const { storeEveryDataset } = require("./stored-data") as StoredData;
    this.restore = await storeEveryDataset(this.client);
    this.checkout = makeCheckout({ ...OUTSIDE, ...this.outside });
  }

  private async stop(): Promise<void> {
    this.checkout?.remove();
    await this.client?.close();
    await this.mongod?.stop();
  }
}
