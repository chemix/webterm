import { describe, expect, test } from "bun:test";
import { readIntEnv } from "../src/env";

const range = { min: 1, max: 65535 };

describe("readIntEnv", () => {
  test("unset variable falls back to the default", () => {
    expect(readIntEnv("WEBTERM_PORT", 3030, range, {})).toBe(3030);
    expect(
      readIntEnv("WEBTERM_PORT", 3030, range, { OTHER: "1" }),
    ).toBe(3030);
  });

  test("parses a valid integer", () => {
    expect(readIntEnv("WEBTERM_PORT", 3030, range, { WEBTERM_PORT: "3099" })).toBe(
      3099,
    );
  });

  test("accepts the range boundaries", () => {
    expect(readIntEnv("P", 10, range, { P: "1" })).toBe(1);
    expect(readIntEnv("P", 10, range, { P: "65535" })).toBe(65535);
  });

  test("tolerates surrounding whitespace", () => {
    expect(readIntEnv("P", 10, range, { P: " 8080 " })).toBe(8080);
  });

  test("throws on a non-numeric value with a helpful message", () => {
    expect(() => readIntEnv("WEBTERM_PORT", 3030, range, { WEBTERM_PORT: "abc" }))
      .toThrow(
        'WEBTERM_PORT must be an integer between 1 and 65535, got "abc"',
      );
  });

  test("throws on a float", () => {
    expect(() => readIntEnv("P", 10, range, { P: "3.5" })).toThrow(
      'P must be an integer between 1 and 65535, got "3.5"',
    );
  });

  test("throws on a negative number", () => {
    expect(() => readIntEnv("P", 10, range, { P: "-1" })).toThrow(
      'P must be an integer between 1 and 65535, got "-1"',
    );
  });

  test("throws when above the maximum", () => {
    expect(() => readIntEnv("P", 10, range, { P: "65536" })).toThrow(
      'P must be an integer between 1 and 65535, got "65536"',
    );
  });

  test("throws when below the minimum", () => {
    expect(() =>
      readIntEnv("WEBTERM_MAX_SESSIONS", 5, { min: 1, max: 1000 }, {
        WEBTERM_MAX_SESSIONS: "0",
      }),
    ).toThrow(
      'WEBTERM_MAX_SESSIONS must be an integer between 1 and 1000, got "0"',
    );
  });

  test("throws on an empty or whitespace-only value", () => {
    expect(() => readIntEnv("P", 10, range, { P: "" })).toThrow(
      'P must be an integer between 1 and 65535, got ""',
    );
    expect(() => readIntEnv("P", 10, range, { P: "   " })).toThrow(
      "P must be an integer between 1 and 65535",
    );
  });

  test("throws on Infinity and NaN spellings", () => {
    expect(() => readIntEnv("P", 10, range, { P: "Infinity" })).toThrow();
    expect(() => readIntEnv("P", 10, range, { P: "NaN" })).toThrow();
  });

  /* Number() by tyhle zápisy spolkl; v env souboru je ale každý z nich
     spíš překlep, takže je parser odmítá. */
  test.each(["0x10", "1e3", "3.0", "+5", "5 5", "1_000", "12abc", "., "])(
    "throws on the non-decimal spelling %p",
    (value) => {
      expect(() => readIntEnv("P", 10, range, { P: value })).toThrow(
        `P must be an integer between 1 and 65535, got ${JSON.stringify(value)}`,
      );
    },
  );

  /* Naopak tolerované zápisy — zamčeno testem, ať se to nemění náhodou. */
  test("accepts leading zeros and surrounding whitespace", () => {
    expect(readIntEnv("P", 10, range, { P: "007" })).toBe(7);
    expect(readIntEnv("P", 10, range, { P: "42" })).toBe(42);
    expect(readIntEnv("P", 10, range, { P: " 42 " })).toBe(42);
    expect(readIntEnv("P", 10, range, { P: "\t42\n" })).toBe(42);
  });
});
