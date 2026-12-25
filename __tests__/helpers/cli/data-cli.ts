import { randomUUID } from "node:crypto";
import { MongoClient, type Db } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startReplicaSet, type TestMongod, withLogin } from "../mongod";
import { answering, confirming, DATABASES, makeCheckout, next, type Checkout, type Outside, type Ran } from "./checkout";
import { type Doc, type Fill, type Preview, Shortcut } from "./shortcut";

type StoredData = typeof import("./stored-data");
type StopDetails = import("../../../cli/output/answer").StopDetails;
export { confirming, next };

export type { Doc, Fill };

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
  private realFetch?: typeof fetch;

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

  /** An edit whose file is already changed. */
  edit = (address: string, change: Fill, ...flags: string[]): Promise<string> => this.shortcut.open({ [address]: change }, flags);

  rename = (stop: string, en: string): Promise<string> =>
    this.edit(`stop/${stop}`, (value) => {
      value.name.en = en;
    });

  words = (edited: string, note?: string, ...flags: string[]): Promise<string[]> => this.shortcut.previewed("apply", edited, { note, flags });

  store = async (edited: string, note?: string, ...flags: string[]): Promise<Ran> => this.run(...(await this.words(edited, note, ...flags)), ...flags);

  /** The words that store what the files of a new edit then say, for the program to run. */
  ready = async (changes: Record<string, Fill>, note?: string): Promise<string[]> => this.words(await this.shortcut.open(changes), note);

  readyToRemove = (address: string, note?: string): Promise<string[]> => this.shortcut.previewed("remove", address, { note });

  readyToUndo = (change: number, note?: string): Promise<string[]> => this.shortcut.previewed("undo", String(change), { note });

  /** What the preview of a new edit says, whose files then say this. */
  preview = async (changes: Record<string, Fill>): Promise<Preview> => this.shortcut.preview("apply", await this.shortcut.open(changes));

  previewOf = (verb: "remove" | "undo", what: string | number): Promise<Preview> => this.shortcut.preview(verb, String(what));

  /** Why such an edit is refused. */
  refusal = async (changes: Record<string, Fill>): Promise<StopDetails> => this.shortcut.refusal("apply", await this.shortcut.open(changes));

  refusalOf = (verb: "remove" | "undo", what: string | number): Promise<StopDetails> => this.shortcut.refusal(verb, String(what));

  /** Stores a change that a test only builds on. */
  storeBefore = async (words: Promise<string[]>): Promise<number> => this.shortcut.store(await words);

  private get shortcut(): Shortcut {
    return new Shortcut({ checkout: this.checkout, client: this.client, env: this.env });
  }

  private async start(): Promise<void> {
    this.mongod = await startReplicaSet(LOGIN);
    const url = withLogin(this.mongod.uri, LOGIN);
    this.client = await MongoClient.connect(url);
    this.env = { ...DATABASES, ...this.settings, MONGO_URL: url };
    const { storeEveryDataset } = require("./stored-data") as StoredData;
    this.restore = await storeEveryDataset(this.client);
    const outside = { ...OUTSIDE, ...this.outside };
    this.checkout = makeCheckout(outside);
    this.realFetch = globalThis.fetch;
    globalThis.fetch = answering(outside);
  }

  private async stop(): Promise<void> {
    if (this.realFetch !== undefined) globalThis.fetch = this.realFetch;
    this.checkout?.remove();
    await this.client?.close();
    await this.mongod?.stop();
  }
}
