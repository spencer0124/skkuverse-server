export const SERVICE_IDS_BY_SUBJECT: Readonly<Record<string, readonly string[]>> = {
  "shuttle.campus": ["campus-inja", "campus-jain"],
  "shuttle.commute-jeongja": ["commute-jeongja"],
  "shuttle.commute-jamsil": ["commute-jamsil"],
  "shuttle.commute-dogok": ["commute-dogok"],
  "shuttle.commute-gangnam-yangjae": ["commute-gangnam-yangjae"],
  "shuttle.commute-gwanggyo": ["commute-gwanggyo"],
};

export const SHUTTLE_FACTS_LOG_INTERVAL_MS = 60_000;

export const REFUSED_VERSION_ISSUE_INTERVAL_MS = 60 * 60_000;
