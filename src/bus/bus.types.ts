export interface TransferLine {
  line: string;
  color: string;
}

/** WHY: what a route's source can ever supply on the live route, so a null there means unknown now (ADR 0019, D2). */
export interface JongroRouteCapabilities {
  readonly positionSource: "gps";
  readonly occupancy: boolean;
  readonly plateNumber: boolean;
  readonly lastBus: boolean;
  readonly lowFloor: boolean;
}

export interface JongroRoute {
  readonly id: string;
  /** WHY: what the pollers and bus_cache keys are named by (`jongro_stations_07`), stated, never read from the id. */
  readonly code: string;
  readonly busRouteId: string;
  readonly capabilities: JongroRouteCapabilities;
  /** WHY: an unlisted route is polled and served on /bus/live, but /bus/config lists no group for it. */
  readonly isListed: boolean;
  readonly pollIntervalMs: number;
}

export interface JongroRouteAttributes {
  readonly themeColor: string;
  readonly iconType: string;
  readonly refreshInterval: number;
  readonly seatCount: number;
  readonly transferLinesByArsId: Readonly<Record<string, ReadonlyArray<TransferLine>>>;
}

// WHY: set here, as the school's page never says it (ADR 0015, D9). A `continuous` service never ends and lists its
// `usualWeekdays` (isoWeekday) as not posted while its term has no record; a `fixed-term` one leaves every list after its dates.
export type ServiceOperation = { operation: "continuous"; usualWeekdays: readonly number[] } | { operation: "fixed-term" };

export type ServiceConfigEntry = ServiceOperation & {
  /** WHY: opt-in, so a new shuttle never loses its timetable to a holiday by default. */
  respectsKoreanHolidays?: boolean;
  /** WHY: opt-in per route type; each one's stop sequence is checked at each bus-stops push. */
  eta?: { routeTypes: string[] };
};

export type ServiceConfigMap = Record<string, ServiceConfigEntry>;

/** WHY: a local stop's claims to TOPIS poles, by ARS number and by TOPIS station id (ADR 0019, D5). */
export interface StopAliases {
  readonly stopIdByArsId: ReadonlyMap<string, string>;
  readonly stopIdByTopisId: ReadonlyMap<string, string>;
}

/** WHY: a stop area member left out: it resolves to no stop, or to one an area (`heldBy`) holds already (ADR 0022, D4). */
export interface LeftOutStopAreaMember { stopAreaId: string; areaIndex: number; memberIndex: number; memberId: string; stopId: string | null; heldBy: string | null }

export interface StopAreaMembership {
  stopAreaIdByStopId: Map<string, string>;
  /** WHY: the member each stop is held through, so a check names it at its path. */
  heldMembers: Array<{ areaIndex: number; memberIndex: number; stopId: string }>;
  leftOutMembers: LeftOutStopAreaMember[];
}

/** WHY: what a TOPIS call came back with: a 2xx body, an error answer's `status` and body, or the `reason` no answer came. */
export interface TopisAnswer { body?: unknown; status?: number; reason?: string; timedOut?: boolean }
