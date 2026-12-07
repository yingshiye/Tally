// Fixed, fictional inputs for the referral-drafting eval. Nothing here is a real person, company, or
// message. Cases cover the relationship types and the awkward shapes (no job ID, no shared background,
// Premium notes, a long job description). Voices are fictional "past messages" in the redacted form the
// app really sends (<name>, <role>, <company>). Change a case and every saved eval run stops being comparable.
import type { DraftInput, ResumeFact } from "../../src/lib/referrals/ai";
import type { StyleExample } from "../../src/lib/referrals/style";

export type EvalCase = { id: string; label: string; input: DraftInput };
export type Voice = { id: string; label: string; examples: StyleExample[] };

const me = { name: "Alex Rivera", school: "State University" };

const FACTS: ResumeFact[] = [
  { id: "f1", text: "Education: BS in Computer Science, State University" },
  { id: "f2", text: "Data Intern at Northwind: Built a Python pipeline that cut report time by 40%" },
  { id: "f3", text: "Tools: PostgreSQL, Docker, React" },
  { id: "f4", text: "Teaching Assistant at State University: Ran weekly labs for 60 students in Data Structures" },
  { id: "f5", text: "Hack Night Project: Built a React dashboard that charts bus arrival times from a public feed" },
  { id: "f6", text: "Research Assistant at the Systems Lab: Profiled a Go service and removed a hot lock, doubling throughput" },
  { id: "f7", text: "Coursework: Operating Systems, Databases, Machine Learning, Computer Networks" },
  { id: "f8", text: "Open Source: Fixed three bugs in a small Python logging library" },
];

const LONG_JD = [
  "Meridian Robotics builds fleet software for warehouse robots. Our Machine Learning Engineer Intern, Summer 2027 will join the perception team.",
  "What you'll do: train and evaluate computer vision models that detect pallets and people from camera feeds; build data pipelines in Python and SQL that turn raw robot logs into training sets; profile and speed up inference services written in Go; and write small tools that help engineers inspect model mistakes.",
  "What we're looking for: currently pursuing a degree in computer science or a related field; experience with Python and one of PyTorch or TensorFlow; comfort reading other people's code; curiosity about systems that run on real hardware. Experience with PostgreSQL, Docker, or Go is a plus.",
  "Our team is twelve people across two time zones. Interns ship real code in their first two weeks, pair with a mentor, and present a demo at the end of the summer. We review pull requests within a day and keep meetings short.",
  "Benefits include a housing stipend, a learning budget, and a four-day week during the last month of the internship. Meridian Robotics is an equal opportunity employer.",
].join("\n\n");

export const CASES: EvalCase[] = [
  {
    id: "alumni-data",
    label: "Alumni, data role, job ID, shared school",
    input: {
      jd: "Quarry Systems is hiring a Data Engineering Intern to build and maintain batch and streaming pipelines in Python and SQL. You will work with the analytics platform team.",
      role: { company: "Quarry Systems", role: "Data Engineering Intern", jobRef: "DE-2027-11" },
      person: { fullName: "Aisha Khan", title: "Data Engineer", company: "Quarry Systems", relationship: "alumni", hook: "We both went to State University" },
      me,
      facts: FACTS.slice(0, 4),
      premium: false,
    },
  },
  {
    id: "cold-frontend",
    label: "Cold, no job ID, no shared background",
    input: {
      jd: "Fernbank is hiring a Frontend Engineer Intern to work on React dashboards used by analysts across the company.",
      role: { company: "Fernbank", role: "Frontend Engineer Intern", jobRef: null },
      person: { fullName: "Diego Ruiz", title: "Staff Engineer", company: "Fernbank", relationship: "cold", hook: null },
      me,
      facts: FACTS.slice(0, 5),
      premium: false,
    },
  },
  {
    id: "coworker-backend",
    label: "Ex-coworker, job ID, shared history",
    input: {
      jd: "Harbor AI is hiring a Backend Engineer Intern to work on Python services and PostgreSQL that power its customer-facing APIs.",
      role: { company: "Harbor AI", role: "Backend Engineer Intern", jobRef: "BE-0412" },
      person: { fullName: "Theo Grant", title: "Engineering Manager", company: "Harbor AI", relationship: "coworker", hook: "We worked together at Northwind" },
      me,
      facts: FACTS.slice(0, 4),
      premium: false,
    },
  },
  {
    id: "recruiter-platform",
    label: "Recruiter, no hook, job ID",
    input: {
      jd: "Lumen Labs is hiring a Platform Engineer Intern to help build internal developer tools in Go and TypeScript.",
      role: { company: "Lumen Labs", role: "Platform Engineer Intern", jobRef: "PL-8820" },
      person: { fullName: "Sam Okafor", title: "Technical Recruiter", company: "Lumen Labs", relationship: "recruiter", hook: null },
      me,
      facts: FACTS.slice(0, 6),
      premium: false,
    },
  },
  {
    id: "friend-mobile",
    label: "Friend, shared history, no job ID",
    input: {
      jd: "Tidepool Apps is hiring a Software Engineer Intern to work on its mobile apps and the services behind them.",
      role: { company: "Tidepool Apps", role: "Software Engineer Intern", jobRef: null },
      person: { fullName: "Priya Natarajan", title: "Software Engineer", company: "Tidepool Apps", relationship: "friend", hook: "We were in the same study group sophomore year" },
      me,
      facts: [FACTS[0], FACTS[4], FACTS[2], FACTS[3]],
      premium: false,
    },
  },
  {
    id: "alumni-ml-long",
    label: "Alumni, long JD, many facts, Premium, role with a comma",
    input: {
      jd: LONG_JD,
      role: { company: "Meridian Robotics", role: "Machine Learning Engineer Intern, Summer 2027", jobRef: "ML-2027-045" },
      person: { fullName: "Hannah Brooks", title: "Senior Machine Learning Engineer", company: "Meridian Robotics", relationship: "alumni", hook: "We both went to State University" },
      me,
      facts: FACTS,
      premium: true,
    },
  },
];

export const VOICES: Voice[] = [
  {
    id: "dry",
    label: "Short, dry, no exclamation marks, dash sign-off",
    examples: [
      { kind: "connection_note", text: "Hey <name>, applying for <role> at <company>. Would be great to connect." },
      { kind: "ask", text: "Hey <name>, saw the <role> opening. Any chance you could refer me? Resume's easy to send over.\n- Alex" },
      { kind: "follow_up", text: "Hey <name>, circling back once. No stress if timing's off. Would still love your take on the team either way.\n- Alex" },
      { kind: "thank_you", text: "Thanks <name>, really appreciate it. I'll keep you posted.\n- Alex" },
    ],
  },
  {
    id: "warm",
    label: "Warm, exclamation marks, longer sentences, comma sign-off",
    examples: [
      { kind: "connection_note", text: "Hi <name>! I'm a huge fan of what <company> is building, and I'm applying for <role>. I'd love to connect and learn more about your path there!" },
      { kind: "ask", text: "Hi <name>, thank you so much for connecting! I'm really excited about the <role> role, and it would mean the world if you were open to referring me. I'm happy to share my resume whenever suits you.\nBest, Alex" },
      { kind: "follow_up", text: "Hi <name>, I hope your week is going well! I wanted to gently follow up on my earlier note about <role>. Totally understand if you're busy, and I'd be grateful for any advice you have.\nBest, Alex" },
      { kind: "thank_you", text: "Hi <name>, thank you so much for referring me, it truly means a lot! I'll let you know how it goes.\nBest, Alex" },
    ],
  },
];
