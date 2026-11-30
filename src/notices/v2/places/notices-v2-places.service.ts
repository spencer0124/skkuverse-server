import { Injectable } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import { toKstDate } from "../../../shared/kst-date.util";
import { NoticesScheduleService } from "../../schedule/notices-schedule.service";
import { MAX_ANSWERED_DAYS } from "./notices-v2-places.constants";
import type { PlacedNoticeRow } from "./notices-v2-places.document";
import { toDayNotice, toPlacesDay } from "./notices-v2-places.mapper";
import { NoticesV2PlacesRepository } from "./notices-v2-places.repository";
import { selectEarliestCopies } from "./notices-v2-places.rules";
import type { PlacedNotice } from "./notices-v2-places.types";
import type { NoticePlacesDay } from "./notices-v2-places.wire";

interface PlacedRead { rows: readonly PlacedNoticeRow[]; notices: PlacedNotice[]; days: Map<string, NoticePlacesDay> }

@Injectable()
export class NoticesV2PlacesService {
  private read: PlacedRead | null = null;

  constructor(
    private readonly repository: NoticesV2PlacesRepository,
    private readonly schedules: NoticesScheduleService,
    private readonly clock: Clock,
  ) {}

  async describeDay(date: string | undefined): Promise<NoticePlacesDay> {
    const day = date ?? toKstDate(this.clock.now());
    const read = await this.readPlacedNotices();
    const answered = read.days.get(day);
    if (answered) return answered;
    const answer = toPlacesDay(day, read.notices, await this.schedules.describeDay(read.notices.map(({ items }) => items), day));
    if (read.days.size >= MAX_ANSWERED_DAYS) read.days.delete(read.days.keys().next().value ?? day);
    read.days.set(day, answer);
    return answer;
  }

  // WHY: the read returns the same rows until its cache reloads, so each schedule is parsed, and each day answered, once per read.
  private async readPlacedNotices(): Promise<PlacedRead> {
    const rows = await this.repository.listPlacedNotices();
    if (this.read?.rows !== rows) this.read = { rows, notices: selectEarliestCopies(rows).map((row) => ({ notice: toDayNotice(row), items: this.schedules.parseSchedule(row) })), days: new Map() };
    return this.read;
  }
}
