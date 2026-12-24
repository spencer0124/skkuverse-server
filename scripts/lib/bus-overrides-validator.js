const OBJECT_ITEMS = { bsonType: "array", items: { bsonType: "object" } };

const BUS_OVERRIDES_SCHEMA = {
  bsonType: "object",
  required: ["serviceId", "date", "type", "notices"],
  properties: {
    serviceId: { bsonType: "string" },
    date: { bsonType: "string" },
    type: { enum: ["replace", "noService"] },
    label: { bsonType: ["string", "null"] },
    notices: OBJECT_ITEMS,
    entries: OBJECT_ITEMS,
  },
  anyOf: [
    { properties: { type: { enum: ["replace"] } }, required: ["entries"] },
    { properties: { type: { enum: ["noService"] } } },
  ],
};

const BUS_OVERRIDES_VALIDATOR = { $jsonSchema: BUS_OVERRIDES_SCHEMA };

module.exports = { BUS_OVERRIDES_VALIDATOR };
