require("dotenv").config();
const cron = require("node-cron");
const axios = require("axios");
const moment = require("moment-timezone");
const fs = require("fs");
const path = require("path");

const SKKU_CAMPUS_MAP =
  "https://www.skku.edu/skku/about/campusInfo/campusMap.do";

const SEOUL_BUS_BASE = "http://ws.bus.go.kr/api/rest";
const SEOUL_BUS_KEY = process.env.SEOUL_BUS_SERVICE_KEY;
const BUS_CONSTANTS = path.join(__dirname, "..", "dist", "src", "bus", "bus.constants.js");
if (!fs.existsSync(BUS_CONSTANTS)) throw new Error(`${BUS_CONSTANTS} is missing: run \`npm run build\` first.`);
const { JONGRO_ROUTES: jongroRoutes } = require(BUS_CONSTANTS);
const buildListUrl = (busRouteId) =>
  `${SEOUL_BUS_BASE}/arrive/getArrInfoByRouteAll?serviceKey=${SEOUL_BUS_KEY}&busRouteId=${busRouteId}&resultType=json`;
const buildLocUrl = (busRouteId) =>
  `${SEOUL_BUS_BASE}/buspos/getBusPosByRtid?serviceKey=${SEOUL_BUS_KEY}&busRouteId=${busRouteId}&resultType=json`;
const jongroApis = jongroRoutes.flatMap((r) => [
  { name: `${r.id}_list`, url: buildListUrl(r.busRouteId) },
  { name: `${r.id}_loc`, url: buildLocUrl(r.busRouteId) },
]);

const APIs = [
  { name: "hssc", url: process.env.API_HSSC_NEW_PROD },
  ...jongroApis,
  {
    name: "building_list_hssc",
    url: SKKU_CAMPUS_MAP,
    params: { mode: "buildList", srSearchValue: "", campusCd: "1" },
  },
  {
    name: "building_list_nsc",
    url: SKKU_CAMPUS_MAP,
    params: { mode: "buildList", srSearchValue: "", campusCd: "2" },
  },
  {
    name: "building_space_list_hssc",
    url: SKKU_CAMPUS_MAP,
    params: { mode: "spaceList", srSearchValue: "", campusCd: "1" },
  },
  {
    name: "building_space_list_nsc",
    url: SKKU_CAMPUS_MAP,
    params: { mode: "spaceList", srSearchValue: "", campusCd: "2" },
  },
];

const FIXTURES_DIR = path.join(__dirname, "..", "__fixtures__");

async function collectAll() {
  const now = moment().tz("Asia/Seoul");
  const dateStr = now.format("YYYY-MM-DD");
  const timeStr = now.format("HHmm");
  const timestamp = now.format();

  const results = await Promise.allSettled(
    APIs.map((api) =>
      axios
        .get(api.url, { timeout: 15000, params: api.params })
        .then((r) => ({ api, data: r.data }))
    )
  );

  results.forEach((result, i) => {
    const dir = path.join(FIXTURES_DIR, dateStr, APIs[i].name);
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${timeStr}.json`);

    if (result.status === "fulfilled") {
      fs.writeFileSync(
        filePath,
        JSON.stringify(
          {
            timestamp,
            api: APIs[i].name,
            status: "success",
            data: result.value.data,
          },
          null,
          2
        )
      );
    } else {
      fs.writeFileSync(
        filePath,
        JSON.stringify(
          {
            timestamp,
            api: APIs[i].name,
            status: "error",
            error: result.reason.message,
          },
          null,
          2
        )
      );
    }
  });

  const successCount = results.filter(
    (r) => r.status === "fulfilled"
  ).length;
  console.log(
    `[${timestamp}] Collected ${successCount}/${APIs.length} APIs (saved to __fixtures__/${dateStr}/*/${timeStr}.json)`
  );
}

if (!SEOUL_BUS_KEY) {
  console.error(
    "Missing env variable: SEOUL_BUS_SERVICE_KEY (required for every jongro_* fixture). Check your .env file.",
  );
  process.exit(1);
}
const missing = APIs.filter((api) => !api.url).map((api) => api.name);
if (missing.length > 0) {
  console.error(
    `Missing env variables for: ${missing.join(", ")}\nCheck your .env file.`
  );
  process.exit(1);
}

collectAll();

cron.schedule("*/30 * * * *", collectAll, { timezone: "Asia/Seoul" });

console.log("Data collector started. Press Ctrl+C to stop.");
