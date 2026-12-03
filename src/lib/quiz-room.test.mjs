import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import {
  apportionPercentages,
  autoLockExpiredQuiz,
  canonicalParticipantId,
  computeLeaderboard,
  computeRemainingSeconds,
  computeTally,
  createQuizRoom,
  exportQuizState,
  importQuizState,
  parseQuestionsFromMarkdown,
} from "./quiz-room.mjs";
import { createRoom, command, advance, pauseForDisconnect } from "./room.mjs";
import { sessionSummary } from "./session-summary.mjs";

function syncDocs(docA, docB) {
  const svA = Y.encodeStateVector(docA);
  const svB = Y.encodeStateVector(docB);
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA, svB));
  Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB, svA));
}

test("Yjs two-peer sync merges concurrent votes without conflict and replicates host state transitions", () => {
  const docHost = new Y.Doc();
  const docPeer = new Y.Doc();
  const hostRoom = createQuizRoom(docHost);
  const peerRoom = createQuizRoom(docPeer);

  hostRoom.ensureInitialized({
    packId: "science-trivia",
    roomCode: "SYNC42",
    host: { id: "host-1", name: "Ada" },
    seedDemo: false,
    nowMs: 1000,
  });

  // Initial sync to peer
  syncDocs(docHost, docPeer);
  assert.equal(peerRoom.getSnapshot().meta.roomCode, "SYNC42");
  assert.equal(peerRoom.getSnapshot().questions.length, 6);

  // Peer joins and host starts Q1
  peerRoom.addParticipant({ id: "peer-1", name: "Grace", nowMs: 1100 });
  hostRoom.addParticipant({ id: "peer-2", name: "Linus", nowMs: 1200 });
  hostRoom.startQuestion(0, 2000);
  syncDocs(docHost, docPeer);

  const q1 = hostRoom.getSnapshot().currentQuestion;
  assert.equal(peerRoom.getSnapshot().meta.phase, "active");

  // Concurrent offline votes on the EXACT same question before syncing
  const rPeer = peerRoom.submitVote({
    participantId: "peer-1",
    questionId: q1.id,
    optionIndices: [q1.correctIndex],
    nowMs: 4000,
  });
  const rHostPeer2 = hostRoom.submitVote({
    participantId: "peer-2",
    questionId: q1.id,
    optionIndices: [0],
    nowMs: 5000,
  });
  assert.equal(rPeer.ok, true);
  assert.equal(rHostPeer2.ok, true);

  // Sync both peers: BOTH votes must survive cleanly with zero overwrite!
  syncDocs(docHost, docPeer);
  const hostSnap = hostRoom.getSnapshot();
  const peerSnap = peerRoom.getSnapshot();
  assert.equal(hostSnap.tally.respondentCount, 2);
  assert.equal(peerSnap.tally.respondentCount, 2);
  assert.equal(hostSnap.tally.options[q1.correctIndex].votes, 1);
  assert.equal(hostSnap.tally.options[0].votes, 1);

  // Concurrent reset on host vs stale vote on peer: roundSeq isolates rounds
  hostRoom.resetSession();
  peerRoom.submitVote({
    participantId: "peer-1",
    questionId: q1.id,
    optionIndices: [2],
    nowMs: 6000,
  });
  syncDocs(docHost, docPeer);
  assert.equal(hostRoom.getSnapshot().meta.phase, "lobby");
  assert.equal(hostRoom.getSnapshot().tally.respondentCount, 0);
  assert.equal(peerRoom.getSnapshot().tally.respondentCount, 0);

  docHost.destroy();
  docPeer.destroy();
});

