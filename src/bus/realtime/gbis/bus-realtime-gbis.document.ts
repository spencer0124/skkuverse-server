export interface VehicleSeats {
  vehicleId: string;
  seatsLeft: number | null;
}

export interface BusSeatsDocument {
  _id: string;
  seats: VehicleSeats[];
  checkedAt: Date;
}
