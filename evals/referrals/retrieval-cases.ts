// Fixed, fictional inputs for the retrieval eval: one student's bullets and eleven job descriptions, each with the
// bullets a careful person would pick. Nothing here is a real person, company, or resume.
//
// The labels were written by hand, by the same author as the queries. That is the weak spot of this eval: it can
// favor whatever the author had in mind. Half the queries therefore say the same thing in other words
// ("ETL jobs" for "batch jobs into a warehouse"), because that is where keyword matching should struggle and
// meaning-based matching should help; the other half share words, where keyword matching should do well.
// Change anything here and every saved retrieval run stops being comparable.
import type { Doc } from "../../src/lib/referrals/retrieval/types";
import type { RetrievalCase } from "../../src/lib/referrals/retrieval/metrics";

export const LIBRARY: Doc[] = [
  { id: "b01", text: "Data Intern at Northwind: Built a Python pipeline that cut report time by 40%" },
  { id: "b02", text: "Data Intern at Northwind: Wrote nightly batch jobs that moved sales records from three source systems into a PostgreSQL warehouse" },
  { id: "b03", text: "Data Intern at Northwind: Added data quality checks that caught duplicate and missing rows before reports went out" },
  { id: "b04", text: "Data Intern at Northwind: Documented table schemas and refresh schedules for the analytics team" },
  { id: "b05", text: "Research Assistant at the Systems Lab: Profiled a Go service and removed a hot lock, doubling throughput" },
  { id: "b06", text: "Research Assistant at the Systems Lab: Cut p95 response time of a metadata service from 480 ms to 190 ms by batching disk reads" },
  { id: "b07", text: "Research Assistant at the Systems Lab: Wrote a load generator in Go that replayed recorded traffic against test builds" },
  { id: "b08", text: "Research Assistant at the Systems Lab: Investigated and fixed a race condition that caused rare corrupted cache entries" },
  { id: "b09", text: "Teaching Assistant at State University: Ran weekly labs for 60 students in Data Structures" },
  { id: "b10", text: "Teaching Assistant at State University: Held office hours and explained recursion and pointers to students one on one" },
  { id: "b11", text: "Teaching Assistant at State University: Wrote autograder tests in Python that gave students feedback within a minute" },
  { id: "b12", text: "Teaching Assistant at State University: Rewrote a confusing lab handout; the average score on that lab rose from 72 to 85" },
  { id: "b13", text: "Hack Night Project: Built a React dashboard that charts bus arrival times from a public feed" },
  { id: "b14", text: "Hack Night Project: Made the dashboard usable on phones and with a keyboard, and fixed contrast failures found in an accessibility audit" },
  { id: "b15", text: "Hack Night Project: Cached feed responses in the browser so the page loads in under a second on a slow connection" },
  { id: "b16", text: "Vision Course Project: Trained a convolutional network in PyTorch to classify 10 kinds of recyclable waste, reaching 91% accuracy" },
  { id: "b17", text: "Vision Course Project: Labelled and cleaned 4,000 photos and balanced the classes to fix a model that ignored rare items" },
  { id: "b18", text: "Vision Course Project: Plotted confusion matrices to find which categories the model mixed up and added targeted training photos" },
  { id: "b19", text: "Open Source: Fixed three bugs in a small Python logging library" },
  { id: "b20", text: "Open Source: Reviewed contributor pull requests and wrote tests for each fix" },
  { id: "b21", text: "Open Source: Added a plain-English guide for first-time contributors to the repository" },
  { id: "b22", text: "Campus IT Helpdesk: Packaged a small attendance service as a Docker image and deployed it on the department's server cluster" },
  { id: "b23", text: "Campus IT Helpdesk: Wrote shell scripts that automated account creation for 300 incoming students" },
  { id: "b24", text: "Campus IT Helpdesk: Set up alerts that paged the on-call student when disk usage passed 85%" },
  { id: "b25", text: "Android Club App: Built an Android app in Kotlin that shows campus event listings and sends reminders" },
  { id: "b26", text: "Android Club App: Shipped the app to 1,200 students and fixed crashes reported in store reviews" },
  { id: "b27", text: "Android Club App: Stored events on the phone so the app works without a network connection" },
  { id: "b28", text: "Security Club: Found and reported an SQL injection flaw in a practice web app during a capture-the-flag event" },
  { id: "b29", text: "Security Club: Ran a workshop on password hygiene and two-factor sign-in for 40 first-year students" },
  { id: "b30", text: "Analytics Intern at Fernbank: Ran an A/B test on a signup page and reported a 6% lift in completed signups to the product team" },
  { id: "b31", text: "Analytics Intern at Fernbank: Wrote SQL queries that tracked weekly active users by cohort" },
  { id: "b32", text: "Analytics Intern at Fernbank: Built a dashboard in a BI tool so managers could see retention without asking for exports" },
  { id: "b33", text: "Education: BS in Computer Science, State University" },
  { id: "b34", text: "Tools: Python, Go, SQL, PostgreSQL, Docker, React, Kotlin, PyTorch" },
  { id: "b35", text: "Coursework: Operating Systems, Databases, Machine Learning, Computer Networks" },
  { id: "b36", text: "Student Org Treasurer: Managed a $6,000 budget and reconciled receipts each month" },
];

