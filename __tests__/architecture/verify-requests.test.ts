import { readSource, sourceFiles } from "../helpers/architecture/tree";
import { routeHandlersIn } from "../helpers/architecture/routes";

const { LEFT_OUT, REQUESTS } = require("../../scripts/verify/requests");

const getRoutes = (): string[] =>
  sourceFiles()
    .flatMap((file) => routeHandlersIn(file, readSource(file)))
    .filter((route) => route.method === "GET")
    .map((route) => route.path);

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
