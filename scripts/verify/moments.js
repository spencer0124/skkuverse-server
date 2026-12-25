const moment = require("moment-timezone");

const KST = "Asia/Seoul";
const DATE = "YYYY-MM-DD";
const SEARCH_DAYS = 400;
const MORNING = { hour: 8, minute: 30 };

const toInstant = (day) => day.format();

function nextMondayJustAfterMidnight(copied) {
  const monday = copied.clone().isoWeekday(1).startOf("day").add(30, "minutes");
  return monday.isAfter(copied) ? monday : monday.add(1, "week");
}

function nextWeekday(copied, matches) {
  const day = copied.clone().startOf("day").set(MORNING);
  for (let i = 0; i < SEARCH_DAYS; i++) {
    day.add(1, "day");
    if (day.isoWeekday() <= 5 && matches(day.format(DATE))) return day;
  }
  return null;
}

/** The instants each side of a comparison answers at, taken from the copied data so no date is typed in. */
function momentsFor(copiedAt, { holidays, restDays, noServiceDays }) {
  const copied = moment(copiedAt).tz(KST);
  const publicHolidays = new Set(holidays);
  const closed = new Set([...restDays, ...noServiceDays]);
  const holiday = nextWeekday(copied, (date) => publicHolidays.has(date));
  if (holiday === null) throw new Error(`the data copy holds no weekday public holiday after ${copied.format(DATE)}`);
  const noShuttle = nextWeekday(copied, (date) => !publicHolidays.has(date) && (closed.has(date) || closed.has(date.slice(5))));
  return [
    { name: "copy", at: toInstant(copied) },
    { name: "monday", at: toInstant(nextMondayJustAfterMidnight(copied)) },
    { name: "holiday", at: toInstant(holiday) },
    ...(noShuttle === null ? [] : [{ name: "no-shuttle", at: toInstant(noShuttle) }]),
  ];
}

/** What the copy says about days: public holidays, the school's rest days and the days a shuttle is taken off. */
async function dayDataOf(database) {
  const campus = database("MONGO_DB_NAME_BUS_CAMPUS");
  const years = await campus.collection("public_holidays").find().toArray();
  const offs = await campus.collection("bus_overrides").find({ type: "noService" }).toArray();
  const rest = await database("MONGO_CONTENT_DB_NAME").collection("datasets").findOne({ _id: "skku-rest-days" });
  const calendars = await database("MONGO_NOTICES_DB_NAME").collection("academic_calendars").find().toArray();
  return {
    holidays: years.flatMap((year) => year.holidays.map((holiday) => holiday.date)),
    restDays: [...Object.keys(rest?.data ?? {}), ...calendars.flatMap((calendar) => (calendar.restDays ?? []).map((day) => day.date))],
    noServiceDays: offs.map((override) => override.date),
  };
}

module.exports = { dayDataOf, momentsFor };
