describe("the test time zone (ADR 0011, D5)", () => {
  it("puts the epoch at offset zero", () => {
    const offsetMinutes = new Date(0).getTimezoneOffset();

    expect(offsetMinutes).toBe(0);
  });

  it("resolves Intl's default zone to UTC", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    expect(zone).toBe("UTC");
  });

  it("reads a KST midnight's local date as the previous day", () => {
    const kstMidnight = new Date("2026-10-20T00:00:00+09:00");

    const localDate = kstMidnight.getDate();

    expect(localDate).toBe(19);
  });
});
