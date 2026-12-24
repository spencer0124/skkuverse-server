import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { MongoClient, type Db } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startReplicaSet, type TestMongod, withLogin } from "../mongod";
import { confirming, DATABASES, makeCheckout, next, RELEASE_TAG, type Checkout, type Outside, type Ran } from "./checkout";

type StoredData = typeof import("./stored-data");
type Engine = typeof import("../../../cli/engine/state") &
  typeof import("../../../cli/engine/edits") &
  typeof import("../../../cli/engine/open") &
  typeof import("../../../cli/engine/proposals") &
  typeof import("../../../cli/engine/submit") &
  typeof import("../../../cli/engine/things");
type State = import("../../../cli/engine/state").State;
type Proposal = import("../../../cli/engine/proposal").Proposal;
type Session = import("../../../cli/session").Session;

/** Changes a file's value in place, or gives another one. */
type Fill = (value: Doc) => unknown;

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

  /** The words that store what the files of a new edit then say: `edit`, the change and the preview, without their processes. */
  ready = async (changes: Record<string, Fill>, note?: string): Promise<string[]> => {
    const { openThings, readEdit, proposeEdit, fileOf } = this.engine();
    const { edit } = await openThings(this.state(), Object.keys(changes));
    for (const [address, fill] of Object.entries(changes)) {
      const file = fileOf(this.session(), edit, address);
      const value = JSON.parse(fs.readFileSync(file, "utf8")) as Doc;
      fs.writeFileSync(file, JSON.stringify(fill(value) ?? value, null, 2));
    }
    return this.confirmed(["apply", edit], (state) => proposeEdit(state, readEdit(this.session(), edit)), note);
  };

  readyToRemove = (address: string, note?: string): Promise<string[]> => {
    const { proposeRemoval, thingAt } = this.engine();
    return this.confirmed(["remove", address], (state) => proposeRemoval(state, thingAt(this.session(), address)), note);
  };

  readyToUndo = (change: number, note?: string): Promise<string[]> => this.confirmed(["undo", String(change)], (state) => this.engine().proposeUndo(state, change), note);

  private async confirmed(words: string[], propose: (state: State) => Promise<Proposal>, note = "why it changed"): Promise<string[]> {
    const answer = await this.engine().submit(this.state(), propose, { words, confirm: undefined, note: undefined });
    if (answer.answer !== "preview" || answer.confirm === null) throw new Error(`${words.join(" ")} would change nothing`);
    return [...words, "--confirm", answer.confirm, "--note", note];
  }

  private engine(): Engine {
    return {
      ...require("../../../cli/engine/state"),
      ...require("../../../cli/engine/edits"),
      ...require("../../../cli/engine/open"),
      ...require("../../../cli/engine/proposals"),
      ...require("../../../cli/engine/submit"),
      ...require("../../../cli/engine/things"),
    } as Engine;
  }

  private session(): Session {
    return { argv: [], checkout: this.checkout.dir, release: { tag: RELEASE_TAG, commit: "" }, target: "production", env: this.env, now: new Date() };
  }

  private state(): State {
    return new (this.engine().State)(this.session(), this.client);
  }

  private async start(): Promise<void> {
    this.mongod = await startReplicaSet(LOGIN);
    const url = withLogin(this.mongod.uri, LOGIN);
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
