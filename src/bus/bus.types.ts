export type Kilometers = number;

export interface TransferLine {
  line: string;
  color: string;
}

export interface JongroRouteCapabilities {
  readonly positionSource: "gps";
  readonly occupancy: boolean;
  readonly plateNumber: boolean;
  readonly lastBus: boolean;
  readonly lowFloor: boolean;
}

export interface JongroRoute {
  readonly id: string;
  readonly code: string;
  readonly busRouteId: string;
  readonly capabilities: JongroRouteCapabilities;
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

export type ServiceOperation = { operation: "continuous"; usualWeekdays: readonly number[] } | { operation: "fixed-term" };

export type ServiceConfigEntry = ServiceOperation & {
  respectsKoreanHolidays?: boolean;
  eta?: { routeTypes: string[] };
};

export type ServiceConfigMap = Record<string, ServiceConfigEntry>;

export interface StopAliases {
  readonly stopIdByArsId: ReadonlyMap<string, string>;
  readonly stopIdByTopisId: ReadonlyMap<string, string>;
}

export interface LeftOutStopAreaMember { stopAreaId: string; areaIndex: number; memberIndex: number; memberId: string; stopId: string | null; heldBy: string | null }

export interface StopAreaMembership {
  stopAreaIdByStopId: Map<string, string>;
  heldMembers: Array<{ areaIndex: number; memberIndex: number; stopId: string }>;
  leftOutMembers: LeftOutStopAreaMember[];
}

export interface TopisAnswer { body?: unknown; status?: number; reason?: string; timedOut?: boolean }
