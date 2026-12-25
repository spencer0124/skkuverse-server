const { CATALOG } = require("../../cli/datasets/catalog");
const { checkCatalogShape } = require("../../cli/datasets/catalog-shape");
const { splitExpired, timetableIssues } = require("../../cli/datasets/stored-timetables");
const { buildDocuments, parseTimetableFile } = require("./campus-schedule-file");

const shellWord = (word) => (/^[\w./@:+-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

const busSchedules = {
  database: "MONGO_DB_NAME_BUS_CAMPUS",
  name: "bus_schedules",
  projection: { _id: 0, serviceId: 1, patternId: 1, effectiveUntil: 1, "entries.time": 1, "entries.routeType": 1, "entries.stopTimes": 1 },
  keyOf: (doc) => `${doc.serviceId}/${doc.patternId}`,
  splitExpired,
  fromFile: (raw) => buildDocuments(parseTimetableFile(raw)),
  applyCommand: (file, prod, { create = false } = {}) => `npm run schedule -- --file ${shellWord(file)}${create ? " --create" : ""}${prod ? " --prod" : ""}`,
};

function withStoredTimetables(busStops) {
  return {
    ...busStops,
    collections: ["busSchedules", ...busStops.collections],
    issuesOf: (data, context) => [...busStops.issuesOf(data, context), ...timetableIssues(data.sequences, context.collectionOf("busSchedules"))],
  };
}

function loadDataCatalog() {
  const datasets = { ...CATALOG.datasets, "bus-stops": withStoredTimetables(CATALOG.datasets["bus-stops"]) };
  return checkCatalogShape({ ...CATALOG, datasets, collections: { busSchedules, ...CATALOG.collections } });
}

module.exports = { loadDataCatalog };