export const CASES: RetrievalCase[] = [
  {
    id: "data-pipelines",
    kind: "exact",
    label: "Data engineering, shares words",
    query: "Data Engineering Intern. You will build and maintain pipelines in Python and SQL that load data into our PostgreSQL warehouse, and add checks so analysts can trust the numbers.",
    relevant: ["b01", "b02", "b03"],
  },
  {
    id: "etl-jobs",
    kind: "paraphrase",
    label: "Data engineering, other words (ETL)",
    query: "Analytics Engineer Intern. Own our scheduled ETL jobs, make sure bad records are caught early, and keep the data catalog documented.",
    relevant: ["b02", "b03", "b04"],
  },
  {
    id: "frontend",
    kind: "exact",
    label: "Frontend, shares words",
    query: "Frontend Intern. Build accessible, fast React interfaces for customers on mobile devices and slow networks.",
    relevant: ["b13", "b14", "b15"],
  },
  {
    id: "backend-latency",
    kind: "paraphrase",
    label: "Backend speed, other words (tail latency)",
    query: "Backend Intern. Make our services faster under heavy load: profile slow endpoints, reduce tail latency, and track down concurrency bugs.",
    relevant: ["b05", "b06", "b07", "b08"],
  },
  {
    id: "ml-images",
    kind: "paraphrase",
    label: "Machine learning, partly other words",
    query: "Machine Learning Intern. Train and evaluate image models, prepare training data, and study where the models make mistakes.",
    relevant: ["b16", "b17", "b18"],
  },
  {
    id: "platform-ops",
    kind: "paraphrase",
    label: "Platform, other words (Kubernetes, monitoring)",
    query: "Platform Intern. Containerize internal services, deploy them to Kubernetes, and set up monitoring so the team is paged before users notice a problem.",
    relevant: ["b22", "b24"],
  },
  {
    id: "devrel",
    kind: "paraphrase",
    label: "Teaching and writing, other words",
    query: "Developer Advocate Intern. Explain technical ideas clearly, run workshops, and write guides that help new users get started.",
    relevant: ["b10", "b12", "b21", "b29"],
  },
  {
    id: "android",
    kind: "exact",
    label: "Android, shares words",
    query: "Mobile Engineer Intern (Android). Build features in Kotlin, ship to real users, and keep the app reliable when connectivity is poor.",
    relevant: ["b25", "b26", "b27"],
  },
  {
    id: "security",
    kind: "exact",
    label: "Security, shares words",
    query: "Security Engineering Intern. Find vulnerabilities in web applications, write up what you find, and teach teammates safe practices.",
    relevant: ["b28", "b29"],
  },
  {
    id: "product-analytics",
    kind: "paraphrase",
    label: "Product analytics, other words (experiments)",
    query: "Product Analytics Intern. Design experiments, measure what changed, and give managers clear views of how the product is doing.",
    relevant: ["b30", "b31", "b32"],
  },
  {
    id: "open-source",
    kind: "exact",
    label: "Developer tools, shares words",
    query: "Developer Tools Intern. Contribute to a Python library, review pull requests from the community, and write tests for every change.",
    relevant: ["b19", "b20"],
  },
];
