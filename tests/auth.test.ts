import { expect, test } from "bun:test";
import { isAuthorized } from "../src/auth";

test("rejects missing token", () => {
  expect(isAuthorized(new URL("http://localhost/pty"), "secret")).toBe(false);
});

test("accepts matching token", () => {
  expect(isAuthorized(new URL("http://localhost/pty?token=secret"), "secret")).toBe(true);
});

test("rejects mismatched token", () => {
  expect(isAuthorized(new URL("http://localhost/pty?token=wrong"), "secret")).toBe(false);
});

test("rejects when expectedToken is undefined", () => {
  expect(isAuthorized(new URL("http://localhost/pty?token=secret"), undefined)).toBe(false);
});

test("rejects placeholder token even if matched", () => {
  expect(isAuthorized(new URL("http://localhost/pty?token=change-me"), "change-me")).toBe(false);
});
