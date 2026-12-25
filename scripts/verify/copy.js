// A copy of the collections the public GET routes read, kept as mongod's own files so a run can clone it.
const fs = require("node:fs");
const path = require("node:path");
const { startMongod } = require("./processes");

// By the variable that names each collection's database. A comparison that reads a collection not listed here is
// refused, so a new one is found by running it.
const COLLECTIONS = {
  MONGO_DB_NAME_BUS_CAMPUS: [
    "bus_cache",
    "shuttle_eta",
    "bus_seats",
    "jongro_routes",
    "jongro_route_paths",
    "bus_schedules",
    "bus_overrides",
    "content_terms",
    "public_holidays",
    "subway_arrivals",
  ],
  MONGO_BUILDING_DB_NAME: ["buildings", "spaces", "connections", "facilities", "campus_shapes"],
  MONGO_NOTICES_DB_NAME: ["notices", "link_previews", "academic_calendars"],
  MONGO_EVENTMAP_DB_NAME: ["activations", "places"],
  MONGO_MEALS_DB_NAME: ["meals"],
  MONGO_CONTENT_DB_NAME: ["datasets", "dataset_parts"],
  MONGO_MINIAPPS_DB_NAME: ["sent_notifications", "miniapp_manifests"],
};

// Who wrote or changed a document is not copied. The field stays, so a response that carries it is still compared.
const PERSON_FIELDS = ["author", "updatedBy"];
const REDACTED = "redacted";
const BATCH = 500;

function redact(doc) {
  for (const field of PERSON_FIELDS) {
    if (typeof doc[field] === "string" && doc[field] !== "") doc[field] = REDACTED;
  }
  return doc;
}

// A database the environment does not name is the one, not ending in _dev, that holds its collections.
async function discover(source, variable) {
  const { databases } = await source.db("admin").command({ listDatabases: 1, nameOnly: true });
  const candidates = [];
  for (const { name } of databases.filter((database) => !/_(dev|test)$|^(admin|local|config)$/.test(database.name))) {
    const collections = await source.db(name).listCollections({}, { nameOnly: true }).toArray();
    if (collections.some((collection) => COLLECTIONS[variable].includes(collection.name))) candidates.push(name);
  }
  if (candidates.length === 1) return candidates[0];
  const found = candidates.length === 0 ? "no database holds" : "more than one database holds";
  throw new Error(`set ${variable}: ${found} ${COLLECTIONS[variable].join(" or ")}`);
}

async function databaseNames(source, env) {
  const names = {};
  for (const variable of Object.keys(COLLECTIONS)) names[variable] = env[variable] || (await discover(source, variable));
  return names;
}

// A TTL index would delete documents of the copy as time passes.
async function indexesOf(collection) {
  const indexes = await collection.indexes().catch((err) => {
    if (err.codeName === "NamespaceNotFound") return [];
    throw err;
  });
  return indexes.filter((index) => index.name !== "_id_" && index.expireAfterSeconds === undefined);
}

async function copyCollection(from, to) {
  // Kept as BSON types, so an integral double stays a double in the copy.
  const cursor = from.find({}, { batchSize: BATCH, promoteValues: false });
  let batch = [];
  let count = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    await to.insertMany(batch, { ordered: false });
    count += batch.length;
    batch = [];
  };
  for await (const doc of cursor) {
    batch.push(redact(doc));
    if (batch.length === BATCH) await flush();
  }
  await flush();
  const indexes = (await indexesOf(from)).map(({ v: _v, ns: _ns, ...index }) => index);
  if (indexes.length > 0) await to.createIndexes(indexes);
  return count;
}

/** The server's development mode reads each database under its name plus _dev. */
const localName = (name) => `${name}_dev`;

// A driver error can name the connection string or a host, and this command's output lands in logs.
const scrub = (message) => message.replace(/\S+:\/\/\S+|_mongodb\._tcp\.\S+|\b[\w-]+(?:\.[\w-]+)+:\d+\b/g, "<hidden>");

async function connectSource(sourceUrl) {
  const { MongoClient } = require("mongodb");
  try {
    return await MongoClient.connect(sourceUrl, { readPreference: "secondaryPreferred" });
  } catch (err) {
    throw new Error(`could not connect with MONGO_URL: ${scrub(err.message)}`, { cause: err });
  }
}

/** Copies into `dir` (db/ and copy.json). The database `sourceUrl` reaches is only ever read. */
async function copyData({ sourceUrl, env, dir, run }) {
  const copiedAt = new Date().toISOString();
  const source = await connectSource(sourceUrl);
  const dbPath = path.join(dir, "db");
  fs.mkdirSync(dbPath, { recursive: true });
  const mongod = await startMongod({ dbPath, run });
  try {
    const dbNames = await databaseNames(source, env);
    const counts = {};
    for (const [variable, collections] of Object.entries(COLLECTIONS)) {
      for (const name of collections) {
        const from = source.db(dbNames[variable]).collection(name);
        counts[name] = await copyCollection(from, mongod.client.db(localName(dbNames[variable])).collection(name));
      }
    }
    fs.writeFileSync(path.join(dir, "copy.json"), JSON.stringify({ copiedAt, dbNames, counts }, null, 2));
  } catch (err) {
    throw new Error(`the copy failed: ${scrub(err.message)}`, { cause: err });
  } finally {
    await mongod.stop();
    await source.close();
  }
}

/** A namespace in an agent's words: the collection, and the variable that names its database. */
function describeNamespace(namespace, dbNames) {
  const [database, ...collection] = namespace.split(".");
  const variable = Object.keys(dbNames).find((name) => localName(dbNames[name]) === database);
  return `the collection ${collection.join(".")} of ${variable ?? "a database the copy does not know"}`;
}

/** The namespaces a comparison server may read: what this copy holds, which an older list may have made. */
const namespacesOf = ({ dbNames, counts }) =>
  new Set(
    Object.entries(COLLECTIONS).flatMap(([variable, names]) =>
      names.filter((name) => Object.hasOwn(counts, name)).map((name) => `${localName(dbNames[variable])}.${name}`),
    ),
  );

module.exports = { copyData, describeNamespace, localName, namespacesOf };
