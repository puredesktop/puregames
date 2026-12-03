export const AVATAR_COLORS = [
  "#2c6150",
  "#1e6b8a",
  "#8b5a2b",
  "#6d4c91",
  "#b54a3a",
  "#3b7a57",
  "#2d5d7b",
  "#966b1e",
];

export const DEMO_PARTICIPANTS = [
  { id: "demo-maya", name: "Maya Chen", role: "participant", isDemo: true, avatarColor: AVATAR_COLORS[1] },
  { id: "demo-liam", name: "Liam Okafor", role: "participant", isDemo: true, avatarColor: AVATAR_COLORS[2] },
  { id: "demo-priya", name: "Priya Nair", role: "participant", isDemo: true, avatarColor: AVATAR_COLORS[3] },
  { id: "demo-devon", name: "Devon Park", role: "participant", isDemo: true, avatarColor: AVATAR_COLORS[4] },
];

export const QUIZ_PACKS = [
  {
    id: "science-trivia",
    title: "Science & Research Trivia",
    mode: "quiz",
    timerSeconds: 20,
    description: "Six crisp questions spanning physics, biology, computing, and open research.",
    questions: [
      {
        id: "sci-1",
        prompt: "Which property lets Conflict-free Replicated Data Types (CRDTs) merge edits from offline peers without a central lock?",
        options: [
          "Strict two-phase commit",
          "Commutative, associative, idempotent state merges",
          "Sequential round-robin polling",
          "Fixed-length token buckets",
        ],
        correctIndex: 1,
        multiSelect: false,
        points: 100,
        explanation: "State-based CRDTs form a join-semilattice: merges are commutative, associative, and idempotent, guaranteeing convergence regardless of message order.",
      },
      {
        id: "sci-2",
        prompt: "Roughly how long does sunlight take to travel from the Sun's surface to Earth?",
        options: [
          "1 minute 20 seconds",
          "8 minutes 20 seconds",
          "24 minutes 10 seconds",
          "1 hour 4 minutes",
        ],
        correctIndex: 1,
        multiSelect: false,
        points: 100,
        explanation: "At 1 AU (~149.6 million km) and c ≈ 299,792 km/s, sunlight reaches Earth in about 499 seconds (8 minutes 19 seconds).",
      },
      {
        id: "sci-3",
        prompt: "In peer-reviewed publishing, what does a persistent DOI (Digital Object Identifier) resolve to?",
        options: [
          "A temporary browser session key",
          "A permanent, resolvable identifier linked to current metadata and location",
          "An encrypted private manuscript draft",
          "A journal's print ISSN barcode",
        ],
        correctIndex: 1,
        multiSelect: false,
        points: 100,
        explanation: "A DOI provides persistent, actionable identification so citations remain resolvable even if publisher URLs change.",
      },
      {
        id: "sci-4",
        prompt: "Which molecule carries amino acids to the ribosome during protein translation?",
        options: [
          "Transfer RNA (tRNA)",
          "Double-stranded DNA",
          "Adenosine monophosphate",
          "Cholesterol ester",
        ],
        correctIndex: 0,
        multiSelect: false,
        points: 100,
        explanation: "Each tRNA matches an mRNA codon via its anticodon loop while delivering the corresponding amino acid to the growing polypeptide chain.",
      },
      {
        id: "sci-5",
        prompt: "What is the time complexity of looking up a key in a well-distributed hash table on average?",
        options: [
          "O(n log n)",
          "O(log n)",
          "O(1)",
          "O(n)",
        ],
        correctIndex: 2,
        multiSelect: false,
        points: 100,
        explanation: "With a good hash function and bounded load factor, average-case lookup, insertion, and deletion operate in O(1) constant time.",
      },
      {
        id: "sci-6",
        prompt: "Which planet in our solar system has the highest average surface temperature?",
        options: [
          "Mercury",
          "Venus",
          "Mars",
          "Jupiter",
        ],
        correctIndex: 1,
        multiSelect: false,
        points: 100,
        explanation: "Despite Mercury being closer to the Sun, Venus's dense carbon dioxide atmosphere traps heat via a runaway greenhouse effect (~465 °C).",
      },
    ],
  },
  {
    id: "team-retro",
    title: "Team Retro Pulse Poll",
    mode: "poll",
    timerSeconds: 0,
    description: "Fast, honest retrospective pulse check with single and multi-choice prompts.",
    questions: [
      {
        id: "retro-1",
        prompt: "How energized do you feel coming out of this sprint?",
        options: [
          "High energy — great momentum",
          "Steady — sustainable pace",
          "Stretched — could use breathing room",
          "Blocked — need help clearing friction",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
      {
        id: "retro-2",
        prompt: "Which areas gave us the biggest lift this cycle? (Select all that apply)",
        options: [
          "Tighter code reviews & faster merges",
          "Clearer specs before kickoff",
          "Automated test coverage",
          "Async design critiques",
        ],
        correctIndex: null,
        multiSelect: true,
        points: 0,
        explanation: "",
      },
      {
        id: "retro-3",
        prompt: "Where did we lose the most focus time?",
        options: [
          "Unclear scope mid-sprint",
          "Flaky builds or CI waits",
          "Too many overlapping meetings",
          "Cross-team dependency handoffs",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
      {
        id: "retro-4",
        prompt: "Which improvements should we prioritize next sprint? (Select all that apply)",
        options: [
          "Dedicated bug-bash afternoon",
          "Shorter daily standups",
          "Written RFCs for architectural changes",
          "Better staging test data",
        ],
        correctIndex: null,
        multiSelect: true,
        points: 0,
        explanation: "",
      },
      {
        id: "retro-5",
        prompt: "How confident are you in hitting next milestone's target?",
        options: [
          "Very confident (90%+)",
          "Confident with minor risks",
          "Neutral — needs scope trim",
          "At risk — escalate now",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
    ],
  },
  {
    id: "product-launch",
    title: "Product Launch Check-In",
    mode: "poll",
    timerSeconds: 0,
    description: "Go/no-go readiness check across engineering, docs, UX, and customer rollout.",
    questions: [
      {
        id: "launch-1",
        prompt: "Overall launch readiness vote for this release candidate:",
        options: [
          "Go — ship on schedule",
          "Go with minor follow-up patch",
          "Hold 24h for targeted fixes",
          "No-go — resolve blocker first",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
      {
        id: "launch-2",
        prompt: "Which launch assets still need a final review? (Select all that apply)",
        options: [
          "Release notes & changelog",
          "Onboarding walkthrough & empty states",
          "Rollback runbook & alerts",
          "Customer support FAQ",
        ],
        correctIndex: null,
        multiSelect: true,
        points: 0,
        explanation: "",
      },
      {
        id: "launch-3",
        prompt: "Which rollout strategy fits this release best?",
        options: [
          "Internal dogfood -> 10% -> 50% -> 100%",
          "Opt-in beta toggle for 1 week",
          "Immediate general availability",
          "Cohort rollout by workspace tier",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
      {
        id: "launch-4",
        prompt: "What is the primary success metric we should watch in the first 72 hours?",
        options: [
          "Activation & completion rate",
          "Error rate & P95 latency",
          "Retention / repeat sessions",
          "Qualitative user feedback",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
      {
        id: "launch-5",
        prompt: "Who should join the live launch war-room channel?",
        options: [
          "Core eng + design + support leads",
          "Full product squad",
          "Async updates only unless P1 fires",
        ],
        correctIndex: null,
        multiSelect: false,
        points: 0,
        explanation: "",
      },
    ],
  },
];

export const SAMPLE_NOTES_MARKDOWN = `# Lab Seminar Quick Check
1. Which HTTP status code indicates a resource was successfully created?
- 200 OK
- [x] 201 Created
- 204 No Content
- 304 Not Modified
> 201 Created confirms a new resource was produced by the request.

2. Which protocol powers Yjs live synchronization in PureGames?
- [x] WebSocket binary sync + awareness frames
- Long-polling XML files
- Plain email webhooks
> PureGames exchanges y-protocols sync and awareness updates over binary WebSocket frames.

3. What should we cover in next week's deep dive? [multi]
- CRDT conflict resolution
- Local-first offline caching
- Accessibility keyboard testing
- Performance profiling
`;

export function getQuizPack(packId) {
  return QUIZ_PACKS.find((p) => p.id === packId) || QUIZ_PACKS[0];
}
