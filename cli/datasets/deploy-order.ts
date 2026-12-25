const END = "(?=;|$)";

const NOT_IN_CODE = [
  `" is not a bus group${END}`,
  `" is not a served subway station${END}`,
  `" is not in (?:busGroups|busServices|jongroRoutes|subwayPlatforms|subwayStations)${END}`,
  `: unknown service${END}`,
  `" is not a (?:platform|route|station) the checked-out code serves${END}`,
  "is neither the web view nor a first-party origin in ",
  "has no first-party game origin in ",
];

const STILL_IN_CODE = [
  `^(?:bus group|subway station) "[^"]+" is not placed${END}`,
  "the checked-out code serves (?:it|\"[^\"]+\"), so it needs ",
  `^first-party origin \\S+ belongs to "[^"]+", which is not registered${END}`,
  `opted in to estimates but has no stop sequence${END}`,
  "has a travel strategy in ",
];

const anyOf = (patterns: readonly string[]): RegExp => new RegExp(patterns.join("|"));

const [ADDED, DROPPED] = [anyOf(NOT_IN_CODE), anyOf(STILL_IN_CODE)];

export function withDeployOrder<P extends { message: string }>(problem: P, judge: "release" | "checkout"): P {
  const { message } = problem;
  const [isAdded, isDropped] = [ADDED.test(message), DROPPED.test(message)];
  if (!isAdded && !isDropped) return problem;
  if (judge === "checkout") return { ...problem, message: `${message}; if this checkout's code adds or drops it, deploy the code first and store the data right after` };
  if (isAdded) return { ...problem, message: `${message}; the live release does not know it: if new code adds it, deploy that first and store this right after` };
  return { ...problem, message: `${message}; the live release still serves it: deploy the code without it first and store this right after` };
}
