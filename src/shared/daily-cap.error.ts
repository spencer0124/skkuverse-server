export class DailyCapError extends Error {
  constructor(
    readonly provider: string,
    readonly cap: number,
  ) {
    super(`${provider}: daily cap of ${cap} calls reached`);
    this.name = "DailyCapError";
  }
}
