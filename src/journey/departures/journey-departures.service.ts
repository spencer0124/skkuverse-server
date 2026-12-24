import { Injectable } from "@nestjs/common";
import { BusDeparturesTimetableService } from "../../bus/departures/timetable/bus-departures-timetable.service";
import { BusDeparturesTopisService } from "../../bus/departures/topis/bus-departures-topis.service";
import { CalendarService } from "../../calendar/calendar.service";
import type { DepartureBoard, DepartureQuery } from "../../shared/departure.types";
import { SubwayTimetableDeparturesService } from "../../subway/timetable/departures/subway-timetable-departures.service";
import type { JourneySourceId } from "../journey.types";

@Injectable()
export class JourneyDeparturesService {
  constructor(
    private readonly timetable: BusDeparturesTimetableService,
    private readonly subway: SubwayTimetableDeparturesService,
    private readonly topis: BusDeparturesTopisService,
    private readonly calendar: CalendarService,
  ) {}

  listDepartures(source: JourneySourceId, query: DepartureQuery): Promise<DepartureBoard> {
    const doorBySource: Readonly<Record<JourneySourceId, () => Promise<DepartureBoard>>> = {
      busTimetable: () => this.timetable.listDepartures(query),
      subway: () => this.subway.listDepartures(query),
      topis: () => this.topis.listDepartures(query),
    };
    return doorBySource[source]();
  }

  async listPublicHolidays(dates: readonly string[]): Promise<ReadonlySet<string>> {
    const names = await Promise.all(dates.map((date) => this.calendar.publicHolidayName(date)));
    return new Set(dates.filter((_date, index) => names[index] !== null));
  }
}
