import { getRoutes as declaredRoutes } from "../helpers/architecture/route-params";

const { collect } = require("../../scripts/verify/collect");
const { LEFT_OUT, LEFT_OUT_PARAMS, REQUESTS } = require("../../scripts/verify/requests");

const getRoutes = (): string[] => declaredRoutes().map((route) => route.path);

const asked: string[] = REQUESTS.map(({ route }: { route: string }) => route);

describe("the request list of npm run verify", () => {
  it("asks for every GET route, or says why it does not", () => {
    const routes = getRoutes();

    const missing = routes.filter((route) => !asked.includes(route) && !(route in LEFT_OUT));

    expect(routes.length).toBeGreaterThan(30);
    expect(missing).toEqual([]);
  });

  it("names no route the server does not have, and none twice", () => {
    const routes = getRoutes();
    const listed = [...asked, ...Object.keys(LEFT_OUT)];

    expect(listed.filter((route) => !routes.includes(route))).toEqual([]);
    expect(listed.filter((route, index) => listed.indexOf(route) !== index)).toEqual([]);
  });

  it("gives each route it leaves out a reason", () => {
    const reasons: string[] = Object.values(LEFT_OUT);

    expect(reasons.filter((reason) => reason.split(" ").length < 5)).toEqual([]);
  });
});

// The least an answer must hold for the list to make its next paths from it, by the path that gives it.
const ANSWERS: [RegExp, unknown][] = [
  [/^games$/, { games: [{ id: "game" }] }],
  [/^building\/list/, { buildings: [{ _id: 1, name: { ko: "building" } }] }],
  [/^building\/1$/, { building: { _id: 1 }, facilities: [{ kind: "printer", label: { ko: "프린터" } }] }],
  [/^subway\/stations$/, { stations: [{ id: "station" }] }],
  [/^bus\/stops$/, { stops: [{ id: "stop" }] }],
  [/^bus\/config$/, { groups: [{ id: "group" }] }],
  [/^bus\/config\/group$/, { screen: { liveEndpoint: "/bus/live/group", dataEndpoint: "/bus/realtime/data/group", services: [{ serviceId: "service" }] } }],
  [/^bus\/schedule\/data\/service\/week/, { from: "2026-12-28" }],
  [/^meals\?/, { date: "2026-12-25" }],
  [/^miniapps$/, { miniApps: [{ id: "miniapp" }] }],
  [/^notices\/tabs$/, { tabs: [{ fixed: { sourceId: "board" } }] }],
  [/^v2\/notices\/places/, { from: "2026-12-25", to: "2026-12-31", buildings: [] }],
  [/^v2\/notices(\/source\/board)?(\?|$)/, { notices: [{ sourceId: "board", articleNo: 1, title: "장학 안내" }], nextCursor: "next" }],
  [/^v2\/notices\/board\/1$/, { shareUrl: "https://example.invalid/n/abcdefgh", schedule: [{ start: {}, end: {} }] }],
];

async function answer(url: unknown): Promise<Response> {
  const path = new URL(String(url)).href.split("http://server/")[1]!;
  const data = ANSWERS.find(([pattern]) => pattern.test(decodeURIComponent(path)))?.[1] ?? {};
  return new Response(JSON.stringify({ meta: {}, data }), { headers: { "content-type": "application/json" } });
}

interface Asked {
  route: string;
  path: string;
}

describe("the parameters npm run verify sends", () => {
  let plan: Asked[] = [];

  beforeAll(async () => {
    const fetched = jest.spyOn(globalThis, "fetch").mockImplementation(answer);
    ({ plan } = await collect("http://server"));
    fetched.mockRestore();
  });

  const queriesOf = (route: string) => plan.filter((entry) => entry.route === route).map((entry) => new URL(entry.path, "http://server/").searchParams);

  const taken = () =>
    declaredRoutes()
      .filter((route) => !(route.path in LEFT_OUT))
      .flatMap((route) => route.query().map((param) => ({ ...param, route: route.path, id: `${route.path}?${param.name}` })));

  it("holds every query parameter a GET route takes, and each value of an enum one", () => {
    const params = taken();

    const unsent = params
      .filter(({ id }) => !(id in LEFT_OUT_PARAMS))
      .flatMap(({ route, name, values, id }) => {
        const sent = queriesOf(route).flatMap((query) => query.getAll(name));
        if (sent.length === 0) return [id];
        return values.filter((value) => !sent.includes(value)).map((value) => `${id}=${value}`);
      });

    expect(params.length).toBeGreaterThan(10);
    expect(unsent).toEqual([]);
  });

  it("fills every path parameter", () => {
    const unfilled = plan.filter((entry) => entry.path.includes(":")).map((entry) => entry.path);
    const unasked = declaredRoutes()
      .filter((route) => route.path.includes(":") && !(route.path in LEFT_OUT) && !plan.some((entry) => entry.route === route.path))
      .map((route) => route.path);

    expect([...unfilled, ...unasked]).toEqual([]);
  });

  it("leaves out only a parameter a route takes, and says why", () => {
    const known = taken().map((param) => param.id);
    const left = Object.entries(LEFT_OUT_PARAMS as Record<string, string>);

    expect(left.filter(([id, reason]) => !known.includes(id) || reason.split(" ").length < 5)).toEqual([]);
  });
});
