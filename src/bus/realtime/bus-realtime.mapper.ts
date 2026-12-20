const NO_CAR_NUMBER = "----";

export function toCarNumber(plateNo: string | undefined): string {
  return (plateNo || "").trim().slice(-4) || NO_CAR_NUMBER;
}
