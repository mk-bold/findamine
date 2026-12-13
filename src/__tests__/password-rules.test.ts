import { describe, it, expect } from "vitest";
import {
  PASSWORD_LENGTH_HINT,
  PASSWORD_MIN_LENGTH,
  PASSWORD_TOO_SHORT_MESSAGE,
  isLongEnoughPassword,
} from "@/lib/auth/password-rules";

describe("password rules", () => {
  it("asks for 10 characters, and says so in the same words everywhere", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(PASSWORD_TOO_SHORT_MESSAGE).toBe("Password must be at least 10 characters");
    expect(PASSWORD_LENGTH_HINT).toBe("At least 10 characters");
  });

  it("accepts a string of 10 or more characters", () => {
    expect(isLongEnoughPassword("ten-chars!")).toBe(true);
    expect(isLongEnoughPassword("a much longer passphrase")).toBe(true);
  });

  it("refuses anything shorter, and anything that is not a string", () => {
    expect(isLongEnoughPassword("nine-char")).toBe(false);
    expect(isLongEnoughPassword("")).toBe(false);
    expect(isLongEnoughPassword(undefined)).toBe(false);
    expect(isLongEnoughPassword(null)).toBe(false);
    expect(isLongEnoughPassword(1234567890)).toBe(false);
    expect(isLongEnoughPassword(["0123456789"])).toBe(false);
  });
});
