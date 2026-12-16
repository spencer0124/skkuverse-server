// SEE: docs/explanation/notices-architecture.md ("Glossary"): the schedule item's enums, which the stored schedule and its wire share.
export const SCHEDULE_STATUSES = ["scheduled", "tentative", "rescheduled", "cancelled", "suspended"] as const;
export const SCHEDULE_FREQUENCIES = ["weekly", "daily"] as const;
export const SCHEDULE_WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

// SEE: docs/explanation/notices-architecture.md ("Glossary"): the vocabularies of the brief and audience blocks, which the stored blocks and their wire share.
export const BRIEF_LANGUAGES = ["ko", "en"] as const;
export const AUDIENCE_LEVELS = ["undergrad", "grad"] as const;
export const AUDIENCE_STATUSES = ["enrolled", "leave", "expected_graduate", "completed", "research_registered", "alumni"] as const;