test("state transitions enforce lobby -> active -> locked -> revealed -> leaderboard and poll reopen", () => {
  const doc = new Y.Doc();
  const room = createQuizRoom(doc);
  room.ensureInitialized({ packId: "science-trivia", host: { id: "h", name: "Host" }, nowMs: 100 });

  assert.equal(room.getSnapshot().meta.phase, "lobby");
  // Cannot lock or reveal from lobby
  assert.equal(room.lockVoting().ok, false);
  assert.equal(room.revealAnswer().ok, false);
  assert.equal(room.reopenVoting().ok, false);

  // lobby -> active
  const s1 = room.startQuestion(0, 1000);
  assert.equal(s1.ok, true);
  assert.equal(room.getSnapshot().meta.phase, "active");

  // active -> locked
  const l1 = room.lockVoting(6000);
  assert.equal(l1.ok, true);
  assert.equal(room.getSnapshot().meta.phase, "locked");
  assert.equal(room.lockVoting(7000).ok, false);

  // locked -> active (reopen for Live Poll open/close voting toggle)
  const re = room.reopenVoting(8000);
  assert.equal(re.ok, true);
  assert.equal(room.getSnapshot().meta.phase, "active");

  // active -> locked -> revealed
  assert.equal(room.lockVoting(9000).ok, true);
  const rev = room.revealAnswer(9500);
  assert.equal(rev.ok, true);
  assert.equal(room.getSnapshot().meta.phase, "revealed");
  assert.equal(room.getSnapshot().currentRevealed, true);

  // nextQuestion advances to Q2 and enters active
  const nxt = room.nextQuestion(10000);
  assert.equal(nxt.ok, true);
  assert.equal(room.getSnapshot().meta.currentIndex, 1);
  assert.equal(room.getSnapshot().meta.phase, "active");

  // showLeaderboard & openLobby
  assert.equal(room.showLeaderboard().phase, "leaderboard");
  assert.equal(room.openLobby().phase, "lobby");

  doc.destroy();
});

test("duplicate-vote prevention, in-place vote updates, closed-phase rejections, and multi-choice rules", () => {
  const doc = new Y.Doc();
  const room = createQuizRoom(doc);
  room.ensureInitialized({ packId: "science-trivia", host: { id: "h", name: "Host" }, nowMs: 100 });
  room.addParticipant({ id: "p1", name: "Maya", nowMs: 101 });

  const q1 = room.getSnapshot().questions[0];

  // Rejected in lobby
  assert.deepEqual(
    room.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [0] }).reason,
    "voting_closed"
  );

  room.startQuestion(0, 1000);

  // Reject invalid options and multi-select in Quiz mode
  assert.equal(
    room.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [-1], nowMs: 1500 }).reason,
    "invalid_option"
  );
  assert.equal(
    room.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [99], nowMs: 1500 }).reason,
    "invalid_option"
  );
  assert.equal(
    room.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [0, 1], nowMs: 1500 }).reason,
    "multi_not_allowed"
  );

  // First valid vote
  const first = room.submitVote({
    participantId: "p1",
    questionId: q1.id,
    optionIndices: [0],
    nowMs: 2000,
  });
  assert.equal(first.ok, true);
  assert.equal(first.changed, true);
  assert.equal(first.updated, false);
  assert.equal(room.getSnapshot().tally.respondentCount, 1);
  assert.equal(room.getSnapshot().tally.options[0].votes, 1);

  // Duplicate identical vote is a no-op (no double counting)
  const dup = room.submitVote({
    participantId: "p1",
    questionId: q1.id,
    optionIndices: [0],
    nowMs: 2500,
  });
  assert.equal(dup.ok, true);
  assert.equal(dup.changed, false);
  assert.equal(room.getSnapshot().tally.respondentCount, 1);
  assert.equal(room.getSnapshot().tally.options[0].votes, 1);

  // Updating choice moves vote cleanly without inflating respondent count
  const upd = room.submitVote({
    participantId: "p1",
    questionId: q1.id,
    optionIndices: [1],
    nowMs: 3000,
  });
  assert.equal(upd.ok, true);
  assert.equal(upd.changed, true);
  assert.equal(upd.updated, true);
  assert.equal(room.getSnapshot().tally.respondentCount, 1);
  assert.equal(room.getSnapshot().tally.options[0].votes, 0);
  assert.equal(room.getSnapshot().tally.options[1].votes, 1);

  // Lock voting -> further votes rejected
  room.lockVoting(4000);
  assert.equal(
    room.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [2] }).reason,
    "voting_closed"
  );

  // Switch to Poll multi-choice pack -> multi-select works and deduplicates repeated indices
  room.loadPack("team-retro");
  room.startQuestion(1, 5000); // retro-2 has multiSelect: true
  const pollQ = room.getSnapshot().currentQuestion;
  const multi = room.submitVote({
    participantId: "p1",
    questionId: pollQ.id,
    optionIndices: [2, 0, 2],
    nowMs: 5500,
  });
  assert.equal(multi.ok, true);
  assert.deepEqual(multi.optionIndices, [0, 2]);
  assert.equal(room.getSnapshot().tally.respondentCount, 1);
  assert.equal(room.getSnapshot().tally.totalSelections, 2);

  doc.destroy();
});

