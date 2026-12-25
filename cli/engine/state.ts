import { type ClientSession, type Collection, type Document, type Filter, type FindOptions, type MongoClient, ReadConcern } from "mongodb";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import { EMPTY_DATA } from "../datasets/empty-data";
import type { Manifest } from "../datasets/parts";
import { DATASETS, type DatasetDocument } from "../datasets/store";
import type { CollectionKind, DatabaseSetting, DatasetKind, Json, Kind, NamedValue } from "../kinds/kind";
import { refuse } from "../output/answer";
import { databaseName, type Session } from "../session";

export const isDatasetKind = (kind: Kind): kind is DatasetKind => "dataset" in kind;

export const homeOf = (kind: Kind): string => (isDatasetKind(kind) ? kind.dataset : `${kind.documents.database}/${kind.documents.collection}`);

export const isParted = (dataset: DatasetName): boolean => CATALOG.datasets[dataset].parts !== undefined;

export interface Place {
  database: DatabaseSetting;
  collection: string;
}

export const DATASETS_AT: Place = { database: "MONGO_CONTENT_DB_NAME", collection: DATASETS };

const PARTS_AT: Place = { database: "MONGO_CONTENT_DB_NAME", collection: "dataset_parts" };

export class State {
  #datasets?: Promise<Map<string, DatasetDocument>>;
  readonly #documents = new Map<string, Promise<Document[]>>();
  #lastInTurn: Promise<unknown> = Promise.resolve();

  constructor(
    readonly session: Session,
    private readonly client: MongoClient,
    private readonly parts = new Map<string, Promise<Json>>(),
    private readonly transaction?: ClientSession,
  ) {}

  startTransactionSession(): ClientSession {
    return this.client.startSession();
  }

  within(transaction: ClientSession): State {
    return new State({ ...this.session, now: new Date() }, this.client, this.parts, transaction);
  }

  /** What it reads outside a transaction, no failover takes back. A transaction reads by its own rule. */
  database(setting: DatabaseSetting): ReturnType<MongoClient["db"]> {
    const name = databaseName(this.session, setting);
    if (name === null) throw refuse({ why: `${setting} is not set, so the database is unknown; maintainers run \`npm run env:pull\` in the checkout` });
    if (this.session.target === "production" && this.session.overriddenByShell?.includes(setting)) throw refuse({ why: `the shell sets ${setting} to another database than the .env of the checkout, and only one of them is production's: unset it` });
    return this.client.db(name, { readConcern: new ReadConcern("majority") });
  }

  /** A transaction takes one operation at a time, while the rules ask for many at once. */
  ask<T, D extends Document = Document>({ database, collection }: Place, operation: (collection: Collection<D>, options: { session?: ClientSession }) => Promise<T>): Promise<T> {
    const target = this.database(database).collection<D>(collection);
    if (this.transaction === undefined) return operation(target, {});
    const { transaction } = this;
    const answer = this.#lastInTurn.then(() => operation(target, { session: transaction }));
    this.#lastInTurn = answer.catch(() => undefined);
    return answer;
  }

  find<D extends Document = Document>(place: Place, filter: Filter<D>, options: FindOptions = {}): Promise<D[]> {
    return this.ask<D[], D>(place, (collection, inTransaction) => collection.find(filter, { ...options, ...inTransaction }).toArray() as Promise<D[]>);
  }

  async dataset(name: DatasetName): Promise<DatasetDocument | null> {
    this.#datasets ??= this.#readDatasets();
    return (await this.#datasets).get(name) ?? null;
  }

  async #readDatasets(): Promise<Map<string, DatasetDocument>> {
    const documents = await this.find<DatasetDocument>(DATASETS_AT, { _id: { $in: Object.keys(CATALOG.datasets) } });
    return new Map(documents.map((document) => [document._id, document]));
  }

  async data(name: DatasetName, keys?: readonly string[]): Promise<Json> {
    const stored = await this.dataset(name);
    if (stored === null) return EMPTY_DATA[name];
    if (!isParted(name)) return stored.data as Json;
    const manifest = stored.data as Manifest;
    const wanted = manifest.parts.filter(({ key }) => keys === undefined || keys.includes(key));
    const parts = await Promise.all(wanted.map(async ({ key, partId }) => [key, await remembered(this.parts, partId, () => this.#part(name, partId))] as const));
    return Object.fromEntries(parts);
  }

  async #part(dataset: string, partId: string): Promise<Json> {
    const [part] = await this.find(PARTS_AT, { _id: partId as never });
    if (part === undefined) throw refuse({ why: `${dataset} names the part ${partId}, which is not stored` });
    return part.data as Json;
  }

  async list(kind: Kind): Promise<Array<NamedValue<Json>>> {
    if (!isDatasetKind(kind)) return this.#listDocuments(kind);
    if (isParted(kind.dataset)) {
      const manifest = (await this.dataset(kind.dataset))?.data as Manifest | undefined;
      return (manifest?.parts ?? []).map(({ key, summary }) => ({ name: key, value: (summary ?? null) as Json }));
    }
    return kind.slice.list(await this.data(kind.dataset));
  }

  async read(kind: Kind, name: string): Promise<Json | null> {
    if (!isDatasetKind(kind)) {
      const documents = await this.documents(kind.documents, kind.documents.filter(name));
      return documents.length === 0 ? null : asJson(kind.documents.toValue(documents, name));
    }
    const data = await this.data(kind.dataset, [name]);
    return kind.slice.list(data).find((thing) => thing.name === name)?.value ?? null;
  }

  documents(place: Place, filter: Filter<Document>, projection?: Document): Promise<Document[]> {
    return remembered(this.#documents, JSON.stringify([place.database, place.collection, filter, projection]), () => this.find(place, filter, projection && { projection }));
  }

  async #listDocuments({ documents }: CollectionKind): Promise<Array<NamedValue<Json>>> {
    const byName = new Map<string, Document[]>();
    for (const document of await this.documents(documents, documents.filter())) {
      const name = documents.nameOf(document);
      byName.set(name, [...(byName.get(name) ?? []), document]);
    }
    return [...byName].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, group]) => ({ name, value: asJson(documents.toValue(group, name)) }));
  }
}

export const asJson = (value: Json): Json => JSON.parse(JSON.stringify(value)) as Json;

function remembered<T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known !== undefined) return known;
  const asked = read();
  cache.set(key, asked);
  asked.catch(() => cache.delete(key));
  return asked;
}
