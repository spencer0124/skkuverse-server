/** ADR 0023 D7. */
import { RATE_LIMITED_BODY } from "../../perimeter/perimeter.ports";
import { classifyDeliveryFailure, toQuotaRefusal } from "./miniapps-notifications.rules";

const withStatus = (status: number): Error => Object.assign(new Error(`sendNotification ${status}: x`), { status });

describe("classifyDeliveryFailure", () => {
  it.each([
    [399, "unknown"],
    [400, "not_sent"],
    [408, "unknown"],
    [429, "not_sent"],
    [500, "unknown"],
  ])("reads a %s as %s, so a status nobody listed as a refusal fails safe as unknown", (status, outcome) => {
    // Act & Assert
    expect(classifyDeliveryFailure(withStatus(status))).toBe(outcome);
  });

  it("reads an error with no status as unknown", () => {
    // Act & Assert
    expect(classifyDeliveryFailure(new TypeError("fetch failed"))).toBe("unknown");
  });
});

describe("toQuotaRefusal", () => {
  it("answers 429 with the public rate-limit code and message", () => {
    // Act
    const refusal = toQuotaRefusal();

    // Assert
    expect([refusal.httpStatus, { error: { code: refusal.code, message: refusal.message } }]).toEqual([429, RATE_LIMITED_BODY]);
  });
});