test("quiz scoring prevents pre-reveal leaks and applies speed bonus + deterministic tie-breaking", () => {
  const questions = [
    { id: "q1", prompt: "Q1", options: ["A", "B"], correctIndex: 1, points: 100 },
    { id: "q2", prompt: "Q2", options: ["A", "B"], correctIndex: 0, points: 100 },
  ];
  const participants = [
    { id: "p-slow", name: "Zara", role: "participant", joinedAt: 10 },
    { id: "p-fast", name: "Alex", role: "participant", joinedAt: 20 },
    { id: "p-tie-a", name: "Bea", role: "participant", joinedAt: 30 },
    { id: "p-tie-b", name: "Carl", role: "participant", joinedAt: 40 },
  ];
  const responses = [
    // Q1 (20s timer): p-fast answers in 2s (+45), p-slow in 10s (+25), tie-a & tie-b both in 10s (+25)
    { questionId: "q1", participantId: "p-fast", optionIndices: [1], elapsedMs: 2000, timerSeconds: 20 },
    { questionId: "q1", participantId: "p-slow", optionIndices: [1], elapsedMs: 10000, timerSeconds: 20 },
    { questionId: "q1", participantId: "p-tie-a", optionIndices: [1], elapsedMs: 10000, timerSeconds: 20 },
    { questionId: "q1", participantId: "p-tie-b", optionIndices: [1], elapsedMs: 10000, timerSeconds: 20 },
    // Q2 (unrevealed initially): p-slow gets it right, p-fast gets it wrong
    { questionId: "q2", participantId: "p-slow", optionIndices: [0], elapsedMs: 2000, timerSeconds: 20 },
    { questionId: "q2", participantId: "p-fast", optionIndices: [1], elapsedMs: 2000, timerSeconds: 20 },
  ];

  // Before revealing anything: everyone has 0 score (no leak!)
  const unrevealed = computeLeaderboard({
    questions,
    participants,
    responses,
    revealedIds: new Set(),
    mode: "quiz",
    timerSeconds: 20,
  });
  assert.ok(unrevealed.every((r) => r.score === 0));

  // After revealing Q1 only: p-fast leads (145), three exact ties at 125 share rank #2
  const afterQ1 = computeLeaderboard({
    questions,
    participants,
    responses,
    revealedIds: new Set(["q1"]),
    mode: "quiz",
    timerSeconds: 20,
  });
  assert.equal(afterQ1[0].id, "p-fast");
  assert.equal(afterQ1[0].score, 145);
  assert.equal(afterQ1[0].rank, 1);
  assert.deepEqual(
    afterQ1.slice(1).map((r) => [r.id, r.score, r.rank]),
    [
      ["p-slow", 125, 2],
      ["p-tie-a", 125, 2],
      ["p-tie-b", 125, 2],
    ]
  );

  // After revealing Q1 + Q2: p-slow overtakes with 2 correct & streak 2 (125 + 145 = 270)
  const afterQ2 = computeLeaderboard({
    questions,
    participants,
    responses,
    revealedIds: new Set(["q1", "q2"]),
    mode: "quiz",
    timerSeconds: 20,
  });
  assert.equal(afterQ2[0].id, "p-slow");
  assert.equal(afterQ2[0].score, 270);
  assert.equal(afterQ2[0].streak, 2);
  assert.equal(afterQ2[1].id, "p-fast");
  assert.equal(afterQ2[1].score, 145);
  assert.equal(afterQ2[1].streak, 0);
  assert.equal(afterQ2[1].bestStreak, 1);
  assert.equal(afterQ2[2].rank, 3);
  assert.equal(afterQ2[3].rank, 3);
});

