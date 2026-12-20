import { stationIdParam } from "./subway-arrivals.schema";

describe("stationIdParam", () => {
  it.each(["sungkyunkwan", "hyehwa", "gangnam", "gwanggyo-jungang", "seoul"])("passes %s as it is", (slug) => {
    // Act
    const parsed = stationIdParam.safeParse(slug);

    // Assert
    expect(parsed).toEqual({ success: true, data: slug });
  });

  it.each(["S1-4-420", "KR-1-P153", "Hyehwa", "gwanggyo--jungang", "-hyehwa", "hyehwa-", "hye_hwa", "", "hyehwa "])("refuses %j", (slug) => {
    // Act
    const parsed = stationIdParam.safeParse(slug);

    // Assert
    expect(parsed.success).toBe(false);
  });
});
