import type { JourneyDeparturesService } from "../../../../src/journey/departures/journey-departures.service";
import type { JourneySourceId } from "../../../../src/journey/journey.types";
import { DepartureUnavailableError } from "../../../../src/shared/departure.error";
import type { DepartureBoard, DepartureQuery } from "../../../../src/shared/departure.types";
import type { PublicOf } from "../public-of";

export class FakeJourneyDeparturesService implements PublicOf<JourneyDeparturesService> {
  boards = new Map<string, DepartureBoard>();
  failWith = new Map<string, Error>();
  publicHolidays = new Set<string>();
  failHolidaysWith: Error | null = null;
  holidayReads: string[][] = [];
  queries: Array<{ source: JourneySourceId; query: DepartureQuery }> = [];

  async listDepartures(source: JourneySourceId, query: DepartureQuery): Promise<DepartureBoard> {
    this.queries.push({ source, query });
    const failure = this.failWith.get(query.lineId);
    if (failure) throw failure;
    const board = this.boards.get(query.lineId);
    if (!board) throw new DepartureUnavailableError(`no board for ${query.lineId}`);
    return structuredClone(board);
  }

  async listPublicHolidays(dates: readonly string[]): Promise<ReadonlySet<string>> {
    this.holidayReads.push([...dates]);
    if (this.failHolidaysWith) throw this.failHolidaysWith;
    return new Set(dates.filter((date) => this.publicHolidays.has(date)));
  }
}