test("poll percentage apportionment sums to 100%, handles multi-choice respondent %, and computes timer", () => {
  // Single-choice 3-way tie: [1, 1, 1] -> [34, 33, 33] summing cleanly to 100
  const threeWay = apportionPercentages([1, 1, 1]);
  assert.deepEqual(threeWay, [34, 33, 33]);
  assert.equal(threeWay.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(apportionPercentages([0, 0, 0]), [0, 0, 0]);

  const participants = [
    { id: "a", name: "A", role: "participant" },
    { id: "b", name: "B", role: "participant" },
    { id: "c", name: "C", role: "participant" },
    { id: "d", name: "D", role: "participant" },
  ];
  const multiQ = {
    id: "m1",
    prompt: "Pick priorities",
    options: ["Docs", "Tests", "UX"],
    correctIndex: null,
    multiSelect: true,
  };
  const tally = computeTally({
    question: multiQ,
    participants,
    responses: [
      { questionId: "m1", participantId: "a", optionIndices: [0, 1] },
      { questionId: "m1", participantId: "b", optionIndices: [1, 2] },
      { questionId: "m1", participantId: "c", optionIndices: [1] },
    ],
    mode: "poll",
    revealed: true,
  });
  assert.equal(tally.respondentCount, 3);
  assert.equal(tally.participantCount, 4);
  assert.equal(tally.responseRate, 75);
  assert.equal(tally.totalSelections, 5);
  assert.equal(tally.options[1].votes, 3);
  assert.equal(tally.options[1].percentInt, 100);
  assert.equal(tally.options[1].isLeading, true);
  assert.equal(tally.options[0].percentInt, 33);

  // Timer math: active countdown, frozen on lock, null when untimed
  assert.equal(computeRemainingSeconds({ timerSeconds: 0, phase: "active" }, 5000), null);
  assert.equal(
    computeRemainingSeconds({ timerSeconds: 20, phase: "active", questionStartedAt: 1000 }, 6000),
    15
  );
  assert.equal(
    computeRemainingSeconds(
      { timerSeconds: 20, phase: "locked", questionStartedAt: 1000, questionLockedAt: 9000 },
      50000
    ),
    12
  );
});

test("offline single-device demo mode seeds participants, simulates votes from lobby, and resets cleanly", () => {
  const doc = new Y.Doc();
  const room = createQuizRoom(doc);
  room.ensureInitialized({
    packId: "science-trivia",
    host: { id: "local", name: "You" },
    seedDemo: true,
    nowMs: 1000,
  });

  // Host + 4 demo participants = 5 total
  assert.equal(room.getSnapshot().participants.length, 5);
  assert.equal(room.getSnapshot().meta.phase, "lobby");

  // Deterministic RNG simulation auto-starts Q1 from lobby and casts 4 demo votes
  const sim = room.simulateDemoVotes({ nowMs: 2000, rng: () => 0.3 });
  assert.equal(sim.ok, true);
  assert.equal(sim.simulated, 4);

  const afterSim = room.getSnapshot();
  assert.equal(afterSim.meta.phase, "active");
  assert.equal(afterSim.tally.respondentCount, 4);
  assert.equal(afterSim.tally.participantCount, 5);
  assert.equal(afterSim.tally.responseRate, 80);

  // Host votes in Participant View -> 5 / 5 (100%)
  const hostVote = room.submitVote({
    participantId: "local",
    questionId: afterSim.currentQuestion.id,
    optionIndices: [afterSim.currentQuestion.correctIndex],
    nowMs: 3000,
  });
  assert.equal(hostVote.ok, true);
  assert.equal(room.getSnapshot().tally.respondentCount, 5);
  assert.equal(room.getSnapshot().tally.responseRate, 100);

  // Reveal + check leaderboard
  room.revealAnswer(4000);
  assert.ok(room.getSnapshot().leaderboard.some((r) => r.id === "local" && r.score > 0));

  // Reset clears votes/reveals while preserving participants and questions
  room.resetSession();
  const resetSnap = room.getSnapshot();
  assert.equal(resetSnap.meta.phase, "lobby");
  assert.equal(resetSnap.tally.respondentCount, 0);
  assert.equal(resetSnap.participants.length, 5);
  assert.equal(resetSnap.revealedIds.size, 0);

  doc.destroy();
});

test("Markdown Quiz from Notes parser, actionable issues, checkpoint persistence, and room.mjs integration", () => {
  const md = `# Team Sync Check
1. What is 2 + 2?
- 3
- [x] 4
- 5
> Basic arithmetic.

2. Pick topics [multi]
- CRDTs
- Accessibility
- Benchmarks

3. Broken single-option question
- Only one choice
`;
  const parsed = parseQuestionsFromMarkdown(md, "quiz");
  assert.equal(parsed.title, "Team Sync Check");
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctIndex, 1);
  assert.equal(parsed.questions[0].explanation, "Basic arithmetic.");
  assert.equal(parsed.questions[1].multiSelect, true);
  assert.equal(parsed.questions[1].correctIndex, null);
  assert.ok(parsed.warnings.length >= 2);

  // Importing triggers actionable missing-correct warning in Quiz mode and 1-click auto-fix resolves it
  const doc = new Y.Doc();
  const room = createQuizRoom(doc);
  room.ensureInitialized({ host: { id: "h", name: "Host" } });
  const imp = room.importQuestionsFromMarkdown(md, { mode: "quiz", replace: true });
  assert.equal(imp.ok, true);
  assert.equal(imp.count, 2);
  assert.ok(room.getSnapshot().issues.some((i) => i.id === "missing-correct"));

  room.autoMarkMissingCorrectAnswers();
  assert.equal(room.getSnapshot().issues.length, 0);

  // Export & import checkpoint into fresh Y.Doc
  room.startQuestion(0, 1000);
  room.submitVote({ participantId: "h", optionIndices: [1], nowMs: 2000 });
  room.revealAnswer(3000);
  const exported = exportQuizState(doc);

  const restoredDoc = new Y.Doc();
  importQuizState(restoredDoc, exported);
  const restoredRoom = createQuizRoom(restoredDoc);
  assert.equal(restoredRoom.getSnapshot().meta.packTitle, "Team Sync Check");
  assert.equal(restoredRoom.getSnapshot().tally.respondentCount, 1);
  assert.equal(restoredRoom.getSnapshot().revealedIds.size, 1);

  // room.mjs & sessionSummary support quiz rooms up to 50 players, solo-launchable, no disconnect-pause
  const host = { id: "h", name: "Ada", bot: false };
  const guest = { id: "g", name: "Bo", bot: false };
  const present = new Map([["h", host], ["g", guest]]);
  let rState = createRoom("Quiz Room", host, "quiz");
  rState = command(rState, "h", { type: "start" }, "h", present);
  assert.equal(rState.phase, "playing");
  assert.equal(rState.countdown, 0);
  assert.equal(advance(rState), rState);
  // Late joiners can join active quiz room
  rState = command(rState, "g", { type: "join" }, "h", present);
  assert.equal(rState.seats.length, 2);
  // Disconnect does not pause quiz room
  assert.equal(pauseForDisconnect(rState, new Map([["h", host]])), rState);
  const sum = sessionSummary(rState, present);
  assert.equal(sum.capacity, 50);
  assert.equal(sum.joinable, true);

  doc.destroy();
  restoredDoc.destroy();
});

