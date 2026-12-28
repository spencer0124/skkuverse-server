import { z } from "zod";

export const instantText = z.iso.datetime({ offset: true, error: "must be a time with its offset, as 2027-05-20T18:00:00+09:00" });
