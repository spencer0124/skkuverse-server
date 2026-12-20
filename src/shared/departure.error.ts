export class DepartureUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DepartureUnavailableError";
  }
}