test("delayed replica votes cannot alter locked or revealed tallies or scores", () => {
  const docHost = new Y.Doc();
  const docPeer = new Y.Doc();
  const host = createQuizRoom(docHost);
  const peer = createQuizRoom(docPeer);

  host.ensureInitialized({ packId: "science-trivia", host: { id: "host", name: "Host" }, nowMs: 100 });
  host.addParticipant({ id: "peer", name: "Grace", nowMs: 101 });
  host.startQuestion(0, 1000);
  syncDocs(docHost, docPeer);

  const q = host.getSnapshot().currentQuestion;
  // Host locks and reveals while peer is partitioned
  host.lockVoting(2000);
  host.revealAnswer(2100);

  // Stale peer still thinks phase is active and submits a late correct vote
  const late = peer.submitVote({
    participantId: "peer",
    questionId: q.id,
    optionIndices: [q.correctIndex],
    nowMs: 2200,
  });
  assert.equal(late.ok, true);

  // After merging, sealed lock/reveal prevents the late vote from changing tally or score
  syncDocs(docHost, docPeer);
  assert.equal(host.getSnapshot().tally.respondentCount, 0);
  assert.equal(peer.getSnapshot().tally.respondentCount, 0);
  assert.equal(host.getSnapshot().leaderboard.find((r) => r.id === "peer").score, 0);

  docHost.destroy();
  docPeer.destroy();
});

test("concurrent initialization deduplicates questions and prevents double scoring", () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const roomA = createQuizRoom(docA);
  const roomB = createQuizRoom(docB);

  roomA.ensureInitialized({ packId: "science-trivia", host: { id: "a", name: "Ada" }, nowMs: 100 });
  roomB.ensureInitialized({ packId: "science-trivia", host: { id: "b", name: "Bo" }, nowMs: 100 });
  syncDocs(docA, docB);

  // Must deduplicate cleanly to 6 unique questions, never 12
  assert.equal(roomA.getSnapshot().questions.length, 6);
  assert.equal(roomB.getSnapshot().questions.length, 6);

  roomA.startQuestion(0, 1000);
  const q1 = roomA.getSnapshot().currentQuestion;
  roomA.submitVote({ participantId: "a", questionId: q1.id, optionIndices: [q1.correctIndex], nowMs: 1000 });
  roomA.revealAnswer(2000);
  syncDocs(docA, docB);

  // Scored exactly once (100 base + 50 max speed = 150, never 300)
  assert.equal(roomA.getSnapshot().leaderboard.find((r) => r.id === "a").score, 150);
  assert.equal(roomB.getSnapshot().leaderboard.find((r) => r.id === "a").score, 150);

  docA.destroy();
  docB.destroy();
});

