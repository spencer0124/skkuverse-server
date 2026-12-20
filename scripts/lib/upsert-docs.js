"use strict";

const { isDeepStrictEqual } = require("util");

async function upsertDocs(collection, docs, now, comparedFields) {
  if (docs.length === 0) return { inserted: 0, updated: 0, unchanged: 0 };

  const existing = new Map(
    (await collection.find({ _id: { $in: docs.map((d) => d._id) } }).toArray()).map(
      (doc) => [doc._id, doc],
    ),
  );

  const changed = docs.filter((doc) => {
    const prior = existing.get(doc._id);
    if (!prior) return true;
    return !comparedFields.every((field) => isDeepStrictEqual(prior[field], doc[field]));
  });
  if (changed.length === 0) {
    return { inserted: 0, updated: 0, unchanged: docs.length };
  }

  const operations = changed.map((doc) => {
    const { _id, ...rest } = doc;
    return {
      updateOne: {
        filter: { _id },
        update: { $set: { ...rest, updatedAt: now } },
        upsert: true,
      },
    };
  });

  const result = await collection.bulkWrite(operations, { ordered: false });
  return {
    inserted: result.upsertedCount,
    updated: result.modifiedCount,
    unchanged: docs.length - changed.length,
  };
}

module.exports = { upsertDocs };
