import { expect, test } from "bun:test";
import { assertTestTarget } from "./guard";

const DB = "postgresql://postgres:password@localhost:5442/coforms_test";
const STORAGE = "http://localhost:9100";

test("accepts the local test database and storage", () => {
  expect(() => assertTestTarget(DB, STORAGE, "http://127.0.0.1:9100")).not.toThrow();
});

test.each([
  "postgresql://postgres:password@localhost:5442/coforms",
  "postgresql://postgres:password@localhost:5442/coforms_test_copy",
  "postgresql://postgres:password@db.example.com:5432/coforms_test",
  "postgresql://postgres:password@localhost.example.com:5432/coforms_test",
  `${DB}?host=db.example.com`,
])("refuses the database %s", (url) => {
  expect(() => assertTestTarget(url, STORAGE)).toThrow("refusing the database");
});

test.each(["https://s3.amazonaws.com", "http://10.0.0.5:9100", "http://localhost.example.com"])(
  "refuses the storage %s",
  (endpoint) => {
    expect(() => assertTestTarget(DB, STORAGE, endpoint)).toThrow("refusing the storage");
  },
);