test("canonical account identity prevents duplicate votes on rejoin and host failover avoids role loops", () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const roomA = createQuizRoom(docA);
  const roomB = createQuizRoom(docB);

  const aliceId1 = canonicalParticipantId({ id: "client-101", userId: "acct-alice" }, "client-101");
  const aliceId2 = canonicalParticipantId({ id: "client-999", userId: "acct-alice" }, "client-999");
  assert.equal(aliceId1, aliceId2);

  roomA.ensureInitialized({ packId: "science-trivia", host: { id: "user:acct-host", name: "Host" }, nowMs: 100 });
  roomA.addParticipant({ id: aliceId1, name: "Alice", nowMs: 110 });
  roomA.startQuestion(0, 1000);
  const q1 = roomA.getSnapshot().currentQuestion;
  roomA.submitVote({ participantId: aliceId1, questionId: q1.id, optionIndices: [0], nowMs: 1500 });
  syncDocs(docA, docB);

  // Alice reloads (new Yjs clientID, same account userId) and updates her vote -> still 1 respondent & 1 row
  roomB.addParticipant({ id: aliceId2, name: "Alice", nowMs: 2000 });
  roomB.submitVote({ participantId: aliceId2, questionId: q1.id, optionIndices: [q1.correctIndex], nowMs: 2500 });
  syncDocs(docA, docB);
  assert.equal(roomA.getSnapshot().participants.filter((p) => p.name === "Alice").length, 1);
  assert.equal(roomA.getSnapshot().tally.respondentCount, 1);
  assert.equal(roomA.getSnapshot().tally.options[0].votes, 0);
  assert.equal(roomA.getSnapshot().tally.options[q1.correctIndex].votes, 1);

  // Host failover updates meta.hostId cleanly with zero role ping-pong
  roomB.setHostId(aliceId2);
  syncDocs(docA, docB);
  assert.equal(roomA.getSnapshot().participants.find((p) => p.id === aliceId2).role, "host");
  assert.equal(roomA.getSnapshot().participants.find((p) => p.id === "user:acct-host").role, "participant");

  let rewrites = 0;
  for (let i = 0; i < 4; i++) {
    rewrites += Number(roomA.addParticipant({ id: aliceId2, name: "Alice", role: "participant" }).changed);
    syncDocs(docA, docB);
    rewrites += Number(roomB.addParticipant({ id: aliceId2, name: "Alice", role: "host" }).changed);
    syncDocs(docA, docB);
  }
  assert.equal(rewrites, 0);

  docA.destroy();
  docB.destroy();
});

test("autoLockExpiredQuiz locks expired timers independently, deleting earlier questions preserves live question, and revealed scores stay immutable on edit", () => {
  const doc = new Y.Doc();
  const room = createQuizRoom(doc);
  room.ensureInitialized({ packId: "science-trivia", host: { id: "h", name: "Host" }, nowMs: 100 });

  // Start Q1 (20s timer), vote, and reveal
  room.startQuestion(0, 1000);
  const q1 = room.getSnapshot().currentQuestion;
  room.submitVote({ participantId: "h", questionId: q1.id, optionIndices: [q1.correctIndex], nowMs: 1000 });
  room.revealAnswer(2000);
  assert.equal(room.getSnapshot().leaderboard.find((r) => r.id === "h").score, 150);

  // Edit Q1's correct answer and points AFTER reveal -> recorded score must stay immutable!
  room.updateQuestion(0, { correctIndex: (q1.correctIndex + 1) % 4, points: 500 });
  assert.equal(room.getSnapshot().leaderboard.find((r) => r.id === "h").score, 150);

  // Start Q3 (index 2) and delete Q1 (index 0) -> live question sci-3 and its timer remain intact
  room.startQuestion(2, 10000);
  const liveBefore = room.getSnapshot().currentQuestion.id;
  room.deleteQuestion(0);
  assert.equal(room.getSnapshot().currentQuestion.id, liveBefore);
  assert.equal(room.getSnapshot().meta.currentIndex, 1);
  assert.equal(room.getSnapshot().meta.questionStartedAt, 10000);

  // autoLockExpiredQuiz does not lock before expiry, then locks cleanly at expiry
  assert.equal(autoLockExpiredQuiz(doc, 29000), false);
  assert.equal(room.getSnapshot().meta.phase, "active");
  assert.equal(autoLockExpiredQuiz(doc, 30000), true);
  assert.equal(room.getSnapshot().meta.phase, "locked");

  doc.destroy();
});

