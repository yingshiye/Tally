import { test } from "node:test";
import assert from "node:assert/strict";
import { printLinkText } from "./link-text";

test("unlabelled link prints host and path", () => {
  assert.equal(printLinkText("https://github.com/jordan-example"), "github.com/jordan-example");
  assert.equal(printLinkText("https://example.com/"), "example.com");
});

test("labelled link prints the label followed by the readable URL", () => {
  assert.equal(printLinkText("https://example.com/projects", "Projects"), "Projects: example.com/projects");
  assert.equal(printLinkText("https://example.com/", "Site"), "Site: example.com");
});

test("a value that is not an absolute URL prints as typed", () => {
  assert.equal(printLinkText("example.com/projects"), "example.com/projects");
  assert.equal(printLinkText("example.com/projects", "Projects"), "Projects: example.com/projects");
});
