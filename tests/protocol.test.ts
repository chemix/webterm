import { expect, test } from "bun:test";
import { encodeServerMessage, parseClientMessage } from "../src/protocol";

test("parses auth message", () => {
  expect(parseClientMessage('{"type":"auth","token":"secret"}')).toEqual({
    type: "auth",
    token: "secret",
  });
});

test("rejects auth without a token", () => {
  expect(parseClientMessage('{"type":"auth"}')).toBeNull();
  expect(parseClientMessage('{"type":"auth","token":""}')).toBeNull();
});

test("rejects auth with a non-string token", () => {
  expect(parseClientMessage('{"type":"auth","token":42}')).toBeNull();
  expect(parseClientMessage('{"type":"auth","token":null}')).toBeNull();
});

test("parses input message", () => {
  expect(parseClientMessage('{"type":"input","data":"ls\\n"}')).toEqual({
    type: "input",
    data: "ls\n",
  });
});

test("parses resize message", () => {
  expect(parseClientMessage('{"type":"resize","cols":80,"rows":24}')).toEqual({
    type: "resize",
    cols: 80,
    rows: 24,
  });
});

test("parses ping message", () => {
  expect(parseClientMessage('{"type":"ping"}')).toEqual({ type: "ping" });
});

test("rejects invalid JSON", () => {
  expect(parseClientMessage("not json")).toBeNull();
});

test("rejects unknown type", () => {
  expect(parseClientMessage('{"type":"nope"}')).toBeNull();
});

test("rejects input with non-string data", () => {
  expect(parseClientMessage('{"type":"input","data":42}')).toBeNull();
});

test("rejects resize with non-integer dims", () => {
  expect(parseClientMessage('{"type":"resize","cols":"a","rows":24}')).toBeNull();
  expect(parseClientMessage('{"type":"resize","cols":80.5,"rows":24}')).toBeNull();
});

test("rejects resize with non-positive dims", () => {
  expect(parseClientMessage('{"type":"resize","cols":0,"rows":24}')).toBeNull();
  expect(parseClientMessage('{"type":"resize","cols":80,"rows":-1}')).toBeNull();
});

test("rejects null and arrays", () => {
  expect(parseClientMessage("null")).toBeNull();
  expect(parseClientMessage("[]")).toBeNull();
});

test("encodes server messages", () => {
  expect(
    encodeServerMessage({ type: "output", data: "hi" }),
  ).toBe('{"type":"output","data":"hi"}');
  expect(
    encodeServerMessage({ type: "ready", cols: 80, rows: 24, cwd: "/tmp" }),
  ).toBe('{"type":"ready","cols":80,"rows":24,"cwd":"/tmp"}');
});

test("encodes the unauthorized frame", () => {
  const encoded = encodeServerMessage({ type: "unauthorized" });
  expect(encoded).toBe('{"type":"unauthorized"}');
  expect(JSON.parse(encoded)).toEqual({ type: "unauthorized" });
});
