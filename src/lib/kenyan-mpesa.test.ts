import { describe, expect, it } from "vitest";
import { isValidKenyanMpesaNumber, normalizeKenyanMpesaNumber } from "./kenyan-mpesa";

describe("Kenyan M-Pesa phone validation", () => {
  it("accepts a valid 07 number", () => {
    expect(isValidKenyanMpesaNumber("0746077521")).toBe(true);
  });

  it("accepts a valid 01 number", () => {
    expect(isValidKenyanMpesaNumber("0112345678")).toBe(true);
  });

  it("accepts the equivalent international format", () => {
    expect(isValidKenyanMpesaNumber("254746077521")).toBe(true);
  });

  it("normalizes formatting characters before validation", () => {
    const normalized = normalizeKenyanMpesaNumber("+254 746-077-521");
    expect(normalized).toBe("254746077521");
    expect(isValidKenyanMpesaNumber(normalized)).toBe(true);
  });

  it("rejects invalid prefixes and incorrect lengths", () => {
    expect(isValidKenyanMpesaNumber("074607752")).toBe(false);
    expect(isValidKenyanMpesaNumber("254246077521")).toBe(false);
    expect(isValidKenyanMpesaNumber("0201234567")).toBe(false);
  });
});
