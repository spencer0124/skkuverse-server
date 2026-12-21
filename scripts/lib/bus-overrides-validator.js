const Ajv = require("ajv");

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

function bsonTypeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  if (typeof value === "string") return "string";
  if (typeof value === "boolean") return "bool";
  if (typeof value === "number") return Number.isInteger(value) ? "int" : "double";
  return typeof value;
}

const ajv = new Ajv({ allErrors: true, strictTypes: false });
ajv.addKeyword({
  keyword: "bsonType",
  schemaType: ["string", "array"],
  errors: true,
  validate: function hasBsonType(schema, value) {
    const allowed = [].concat(schema);
    hasBsonType.errors = allowed.includes(bsonTypeOf(value)) ? [] : [{ keyword: "bsonType", message: `must be ${allowed.join(" or ")}`, params: {} }];
    return hasBsonType.errors.length === 0;
  },
});
const matchesOverrideSchema = ajv.compile(BUS_OVERRIDES_SCHEMA);

function overrideViolations(doc) {
  matchesOverrideSchema(doc);
  return (matchesOverrideSchema.errors ?? []).map(({ instancePath, message }) => `${instancePath || "document"}: ${message}`);
}

function keyOf(doc, index) {
  const isObject = doc !== null && typeof doc === "object";
  return isObject && typeof doc.serviceId === "string" ? `${doc.serviceId}/${doc.date}` : `#${index}`;
}

function assertValidOverrides(docs) {
  const bad = docs.flatMap((doc, index) => {
    const problems = overrideViolations(doc);
    return problems.length === 0 ? [] : [`${keyOf(doc, index)}: ${problems.join("; ")}`];
  });
  if (bad.length > 0) throw new Error(`bus_overrides would refuse ${bad.length} document(s):\n  ${bad.join("\n  ")}`);
}

module.exports = { BUS_OVERRIDES_VALIDATOR, overrideViolations, assertValidOverrides };
