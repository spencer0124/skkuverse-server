import type { Document, Filter, MongoClient } from "mongodb";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import { EMPTY_DATA } from "../datasets/empty-data";
import { type Manifest, readParts } from "../datasets/parts";
import { DATASETS, type DatasetDocument } from "../datasets/store";
import type { CollectionKind, DatabaseSetting, DatasetKind, Json, Kind, NamedValue } from "../kinds/kind";
import { refuse } from "../output/answer";
import { databaseName, type Session } from "../session";

export const isDatasetKind = (kind: Kind): kind is DatasetKind => "dataset" in kind;

/** The kinds of one group are stored together: in one dataset document, or in one collection. */
export const homeOf = (kind: Kind): string => (isDatasetKind(kind) ? kind.dataset : `${kind.documents.database}/${kind.documents.collection}`);

export const isParted = (dataset: DatasetName): boolean => CATALOG.datasets[dataset].parts !== undefined;

/** What one command reads of the stored data, each thing once. A write that finds it changed starts over with `reread()`. */
export class State {
  #datasets?: Promise<Map<string, DatasetDocument>>;
  readonly #documents = new Map<string, Promise<Document[]>>();

  constructor(
    readonly session: Session,
    readonly client: MongoClient,
    /** By part id: what a part id names never changes, so these outlive a reread. */
    readonly parts = new Map<string, Promise<Json>>(),
  ) {}

  reread(): State {
    return new State(this.session, this.client, this.parts);
  }

  database(setting: DatabaseSetting): ReturnType<MongoClient["db"]> {
    const name = databaseName(this.session, setting);
    if (name === null) throw refuse({ why: `${setting} is not set, so the database is unknown; maintainers run \`npm run env:pull\` in the checkout` });
    return this.client.db(name);
  }

  async dataset(name: DatasetName): Promise<DatasetDocument | null> {
    this.#datasets ??= this.#readDatasets();
    return (await this.#datasets).get(name) ?? null;
  }

  async #readDatasets(): Promise<Map<string, DatasetDocument>> {
    const documents = await this.database("MONGO_CONTENT_DB_NAME")
      .collection<DatasetDocument>(DATASETS)
      .find({ _id: { $in: Object.keys(CATALOG.datasets) } })
      .toArray();
    return new Map(documents.map((document) => [document._id, document as DatasetDocument]));
  }

  /** The dataset as its slices see it. A parted one has only the parts `keys` names, or every one. */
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
    const { parts } = await readParts(this.database("MONGO_CONTENT_DB_NAME"), { parts: [{ key: partId, partId }] });
    if (parts[0] === undefined) throw refuse({ why: `${dataset} names the part ${partId}, which is not stored` });
    return parts[0].data as Json;
  }

  /** Every stored thing of the kind. A parted dataset's things come with their summary, not their value. */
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
      return documents.length === 0 ? null : kind.documents.toValue(documents, name);
    }
    const data = await this.data(kind.dataset, [name]);
    return kind.slice.list(data).find((thing) => thing.name === name)?.value ?? null;
  }

  async documents(place: { database: DatabaseSetting; collection: string }, filter: Filter<Document>): Promise<Document[]> {
    const key = JSON.stringify([place.database, place.collection, filter]);
    return remembered(this.#documents, key, () => this.database(place.database).collection(place.collection).find(filter).toArray());
  }

  async #listDocuments({ documents }: CollectionKind): Promise<Array<NamedValue<Json>>> {
    const byName = new Map<string, Document[]>();
    for (const document of await this.documents(documents, documents.filter())) {
      const name = documents.nameOf(document);
      byName.set(name, [...(byName.get(name) ?? []), document]);
    }
    return [...byName].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, group]) => ({ name, value: documents.toValue(group, name) }));
  }
}

function remembered<T>(cache: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> {
  const known = cache.get(key) ?? read();
  cache.set(key, known);
  return known;
}
