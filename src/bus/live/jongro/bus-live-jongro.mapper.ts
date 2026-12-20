import { toCall } from "../../../shared/call.util";
import { toKstInstant } from "../../../shared/kst-date.util";
import { toServedArsId, toStationStopId } from "../../bus.rules";
import type { StopAliases } from "../../bus.types";
import type { Vehicle, VehiclePosition } from "../../bus.wire";
import type { TimedArrival } from "../../realtime/arrival/bus-realtime-arrival.types";
import type { JongroReading, PlacedArrivalRow, TrackedPosition } from "../../realtime/group/bus-realtime-group.types";
import { toGroupOperation } from "../bus-live.rules";
import type { LiveGroup, LiveStation } from "../bus-live.wire";
import { POSITION_STATUS_BY_TRACKED_STATUS } from "./bus-live-jongro.constants";
import {
  toJongroCall,
  toLowFloor,
  toNearestSlot,
  toOccupancy,
  toOlderInstant,
  toPlateNumber,
  toStationCalls,
  toStationOperation,
  toVehicleStates,
} from "./bus-live-jongro.rules";
import type { JongroStationContext } from "./bus-live-jongro.types";

const SECOND_MS = 1000;

function toStation(row: PlacedArrivalRow, { route, aliases, states }: JongroStationContext): LiveStation {
  const station = route.registryStations[row.stationIndex];
  const arsId = station?.arsId ?? null;
  const rowCalls = row.slots.flatMap((slot) => toJongroCall(slot, row.madeAtMs) ?? []);
  return {
    stationIndex: row.stationIndex,
    stopId: station ? toStationStopId(station, aliases, route.isListed) : null,
    arsId: toServedArsId(arsId),
    operation: toStationOperation(row.slots),
    arrivals: toStationCalls(rowCalls, row.stationIndex, states).map(toCall),
  };
}

function toPosition({ position, tracking, checkedAt }: TrackedPosition): VehiclePosition {
  const observedAtMs = Date.parse(position.observedAt);
  return {
    stationIndex: Number(position.sequence) - 1,
    status: POSITION_STATUS_BY_TRACKED_STATUS[tracking.status],
    progress: tracking.progress,
    sectionMeters: tracking.segmentMeters,
    coords: { lat: Number(position.latitude), lng: Number(position.longitude) },
    nextStationAt: tracking.nextStopInSec === null ? null : toKstInstant(observedAtMs + tracking.nextStopInSec * SECOND_MS),
    positionAt: toKstInstant(observedAtMs),
    checkedAt: toKstInstant(checkedAt.getTime()),
  };
}

function toNearestFields(nearest: TimedArrival | undefined): Pick<Vehicle, "occupancy" | "seatsLeft"> {
  return { occupancy: nearest ? toOccupancy(nearest.arrival) : null, seatsLeft: null };
}

function toTrackedVehicle(tracked: TrackedPosition, namedSlots: readonly TimedArrival[]): Vehicle {
  const { position, tracking } = tracked;
  const trajectory = tracking.trajectory.map(({ atMs, s }) => ({ at: toKstInstant(atMs), s }));
  return {
    id: position.vehicleId,
    plateNumber: toPlateNumber(position.plainNo),
    ...toNearestFields(toNearestSlot(namedSlots, Number(position.sequence))),
    isLowFloor: toLowFloor(position.busType),
    position: toPosition(tracked),
    trajectory: trajectory.length > 0 ? trajectory : null,
  };
}

function toUntrackedVehicle(vehicleId: string, namedSlots: readonly TimedArrival[]): Vehicle {
  const nearest = toNearestSlot(namedSlots, null);
  const plateNumber = nearest ? toPlateNumber(nearest.bus.plainNo) : null;
  return { id: vehicleId, plateNumber, ...toNearestFields(nearest), isLowFloor: toLowFloor(nearest?.bus.busType), position: null, trajectory: null };
}

function toVehicles(reading: JongroReading, stations: readonly LiveStation[]): Vehicle[] {
  const slots = reading.rows.flatMap((row) => row.slots);
  const slotsOf = (vehicleId: string) => slots.filter(({ bus, arrival }) => arrival.stopsAway !== null && bus.vehId === vehicleId);
  const tracked = reading.positions.map((position) => toTrackedVehicle(position, slotsOf(position.position.vehicleId)));
  const trackedIds = new Set(tracked.map(({ id }) => id));
  const namedIds = new Set(stations.flatMap(({ arrivals }) => arrivals.flatMap(({ vehicleId }) => (vehicleId === null ? [] : [vehicleId]))));
  const untracked = [...namedIds].filter((vehicleId) => !trackedIds.has(vehicleId)).map((vehicleId) => toUntrackedVehicle(vehicleId, slotsOf(vehicleId)));
  return [...tracked, ...untracked];
}

export function toLiveJongroGroup(groupId: string, reading: JongroReading, aliases: StopAliases): LiveGroup {
  const states = toVehicleStates(reading);
  const stations = reading.rows.map((row) => toStation(row, { route: reading.route, aliases, states }));
  const updatedAt = toOlderInstant(reading.arrivalsCheckedAt, reading.positionsCheckedAt);
  return {
    groupId,
    stationsVersion: reading.route.stationsVersion,
    updatedAt: updatedAt === null ? null : toKstInstant(updatedAt.getTime()),
    operation: toGroupOperation(stations),
    vehicles: toVehicles(reading, stations),
    stations,
  };
}

export function withSeatsLeft(group: LiveGroup, seatsLeftByVehicleId: ReadonlyMap<string, number>): LiveGroup {
  if (seatsLeftByVehicleId.size === 0) return group;
  return { ...group, vehicles: group.vehicles.map((vehicle) => ({ ...vehicle, seatsLeft: seatsLeftByVehicleId.get(vehicle.id) ?? null })) };
}
