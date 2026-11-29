/**
 * The audience the detail serves: each value once, in stored order, whatever number of quotes stored it, and no
 * quote. The brief and the refs need no mapping: their schemas already parse to the shape they are served in.
 */
import { toAudience } from "./notices-blocks.mapper";

describe("toAudience, the excluded levels", () => {
  it("serves each excluded level once, in stored order, beside the included ones", () => {
    // Arrange
    const stored = {
      level: { include: [{ value: "grad" as const }], exclude: [{ value: "undergrad" as const }, { value: "undergrad" as const }] },
      status: { include: [], exclude: [] },
      version: "audience-2",
    };

    // Act & Assert
    expect(toAudience(stored).level).toEqual({ include: ["grad"], exclude: ["undergrad"] });
  });
});

describe("toAudience", () => {
  it("serves each value once, in stored order, whatever number of quotes stored it", () => {
    // Arrange
    const stored = {
      level: { include: [{ value: "grad" as const }, { value: "undergrad" as const }, { value: "grad" as const }], exclude: [] },
      status: { include: [{ value: "leave" as const }, { value: "enrolled" as const }, { value: "leave" as const }], exclude: [{ value: "alumni" as const }, { value: "alumni" as const }] },
      version: "audience-1",
    };

    // Act & Assert
    expect(toAudience(stored)).toEqual({ level: { include: ["grad", "undergrad"], exclude: [] }, status: { include: ["leave", "enrolled"], exclude: ["alumni"] }, version: "audience-1" });
  });

  it("serves empty lists as they are stored", () => {
    // Arrange
    const stored = { level: { include: [], exclude: [] }, status: { include: [], exclude: [] }, version: "audience-1" };

    // Act & Assert
    expect(toAudience(stored)).toEqual({ level: { include: [], exclude: [] }, status: { include: [], exclude: [] }, version: "audience-1" });
  });
});
