// Asks a server every request of the list, in each language, one at a time.
const { LANGS, toRecord } = require("./compare");
const { REQUESTS, pathsOf } = require("./requests");

const TIMEOUT_MS = 30_000;

async function ask(baseUrl, path, lang) {
  try {
    const res = await fetch(`${baseUrl}/${path}`, { headers: { "accept-language": lang }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return toRecord({ status: res.status, headers: res.headers, text: await res.text() });
  } catch (err) {
    throw new Error(`GET ${path} (${lang}) got no response: ${err.cause?.message ?? err.message}`, { cause: err });
  }
}

/**
 * `plan` is what another server was asked: the same requests are asked again. Without one, the list makes its
 * paths from what this server answers, so ids come from the data.
 */
async function collect(baseUrl, plan) {
  const asked = [];
  const records = {};
  const answered = new Map();
  const found = (route) => {
    if (!answered.has(route)) throw new Error(`${route} is used for ids before the request list asks it`);
    return answered.get(route);
  };
  /** Asks each path in every language and returns what it answered in Korean. */
  async function askAll(route, paths) {
    const pages = [];
    for (const path of paths) {
      asked.push({ route, path });
      for (const lang of LANGS) {
        const record = await ask(baseUrl, path, lang);
        records[`${lang} ${path}`] = record;
        if (lang === "ko" && record.status === 200 && record.bodyType === "json") pages.push({ path, data: record.body.data });
      }
    }
    return pages;
  }

  for (const request of REQUESTS) {
    const paths = plan ? plan.filter((entry) => entry.route === request.route).map((entry) => entry.path) : pathsOf(request, found);
    const pages = await askAll(request.route, paths);
    if (!plan && request.follow) await askAll(request.route, request.follow(pages));
    answered.set(request.route, pages.map((page) => page.data));
  }
  return { plan: asked, records };
}

module.exports = { collect };
