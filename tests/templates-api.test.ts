import { describe, expect, test } from "bun:test";
import {
  MAX_TEMPLATE_BODY_BYTES,
  TEMPLATE_LIMITS,
  parseTemplateInput,
} from "../src/template-input";

const repeat = (n: number) => "x".repeat(n);

const valid = {
  label: "Seznam souborů",
  command: "ls -la",
  description: "Vypíše obsah adresáře",
  example: "ls -la /var/www",
  category: "files",
  tags: ["fs", "list"],
  shortcut: "Ctrl+L",
};

describe("parseTemplateInput — happy path", () => {
  test("accepts a full valid input", () => {
    expect(parseTemplateInput(valid)).toEqual(valid);
  });

  test("accepts a minimal input and fills the optional fields", () => {
    expect(parseTemplateInput({ label: "A", command: "true" })).toEqual({
      label: "A",
      command: "true",
      description: "",
      example: "",
      category: "",
      tags: [],
      shortcut: null,
    });
  });

  test("trims label and shortcut, keeps command verbatim", () => {
    const input = parseTemplateInput({
      label: "  A  ",
      command: "  echo hi  ",
      shortcut: "  Ctrl+K  ",
    });
    expect(input?.label).toBe("A");
    expect(input?.command).toBe("  echo hi  ");
    expect(input?.shortcut).toBe("Ctrl+K");
  });

  test("ignores unknown extra fields (locked behaviour)", () => {
    const input = parseTemplateInput({
      ...valid,
      id: 42,
      deletedAt: 1,
      __proto__banana: true,
    });
    expect(input).toEqual(valid);
  });
});

describe("parseTemplateInput — required fields", () => {
  test.each([
    ["null body", null],
    ["non-object body", "ls"],
    ["array body", ["ls"]],
    ["missing label", { command: "ls" }],
    ["missing command", { label: "A" }],
    ["blank label", { label: "   ", command: "ls" }],
    ["blank command", { label: "A", command: "   " }],
    ["non-string label", { label: 1, command: "ls" }],
    ["non-string command", { label: "A", command: 1 }],
  ])("rejects %s", (_name, body) => {
    expect(parseTemplateInput(body)).toBeNull();
  });
});

describe("parseTemplateInput — length limits", () => {
  const cases: Array<[keyof typeof TEMPLATE_LIMITS, string]> = [
    ["label", "label"],
    ["command", "command"],
    ["description", "description"],
    ["example", "example"],
    ["category", "category"],
    ["shortcut", "shortcut"],
  ];

  for (const [limitKey, field] of cases) {
    const limit = TEMPLATE_LIMITS[limitKey] as number;

    test(`${field} of exactly ${limit} chars is accepted`, () => {
      const body = { label: "A", command: "ls", [field]: repeat(limit) };
      const parsed = parseTemplateInput(body);
      expect(parsed).not.toBeNull();
      expect((parsed as Record<string, unknown>)[field]).toBe(repeat(limit));
    });

    test(`${field} of ${limit + 1} chars is rejected`, () => {
      expect(
        parseTemplateInput({ label: "A", command: "ls", [field]: repeat(limit + 1) }),
      ).toBeNull();
    });
  }
});

describe("parseTemplateInput — tags", () => {
  const tags = (count: number, length = 3) =>
    Array.from({ length: count }, () => repeat(length));

  test(`accepts exactly ${TEMPLATE_LIMITS.tagCount} tags`, () => {
    const parsed = parseTemplateInput({
      label: "A",
      command: "ls",
      tags: tags(TEMPLATE_LIMITS.tagCount),
    });
    expect(parsed?.tags).toHaveLength(TEMPLATE_LIMITS.tagCount);
  });

  test(`rejects ${TEMPLATE_LIMITS.tagCount + 1} tags`, () => {
    expect(
      parseTemplateInput({
        label: "A",
        command: "ls",
        tags: tags(TEMPLATE_LIMITS.tagCount + 1),
      }),
    ).toBeNull();
  });

  test(`accepts a tag of exactly ${TEMPLATE_LIMITS.tagLength} chars`, () => {
    expect(
      parseTemplateInput({
        label: "A",
        command: "ls",
        tags: [repeat(TEMPLATE_LIMITS.tagLength)],
      }),
    ).not.toBeNull();
  });

  test(`rejects a tag of ${TEMPLATE_LIMITS.tagLength + 1} chars`, () => {
    expect(
      parseTemplateInput({
        label: "A",
        command: "ls",
        tags: [repeat(TEMPLATE_LIMITS.tagLength + 1)],
      }),
    ).toBeNull();
  });

  test("rejects a non-string tag", () => {
    expect(
      parseTemplateInput({ label: "A", command: "ls", tags: ["ok", 42] }),
    ).toBeNull();
  });

  test("rejects an empty or blank tag", () => {
    expect(
      parseTemplateInput({ label: "A", command: "ls", tags: [""] }),
    ).toBeNull();
    expect(
      parseTemplateInput({ label: "A", command: "ls", tags: ["  "] }),
    ).toBeNull();
  });

  test("rejects tags that are not an array", () => {
    expect(
      parseTemplateInput({ label: "A", command: "ls", tags: "fs,list" }),
    ).toBeNull();
  });

  test("missing tags become an empty array", () => {
    expect(parseTemplateInput({ label: "A", command: "ls" })?.tags).toEqual([]);
  });
});

describe("parseTemplateInput — shortcut", () => {
  test("blank or non-string shortcut becomes null", () => {
    expect(
      parseTemplateInput({ label: "A", command: "ls", shortcut: "  " })?.shortcut,
    ).toBeNull();
    expect(
      parseTemplateInput({ label: "A", command: "ls", shortcut: 5 })?.shortcut,
    ).toBeNull();
    expect(
      parseTemplateInput({ label: "A", command: "ls", shortcut: null })?.shortcut,
    ).toBeNull();
  });
});

describe("body size limit", () => {
  test("is 64 KB", () => {
    expect(MAX_TEMPLATE_BODY_BYTES).toBe(65536);
  });
});
