import { Injectable } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import { toKstDate } from "../../../shared/kst-date.util";
import { NoticesScheduleService } from "../../schedule/notices-schedule.service";
import { MAX_ANSWERED_WINDOWS } from "./notices-v2-places.constants";
import type { PlacedNoticeRow } from "./notices-v2-places.document";
import { toPlacesNotice, toPlacesWindow } from "./notices-v2-places.mapper";
import { NoticesV2PlacesRepository } from "./notices-v2-places.repository";
import { selectEarliestCopies, toDefaultWindow } from "./notices-v2-places.rules";
import type { PlacedNotice, PlacesWindow } from "./notices-v2-places.types";
import type { NoticePlacesWindow } from "./notices-v2-places.wire";

interface PlacedRead { rows: readonly PlacedNoticeRow[]; notices: PlacedNotice[]; answers: Map<string, Promise<NoticePlacesWindow>> }

@Injectable()
export class NoticesV2PlacesService {
  private read: PlacedRead | null = null;

  constructor(
    private readonly repository: NoticesV2PlacesRepository,
    private readonly schedules: NoticesScheduleService,
    private readonly clock: Clock,
  ) {}

  async describeWindow(asked: PlacesWindow | null): Promise<NoticePlacesWindow> {
    const window = asked ?? toDefaultWindow(toKstDate(this.clock.now()));
    const read = await this.readPlacedNotices();
    return read.answers.get(`${window.from}/${window.to}`) ?? this.answerWindow(read, window);
  }

  // WHY: the answer is kept as it is computed, so requests that ask at once share it; a failed one is dropped, so the next retries.
  private answerWindow(read: PlacedRead, { from, to }: PlacesWindow): Promise<NoticePlacesWindow> {
    const key = `${from}/${to}`;
    if (read.answers.size >= MAX_ANSWERED_WINDOWS) read.answers.delete(read.answers.keys().next().value ?? key);
    const answer = this.schedules.describeWindow(read.notices.map(({ items }) => items), from, to).then((entries) => toPlacesWindow({ from, to }, read.notices, entries));
    read.answers.set(key, answer);
    answer.catch(() => read.answers.get(key) === answer && read.answers.delete(key));
    return answer;
  }

  // WHY: the read returns the same rows until its cache reloads, so each schedule is parsed, and each window answered, once per read.
  private async readPlacedNotices(): Promise<PlacedRead> {
    const rows = await this.repository.listPlacedNotices();
    if (this.read?.rows !== rows) this.read = { rows, notices: selectEarliestCopies(rows).map((row) => ({ notice: toPlacesNotice(row), items: this.schedules.parseSchedule(row) })), answers: new Map() };
    return this.read;
  }
}