test("atomic stage prevents cross-question reveal corruption, timer deadline rejects late votes, reopen prunes delayed votes, and revealed questions stay read-only with frozen options", () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const roomA = createQuizRoom(docA);
  const roomB = createQuizRoom(docB);

  roomA.ensureInitialized({ packId: "science-trivia", host: { id: "h", name: "Host" }, nowMs: 100 });
  roomA.addParticipant({ id: "p1", name: "Maya", nowMs: 101 });
  roomA.startQuestion(0, 1000);
  syncDocs(docA, docB);

  const q1 = roomA.getSnapshot().currentQuestion;

  // 1. Timer deadline enforced directly in submitVote (1ms past 20s deadline rejected)
  const expiredVote = roomA.submitVote({
    participantId: "p1",
    questionId: q1.id,
    optionIndices: [q1.correctIndex],
    nowMs: 21001,
  });
  assert.equal(expiredVote.ok, false);
  assert.equal(expiredVote.reason, "timer_expired");

  // On-time vote succeeds
  const onTime = roomA.submitVote({
    participantId: "p1",
    questionId: q1.id,
    optionIndices: [q1.correctIndex],
    nowMs: 5000,
  });
  assert.equal(onTime.ok, true);
  syncDocs(docA, docB);

  // 2. Concurrent reveal Q1 on A vs advance to Q2 on B: atomic stage NEVER yields Q2 in revealed phase!
  roomA.revealAnswer(6000);
  roomB.nextQuestion(6001);
  syncDocs(docA, docB);
  const snapA = roomA.getSnapshot();
  assert.equal(
    !(snapA.meta.currentIndex === 1 && snapA.meta.phase === "revealed"),
    true,
    "atomic stage must never combine Q2 index with Q1 revealed phase"
  );

  // 3. Revisiting already-revealed Q1 opens read-only in revealed phase and rejects score-changing votes
  const revisit = roomA.startQuestion(0, 7000);
  assert.equal(revisit.phase, "revealed");
  assert.equal(
    roomA.submitVote({ participantId: "p1", questionId: q1.id, optionIndices: [0], nowMs: 7100 }).ok,
    false
  );

  // 4. Editing revealed Q1 options preserves frozen option text and correct label in chart
  const origCorrectText = q1.options[q1.correctIndex];
  roomA.updateQuestion(0, { options: q1.options.slice(1), correctIndex: 0 });
  const afterOptEdit = roomA.getSnapshot();
  assert.equal(afterOptEdit.tally.options.find((o) => o.isCorrect)?.text, origCorrectText);

  // 5. Delayed vote while locked does NOT reappear in Poll Summary OR after reopenVoting
  roomA.loadPack("team-retro");
  roomA.startQuestion(0, 10000);
  syncDocs(docA, docB);
  const pollQ = roomA.getSnapshot().currentQuestion;
  roomA.lockVoting(11000);
  // Stale peer B submits delayed vote while A already locked
  roomB.submitVote({ participantId: "p1", questionId: pollQ.id, optionIndices: [0], nowMs: 11500 });
  syncDocs(docA, docB);
  assert.equal(roomA.getSnapshot().tally.respondentCount, 0);
  // Opening summary still sees 0 (not 1!)
  roomA.showLeaderboard();
  assert.equal(roomA.getSnapshot().responses.filter((r) => r.questionId === pollQ.id).length, 0);
  // Reopening voting prunes the delayed vote instead of letting it materialize
  roomA.startQuestion(0, 12000);
  roomA.lockVoting(12100);
  roomA.reopenVoting(12200);
  assert.equal(roomA.getSnapshot().tally.respondentCount, 0);

  docA.destroy();
  docB.destroy();
});
