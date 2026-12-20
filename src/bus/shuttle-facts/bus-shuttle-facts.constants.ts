// CONTRACT(skkuverse-crawler): skkuverse-crawler/py/src/skkuverse_crawler/modules/content/subjects.py (`SUBJECTS`): each
// subject that publishes timetables, and the services whose timetables only its term records hold.
export const SERVICE_IDS_BY_SUBJECT: Readonly<Record<string, readonly string[]>> = {
  "shuttle.campus": ["campus-inja", "campus-jain"],
  "shuttle.commute-jeongja": ["commute-jeongja"],
  "shuttle.commute-jamsil": ["commute-jamsil"],
  "shuttle.commute-dogok": ["commute-dogok"],
  "shuttle.commute-gangnam-yangjae": ["commute-gangnam-yangjae"],
  "shuttle.commute-gwanggyo": ["commute-gwanggyo"],
};

// WHY: an unreadable store recurs on every read; one line a minute, as docs/reference/logging.md asks.
export const SHUTTLE_FACTS_LOG_INTERVAL_MS = 60_000;

// WHY: each replica re-reads the term versions once a minute, so an hour is the most often one refused version is raised.
export const REFUSED_VERSION_ISSUE_INTERVAL_MS = 60 * 60_000;
