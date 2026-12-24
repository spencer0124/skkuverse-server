const { CATALOG } = require("../../cli/datasets/catalog");
const { checkCatalogShape } = require("../../cli/datasets/catalog-shape");
const { buildDocuments, parseTimetableFile } = require("./campus-schedule-file");

const shellWord = (word) => (/^[\w./@:+-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

function loadDataCatalog() {
  const busSchedules = {
    ...CATALOG.collections.busSchedules,
    fromFile: (raw) => buildDocuments(parseTimetableFile(raw)),
    applyCommand: (file, prod, { create = false } = {}) => `npm run schedule -- --file ${shellWord(file)}${create ? " --create" : ""}${prod ? " --prod" : ""}`,
  };
  return checkCatalogShape({ ...CATALOG, collections: { ...CATALOG.collections, busSchedules } });
}

module.exports = { loadDataCatalog };
