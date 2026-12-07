import assert from "node:assert/strict";
import test from "node:test";
import type { DraftInput, Drafts } from "../ai";
import {
  askProblems,
  bannedPhrasesIn,
  formatProblems,
  gradeDrafts,
  longestSharedRun,
  signOff,
  startsWithGreeting,
  voiceProfile,
} from "./graders";

const input: DraftInput = {
  jd: "Quarry Systems is hiring a Data Engineering Intern to build pipelines in Python and SQL.",
  role: { company: "Quarry Systems", role: "Data Engineering Intern", jobRef: "DE-2027-11" },
  person: { fullName: "Aisha Khan", title: "Data Engineer", company: "Quarry Systems", relationship: "alumni", hook: "We both went to State University" },
  me: { name: "Alex Rivera", school: "State University" },
  facts: [{ id: "f1", text: "Data Intern at Northwind: Built a Python pipeline that cut report time by 40%" }],
  premium: false,
};
const good: Drafts = {
  connection_note: "Hi Aisha, fellow State University alum applying to Quarry Systems. Would love to connect.",
  ask: "Hi Aisha, I'm applying for the Data Engineering Intern role at Quarry Systems (DE-2027-11). I built a Python pipeline at Northwind that cut report time by 40%. Would you be open to referring me? - Alex",
  follow_up: "Hi Aisha, circling back on my note. No worries if you're busy. - Alex",
  thank_you: "Hi Aisha, thanks so much for the referral. - Alex",
};

test("banned stock phrases are found whatever the case or punctuation", () => {
  assert.deepEqual(bannedPhrasesIn("I hope this message finds you well. I am writing to express my interest!"), [
    "i am writing to express my interest",
    "i hope this message finds you well",
  ]);
  assert.deepEqual(bannedPhrasesIn("Hi Aisha, quick question."), []);
});

test("greeting must be exactly Hi <first name>,", () => {
  assert.equal(startsWithGreeting("Hi Aisha, hello", "Aisha Khan"), true);
  assert.equal(startsWithGreeting("Hey Aisha, hello", "Aisha Khan"), false);
  assert.equal(startsWithGreeting("Hi Aisha hello", "Aisha Khan"), false);
});

test("format problems: hashtags, emoji, subject lines, bracket placeholders", () => {
  assert.deepEqual(formatProblems("Hi A, great role #hiring 🚀 [Name]"), ["hashtag", "emoji", "bracket placeholder"]);
  assert.deepEqual(formatProblems("Subject: referral\nHi A"), ["subject line"]);
  assert.deepEqual(formatProblems("Hi Aisha, I'm applying (R-1) to C#."), []);
});

test("the ask must name company, role and job ID, and ask one or two questions", () => {
  assert.deepEqual(askProblems(good.ask, input.role), []);
  assert.deepEqual(askProblems("Hi Aisha, can you refer me?", input.role), ["company missing", "role missing", "job ID missing"]);
  assert.deepEqual(askProblems("Hi, Quarry Systems Data Engineering Intern DE-2027-11. Refer me.", input.role), ["not one or two questions"]);
  assert.deepEqual(askProblems("Hi, Quarry Systems Data Engineering Intern. Refer me?", { ...input.role, jobRef: null }), []);
});

test("longestSharedRun counts the longest copied stretch of words", () => {
  assert.equal(longestSharedRun("no stress if timing is off", "Hey, no stress if timing's off"), 3); // "no stress if"
  assert.equal(longestSharedRun("circling back once, no stress if timing is off", "circling back once. no stress if timing is off"), 9);
  assert.equal(longestSharedRun("totally different words", "nothing alike here"), 0);
  assert.equal(longestSharedRun("", "anything"), 0);
});

test("signOff tells dash, comma, bare and none apart", () => {
  assert.equal(signOff("Thanks for your time. - Alex", "Alex"), "dash");
  assert.equal(signOff("Thanks for your time.\n— Alex", "Alex"), "dash");
  assert.equal(signOff("Thanks for your time. Best, Alex", "Alex"), "comma");
  assert.equal(signOff("Thanks for your time. Alex", "Alex"), "bare");
  assert.equal(signOff("Thanks for your time.", "Alex"), "none");
});

test("voiceProfile measures sentence length, contractions and exclamations per 100 words", () => {
  const p = voiceProfile(["I'm in. You're great!", "It is fine."]);
  assert.equal(Math.round(p.avgSentenceWords * 10) / 10, 2.3); // 7 words, 3 sentences
  assert.equal(Math.round(p.contractionsPer100), 29); // 2 contractions in 7 words
  assert.equal(Math.round(p.exclamationsPer100), 14);
  assert.deepEqual(voiceProfile([]), { avgSentenceWords: 0, contractionsPer100: 0, exclamationsPer100: 0 });
});

test("a faithful draft set passes every hard check", () => {
  const g = gradeDrafts(input, good);
  assert.equal(g.hardPass, true, JSON.stringify(g.hard));
  assert.equal(g.soft.copiedRun, 0);
  assert.equal(g.soft.signOffConsistent, true);
  assert.equal(g.soft.signOffMatchesExamples, null); // no examples
});

test("each hard check fails on its own kind of problem", () => {
  const g = gradeDrafts(input, {
    ...good,
    ask: "Hello Aisha, I hope this message finds you well. I interned at Stripe and cut latency by 90%! #hiring Can you refer me for <role>?",
    thank_you: "Hi Aisha, thanks. ".repeat(30),
  });
  assert.equal(g.hardPass, false);
  assert.ok(g.hard.grounding.some((d) => /Stripe/.test(d)));
  assert.ok(g.hard.length.some((d) => /^thank_you/.test(d)));
  assert.ok(g.hard.markers.some((d) => /<role>/.test(d)));
  assert.ok(g.hard.greeting.some((d) => /^ask/.test(d)));
  assert.ok(g.hard.banned.some((d) => /finds you well/.test(d)));
  assert.ok(g.hard.format.some((d) => /hashtag/.test(d)));
  assert.ok(g.hard.ask.includes("company missing"));
});

test("with examples: copying, voice gap and sign-off match are measured", () => {
  const examples = [
    { kind: "follow_up" as const, text: "Hey <name>, circling back on my note. No worries if you're busy. - Alex" },
    { kind: "ask" as const, text: "Hey <name>, any chance you could refer me for <role>? - Alex" },
  ];
  const g = gradeDrafts(input, good, examples);
  assert.ok(g.soft.copiedRun >= 8); // "circling back on my note. No worries if you're busy. - Alex"
  assert.equal(g.soft.signOffMatchesExamples, true);
  assert.equal(g.soft.signOffs.ask, "dash");
  const other = gradeDrafts(input, { ...good, ask: good.ask.replace("- Alex", "Best, Alex") }, examples);
  assert.equal(other.soft.signOffMatchesExamples, false);
  assert.equal(other.soft.signOffConsistent, false);
});
