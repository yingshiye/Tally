import assert from "node:assert/strict";
import test from "node:test";
import { applyGuard, nextStepFor, referralHold, shortName, type AskForHold } from "./hold";

const ask = (over: Partial<AskForHold>): AskForHold => ({
  stage: "asked",
  referral_method: null,
  referred_at: null,
  contact_name: "Maya Chen",
  ...over,
});

test("no asks: no hold", () => {
  assert.deepEqual(referralHold([]), { kind: "none" });
});

test("open asks: waiting, with names", () => {
  const h = referralHold([ask({}), ask({ stage: "planned", contact_name: "Sam Lee" }), ask({ stage: "no_reply", contact_name: "X" })]);
  assert.deepEqual(h, { kind: "waiting", count: 2, names: ["Maya Chen", "Sam Lee"] });
});

test("a referral wins, earliest first", () => {
  const h = referralHold([
    ask({}),
    ask({ stage: "referred", contact_name: "Late Person", referred_at: "2026-12-03T00:00:00Z", referral_method: "link" }),
    ask({ stage: "referred", contact_name: "Diego Ruiz", referred_at: "2026-12-02T00:00:00Z", referral_method: "portal" }),
  ]);
  assert.deepEqual(h, { kind: "referred", name: "Diego Ruiz", method: "portal" });
});

test("only declined/no-reply/closed asks: no hold", () => {
  assert.deepEqual(referralHold([ask({ stage: "declined" }), ask({ stage: "closed" })]), { kind: "none" });
});

test("guard: warns when leaving Wishlist for the pipeline while waiting", () => {
  const waiting = referralHold([ask({})]);
  assert.match(applyGuard("wishlist", "applied", waiting) ?? "", /Nobody has referred you yet/);
  assert.ok(applyGuard("wishlist", "oa", waiting));
  assert.equal(applyGuard("wishlist", "rejected", waiting), null);
  assert.equal(applyGuard("applied", "oa", waiting), null);
  assert.equal(applyGuard("wishlist", "applied", { kind: "none" }), null);
  assert.equal(applyGuard("wishlist", "applied", { kind: "referred", name: "D", method: "portal" }), null);
});

test("next step by referral method", () => {
  assert.match(nextStepFor("portal"), /portal email/);
  assert.match(nextStepFor("link"), /referral link/);
  assert.match(nextStepFor("name_on_form"), /referrer/);
});

test("shortName", () => {
  assert.equal(shortName("Diego Ruiz"), "Diego R.");
  assert.equal(shortName("  Ana María de la Cruz "), "Ana C.");
  assert.equal(shortName("Prince"), "Prince");
});
