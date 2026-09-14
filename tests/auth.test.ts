import { expect, test } from "bun:test";
import {
  isAllowedOrigin,
  isAuthorized,
  isAuthorizedRequest,
  isValidToken,
} from "../src/auth";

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

const bearerRequest = (header?: string) =>
  new Request("http://localhost/api/templates", {
    headers: header ? { authorization: header } : {},
  });

test("isAuthorizedRequest rejects missing Authorization header", () => {
  expect(isAuthorizedRequest(bearerRequest(), "secret")).toBe(false);
});

test("isAuthorizedRequest rejects a non-Bearer scheme", () => {
  expect(isAuthorizedRequest(bearerRequest("Basic secret"), "secret")).toBe(false);
});

test("isAuthorizedRequest rejects a mismatched token", () => {
  expect(isAuthorizedRequest(bearerRequest("Bearer wrong"), "secret")).toBe(false);
});

test("isAuthorizedRequest rejects the placeholder token even if matched", () => {
  expect(isAuthorizedRequest(bearerRequest("Bearer change-me"), "change-me")).toBe(false);
});

test("isAuthorizedRequest rejects when expected token is undefined", () => {
  expect(isAuthorizedRequest(bearerRequest("Bearer secret"), undefined)).toBe(false);
});

test("isAuthorizedRequest rejects an empty token", () => {
  expect(isAuthorizedRequest(bearerRequest("Bearer "), "secret")).toBe(false);
});

test("isAuthorizedRequest accepts a matching token", () => {
  expect(isAuthorizedRequest(bearerRequest("Bearer secret"), "secret")).toBe(true);
});

test("isAuthorizedRequest accepts a lowercase bearer scheme", () => {
  expect(isAuthorizedRequest(bearerRequest("bearer secret"), "secret")).toBe(true);
});

const origins = ["https://webterm.example.com", "http://127.0.0.1:3030"];

test("isAllowedOrigin accepts a listed origin", () => {
  expect(isAllowedOrigin("https://webterm.example.com", origins)).toBe(true);
});

test("isAllowedOrigin rejects an unlisted origin", () => {
  expect(isAllowedOrigin("https://evil.example", origins)).toBe(false);
});

test("isAllowedOrigin rejects a missing origin", () => {
  expect(isAllowedOrigin(null, origins)).toBe(false);
  expect(isAllowedOrigin(undefined, origins)).toBe(false);
  expect(isAllowedOrigin("", origins)).toBe(false);
});

test("isAllowedOrigin rejects the literal \"null\" origin", () => {
  expect(isAllowedOrigin("null", [...origins, "null"])).toBe(false);
});

test("isAllowedOrigin tolerates a single trailing slash on both sides", () => {
  expect(isAllowedOrigin("https://webterm.example.com/", origins)).toBe(true);
  expect(isAllowedOrigin("https://webterm.example.com", ["https://webterm.example.com/"])).toBe(true);
});

test("isAllowedOrigin is case-sensitive", () => {
  expect(isAllowedOrigin("https://WEBTERM.example.com", origins)).toBe(false);
});

test("isAllowedOrigin rejects everything on an empty allowlist", () => {
  expect(isAllowedOrigin("https://webterm.example.com", [])).toBe(false);
});

test("isValidToken accepts an exact match", () => {
  expect(isValidToken("secret", "secret")).toBe(true);
});

test("isValidToken rejects mismatch, empty and missing tokens", () => {
  expect(isValidToken("wrong", "secret")).toBe(false);
  expect(isValidToken("", "secret")).toBe(false);
  expect(isValidToken(null, "secret")).toBe(false);
  expect(isValidToken(undefined, "secret")).toBe(false);
});

test("isValidToken rejects the placeholder on both sides", () => {
  expect(isValidToken("change-me", "change-me")).toBe(false);
  expect(isValidToken("change-me", "secret")).toBe(false);
});

test("isValidToken rejects an unset expected token", () => {
  expect(isValidToken("secret", undefined)).toBe(false);
  expect(isValidToken("secret", "")).toBe(false);
});
