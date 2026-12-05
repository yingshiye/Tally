import assert from "node:assert/strict";
import test from "node:test";
import { normalizeLinkedInUrl } from "./linkedin";

test("normalizes common profile URL shapes", () => {
  const want = "https://www.linkedin.com/in/maya-chen-123";
  for (const input of [
    "https://www.linkedin.com/in/maya-chen-123/",
    "linkedin.com/in/maya-chen-123",
    "http://ca.linkedin.com/in/maya-chen-123?trk=public_profile#about",
    "  https://WWW.LinkedIn.com/in/maya-chen-123/details/experience/ ",
  ]) {
    assert.equal(normalizeLinkedInUrl(input), want, input);
  }
});

test("keeps percent-encoded non-Latin slugs", () => {
  assert.equal(
    normalizeLinkedInUrl("https://www.linkedin.com/in/%E7%8E%8B%E5%B0%8F%E6%98%8E-1a2b/"),
    "https://www.linkedin.com/in/%E7%8E%8B%E5%B0%8F%E6%98%8E-1a2b",
  );
});

test("rejects anything that isn't a profile URL", () => {
  for (const input of [
    "",
    "https://www.linkedin.com/company/lumen-labs",
    "https://www.linkedin.com/in/",
    "https://evil.com/in/maya",
    "https://linkedin.com.evil.com/in/maya",
    "https://www.linkedin.com/in/<script>",
    "not a url at all",
  ]) {
    assert.equal(normalizeLinkedInUrl(input), null, input);
  }
});
