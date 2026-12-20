import { Injectable } from "@nestjs/common";
import { BusDeparturesTimetableService } from "../../bus/departures/timetable/bus-departures-timetable.service";
import { BusDeparturesTopisService } from "../../bus/departures/topis/bus-departures-topis.service";
import type { DepartureBoard, DepartureQuery } from "../../shared/departure.types";
import { SubwayTimetableDeparturesService } from "../../subway/timetable/departures/subway-timetable-departures.service";
import type { JourneySourceId } from "../journey.types";

@Injectable()
export class JourneyDeparturesService {
  constructor(
    private readonly timetable: BusDeparturesTimetableService,
    private readonly subway: SubwayTimetableDeparturesService,
    private readonly topis: BusDeparturesTopisService,
  ) {}

  listDepartures(source: JourneySourceId, query: DepartureQuery): Promise<DepartureBoard> {
    const doorBySource: Readonly<Record<JourneySourceId, () => Promise<DepartureBoard>>> = {
      busTimetable: () => this.timetable.listDepartures(query),
      subway: () => this.subway.listDepartures(query),
      topis: () => this.topis.listDepartures(query),
    };
    return doorBySource[source]();
  }
}
