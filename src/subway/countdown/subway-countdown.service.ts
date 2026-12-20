import { Injectable } from "@nestjs/common";
import type { CountdownRow } from "../subway.types";
import { toFirstPublishedRows } from "./subway-countdown.rules";

@Injectable()
export class SubwayCountdownService {
  private firstPublishedRows: readonly CountdownRow[] = [];

  listFirstPublishedRows(rows: readonly CountdownRow[]): CountdownRow[] {
    this.firstPublishedRows = toFirstPublishedRows(this.firstPublishedRows, rows);
    return [...this.firstPublishedRows];
  }
}
