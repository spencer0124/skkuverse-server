type Screen = Record<string, unknown>;
type Group = { id: string; screenType?: string; screen: Screen } & Record<string, unknown>;

const LIVE_KEYS = ["liveEndpoint", "isLoop", "capabilities"] as const;

export function liveScreenOf(groupId: string): Screen | undefined {
  if (groupId === "hssc") {
    return { liveEndpoint: "/bus/live/hssc", isLoop: true, capabilities: { positionSource: "stopEvents", occupancy: false, plateNumber: false, lastBus: false, lowFloor: false } };
  }
  if (!groupId.startsWith("jongro")) return undefined;
  return { liveEndpoint: `/bus/live/${groupId}`, isLoop: false, capabilities: { positionSource: "gps", occupancy: true, plateNumber: true, lastBus: true, lowFloor: true } };
}

export function withLiveScreen<T>(pinned: T): T {
  const group = structuredClone(pinned) as unknown as Group;
  const live = liveScreenOf(group.id);
  return (live ? { ...group, screen: { ...group.screen, ...live } } : group) as unknown as T;
}

export function withoutLiveScreen<T>(body: T): T {
  const copy = structuredClone(body) as unknown as { groups?: Group[] } & Partial<Group>;
  const groups = copy.groups ?? [copy as Group];
  for (const group of groups) {
    if (group.screen) for (const key of LIVE_KEYS) delete group.screen[key];
  }
  return copy as unknown as T;
}
