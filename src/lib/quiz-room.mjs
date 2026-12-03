import * as Y from "yjs";
import { AVATAR_COLORS, DEMO_PARTICIPANTS, getQuizPack } from "./quiz-packs.mjs";

export const QUIZ_PHASES = ["lobby", "active", "locked", "revealed", "leaderboard"];
export const QUIZ_MODES = ["quiz", "poll"];
export const OPTION_LABELS = ["A", "B", "C", "D", "E", "F"];
export const SPEED_BONUS_MAX = 50;

export function generateRoomCode(seed) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  if (typeof seed === "string" && /^[A-Z0-9]{4,12}$/i.test(seed.trim())) {
    return seed.trim().toUpperCase().slice(0, 8);
  }
  let out = "";
  const buf = new Uint8Array(6);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < buf.length; i++) {
    out += alphabet[buf[i] % alphabet.length];
  }
  return out;
}

export function normalizeQuestion(raw, index = 0, mode = "quiz") {
  const id =
    typeof raw?.id === "string" && raw.id.trim()
      ? raw.id.trim()
      : `q-${index + 1}-${Math.random().toString(36).slice(2, 7)}`;
  const prompt = String(raw?.prompt ?? "").trim() || `Question ${index + 1}`;
  const rawOptions = Array.isArray(raw?.options)
    ? raw.options.map((o) => String(o ?? "").trim()).filter(Boolean)
    : [];
  const options =
    rawOptions.length >= 2
      ? rawOptions.slice(0, 6)
      : [...rawOptions, "Option A", "Option B"].slice(0, Math.max(2, rawOptions.length));
  const rawCorrect = raw?.correctIndex;
  const hasValidCorrect =
    Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect < options.length;
  const correctIndex = hasValidCorrect ? rawCorrect : mode === "quiz" ? null : null;
  const multiSelect = Boolean(raw?.multiSelect);
  const points =
    Number.isFinite(raw?.points) && raw.points >= 0
      ? Math.round(raw.points)
      : mode === "quiz"
      ? 100
      : 0;
  const explanation = String(raw?.explanation ?? "").trim();
  return { id, prompt, options, correctIndex, multiSelect, points, explanation };
}

export function responseKey(roundSeq, questionId, participantId) {
  return `${roundSeq}::${questionId}::${participantId}`;
}

export function revealedKey(roundSeq, questionId) {
  return `${roundSeq}::${questionId}`;
}

export function canonicalParticipantId(peer, fallbackId) {
  if (peer?.userId && typeof peer.userId === "string" && peer.userId.trim()) {
    return `user:${peer.userId.trim()}`;
  }
  return String(fallbackId || peer?.id || "local");
}

function deduplicateQuestions(rawList, mode = "quiz") {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawList.length; i++) {
    const q = normalizeQuestion(rawList[i], out.length, mode);
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

export function autoLockExpiredQuiz(doc, nowMs = Date.now()) {
  const metaMap = doc.getMap("quizMeta");
  if (!metaMap.get("initialized")) return false;
  const stage = metaMap.get("stage");
  const phase = stage?.phase ?? metaMap.get("phase");
  if (phase !== "active") return false;
  const duration = Number(metaMap.get("timerSeconds")) || 0;
  if (duration <= 0) return false;
  const startedAt = Number(stage?.questionStartedAt ?? metaMap.get("questionStartedAt"));
  if (!Number.isFinite(startedAt) || startedAt <= 0) return false;
  if (nowMs - startedAt < duration * 1000) return false;
  return createQuizRoom(doc).lockVoting(nowMs).ok;
}

export function pickAvatarColor(id) {
  let hash = 0;
  const str = String(id || "p");
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function parseQuestionsFromMarkdown(text, defaultMode = "quiz") {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  let title = "";
  const blocks = [];
  let current = null;
  const warnings = [];

  const flush = () => {
    if (!current) return;
    blocks.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    // Top-level H1 pack title before first question
    if (/^#\s+/.test(trimmed) && !current && blocks.length === 0 && !title) {
      title = trimmed.replace(/^#\s+/, "").trim();
      continue;
    }

    // Explanation blockquote attached to current question
    if (/^>\s*/.test(trimmed)) {
      if (current) {
        const exp = trimmed.replace(/^>\s*/, "").trim();
        current.explanation = current.explanation
          ? `${current.explanation} ${exp}`
          : exp;
      }
      continue;
    }

    // Option bullet: -, *, +, or a) / A.
    const bulletMatch = trimmed.match(/^(?:[-*+]|[A-Fa-f][.)])\s+(.*)$/);
    if (bulletMatch && current) {
      let optText = bulletMatch[1].trim();
      let markedCorrect = false;

      if (/^\[[xX]\]\s*/.test(optText)) {
        markedCorrect = true;
        optText = optText.replace(/^\[[xX]\]\s*/, "").trim();
      } else if (/^\[\s\]\s*/.test(optText)) {
        optText = optText.replace(/^\[\s\]\s*/, "").trim();
      }

      if (/\(correct\)\s*$/i.test(optText)) {
        markedCorrect = true;
        optText = optText.replace(/\s*\(correct\)\s*$/i, "").trim();
      } else if (/^\*([^*]+)\*$/.test(optText)) {
        markedCorrect = true;
        optText = optText.replace(/^\*([^*]+)\*$/, "$1").trim();
      } else if (/\s+\*$/.test(optText)) {
        markedCorrect = true;
        optText = optText.replace(/\s+\*$/, "").trim();
      }

      if (optText) {
        const optIndex = current.options.length;
        if (optIndex < 6) {
          current.options.push(optText);
          if (markedCorrect) current.correctIndices.push(optIndex);
        } else {
          warnings.push(`Question "${current.prompt.slice(0, 40)}" exceeded 6 options; extras ignored.`);
        }
      }
      continue;
    }

    // New question heading: ##, ###, numbered "1.", "Q1:", "Q:"
    const headingMatch = trimmed.match(/^(?:#{2,4}\s+|\d+[.)]\s+|Q\d*\s*[:.)-]\s*)(.+)$/i);
    if (headingMatch) {
      flush();
      let prompt = headingMatch[1].trim();
      const multiSelect = /\[multi(?:[- ]?select)?\]/i.test(prompt);
      prompt = prompt.replace(/\s*\[multi(?:[- ]?select)?\]/gi, "").trim();
      current = { prompt, options: [], correctIndices: [], multiSelect, explanation: "" };
      continue;
    }

    // Bare line ending with ? starts a new question
    if (trimmed.endsWith("?") || !current) {
      flush();
      let prompt = trimmed;
      const multiSelect = /\[multi(?:[- ]?select)?\]/i.test(prompt);
      prompt = prompt.replace(/\s*\[multi(?:[- ]?select)?\]/gi, "").trim();
      current = { prompt, options: [], correctIndices: [], multiSelect, explanation: "" };
      continue;
    }

    // Continuation line for question prompt if no options yet
    if (current && current.options.length === 0) {
      current.prompt = `${current.prompt} ${trimmed}`;
    }
  }
  flush();

  const questions = [];
  blocks.forEach((b, idx) => {
    if (b.options.length < 2) {
      warnings.push(
        `Skipped "${b.prompt.slice(0, 48)}" — needs at least 2 bullet options (found ${b.options.length}).`
      );
      return;
    }
    const isQuiz = defaultMode === "quiz";
    const correctIndex = b.correctIndices.length > 0 ? b.correctIndices[0] : null;
    if (isQuiz && correctIndex === null) {
      warnings.push(
        `Question ${questions.length + 1} ("${b.prompt.slice(0, 40)}") has no [x] correct answer marked.`
      );
    }
    questions.push({
      id: `notes-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      prompt: b.prompt,
      options: b.options,
      correctIndex: isQuiz ? correctIndex : null,
      multiSelect: b.multiSelect || (!isQuiz && b.correctIndices.length > 1),
      points: isQuiz ? 100 : 0,
      explanation: b.explanation,
    });
  });

  if (questions.length === 0 && warnings.length === 0) {
    warnings.push("No questions found. Use numbered lines followed by `- option` bullets.");
  }

  return {
    title: title || "Custom Notes Deck",
    questions,
    warnings,
  };
}

export function computeRemainingSeconds(meta, nowMs = Date.now()) {
  const duration = Number(meta?.timerSeconds) || 0;
  if (duration <= 0) return null;
  if (meta.phase === "lobby" || meta.phase === "leaderboard") return duration;
  const startedAt = Number(meta.questionStartedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0) return duration;
  const referenceNow =
    (meta.phase === "locked" || meta.phase === "revealed") &&
    Number.isFinite(meta.questionLockedAt) &&
    meta.questionLockedAt > 0
      ? meta.questionLockedAt
      : nowMs;
  const elapsedMs = Math.max(0, referenceNow - startedAt);
  const remainingMs = Math.max(0, duration * 1000 - elapsedMs);
  return Math.ceil(remainingMs / 1000);
}

export function apportionPercentages(counts) {
  const total = counts.reduce((sum, c) => sum + c, 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((c) => (c / total) * 100);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = 100 - floors.reduce((sum, v) => sum + v, 0);
  const order = exact
    .map((v, index) => ({ index, frac: v - floors[index] }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (let i = 0; i < remainder; i++) {
    floors[order[i % order.length].index] += 1;
  }
  return floors;
}

export function computeTally({
  question,
  participants = [],
  responses = [],
  mode = "quiz",
  revealed = false,
  allowMultiChoice = false,
}) {
  if (!question) {
    return {
      questionId: null,
      respondentCount: 0,
      participantCount: participants.length,
      responseRate: 0,
      totalSelections: 0,
      isMultiChoice: false,
      options: [],
      participantStatus: participants.map((p) => ({
        ...p,
        answered: false,
        optionIndices: [],
        isCorrect: null,
      })),
    };
  }

  const isMultiChoice = mode === "poll" && Boolean(question.multiSelect || allowMultiChoice);
  const byParticipant = new Map();
  for (const r of responses) {
    if (!r || r.questionId !== question.id) continue;
    const valid = Array.isArray(r.optionIndices)
      ? [...new Set(r.optionIndices.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < question.options.length))].sort((a, b) => a - b)
      : [];
    if (valid.length === 0) continue;
    const trimmed = isMultiChoice ? valid : [valid[0]];
    byParticipant.set(r.participantId, { ...r, optionIndices: trimmed });
  }

  const counts = question.options.map(() => 0);
  for (const r of byParticipant.values()) {
    for (const idx of r.optionIndices) counts[idx] += 1;
  }

  const respondentCount = byParticipant.size;
  const totalSelections = counts.reduce((sum, c) => sum + c, 0);
  const participantIds = new Set(participants.map((p) => p.id));
  // Ensure any voter whose participant entry hasn't replicated yet still keeps denominator >= numerator
  let extraVoters = 0;
  for (const pid of byParticipant.keys()) {
    if (!participantIds.has(pid)) extraVoters += 1;
  }
  const participantCount = participants.length + extraVoters;
  const responseRate =
    participantCount > 0 ? Math.round((respondentCount / participantCount) * 100) : 0;

  const apportioned = isMultiChoice
    ? counts.map((c) => (respondentCount > 0 ? Math.round((c / respondentCount) * 100) : 0))
    : apportionPercentages(counts);

  const maxVotes = counts.reduce((m, c) => (c > m ? c : m), 0);

  const options = question.options.map((text, index) => {
    const votes = counts[index];
    const percent =
      respondentCount > 0 ? Math.round((votes / respondentCount) * 1000) / 10 : 0;
    const barWidthPercent = respondentCount > 0 ? (votes / respondentCount) * 100 : 0;
    return {
      index,
      label: OPTION_LABELS[index] || String(index + 1),
      text,
      votes,
      percent,
      percentInt: apportioned[index],
      barWidthPercent,
      isCorrect: mode === "quiz" && revealed && question.correctIndex === index,
      isLeading: maxVotes > 0 && votes === maxVotes,
    };
  });

  const participantStatus = participants.map((p) => {
    const r = byParticipant.get(p.id);
    const answered = Boolean(r);
    const isCorrect =
      mode === "quiz" && revealed && answered && question.correctIndex !== null
        ? r.optionIndices.length === 1 && r.optionIndices[0] === question.correctIndex
        : null;
    return {
      ...p,
      answered,
      optionIndices: r ? r.optionIndices : [],
      isCorrect,
    };
  });

  return {
    questionId: question.id,
    respondentCount,
    participantCount,
    responseRate,
    totalSelections,
    isMultiChoice,
    options,
    participantStatus,
  };
}

export function computeLeaderboard({
  questions = [],
  participants = [],
  responses = [],
  revealedIds = new Set(),
  revealedMeta = null,
  mode = "quiz",
  timerSeconds = 0,
}) {
  const revealedSet =
    revealedIds instanceof Set ? revealedIds : new Set(Array.isArray(revealedIds) ? revealedIds : []);
  const uniqueQuestions = [];
  const seenQ = new Set();
  for (const q of questions) {
    if (!q || !q.id || seenQ.has(q.id)) continue;
    seenQ.add(q.id);
    uniqueQuestions.push(q);
  }
  const questionById = new Map(uniqueQuestions.map((q) => [q.id, q]));

  // Deduplicate live responses per (questionId, participantId)
  const liveResponseMap = new Map();
  for (const r of responses) {
    if (!r || !r.questionId || !r.participantId) continue;
    if (!questionById.has(r.questionId)) continue;
    liveResponseMap.set(`${r.questionId}::${r.participantId}`, r);
  }

  const getSealedMeta = (qid) => {
    if (!revealedMeta) return null;
    const entry = revealedMeta instanceof Map ? revealedMeta.get(qid) : revealedMeta[qid];
    return entry && typeof entry === "object" ? entry : null;
  };

  const getEffectiveCorrectIndex = (q) => {
    const sealed = getSealedMeta(q.id);
    if (sealed && (sealed.correctIndex === null || Number.isInteger(sealed.correctIndex))) {
      return sealed.correctIndex;
    }
    return q.correctIndex;
  };

  const getEffectivePoints = (q) => {
    const sealed = getSealedMeta(q.id);
    if (sealed && Number.isFinite(sealed.points)) return sealed.points;
    return Number.isFinite(q.points) ? q.points : 100;
  };

  const getEffectiveResponse = (qid, participantId) => {
    const sealed = getSealedMeta(qid);
    if (sealed && sealed.lockedResponses && typeof sealed.lockedResponses === "object") {
      return sealed.lockedResponses[participantId] || null;
    }
    return liveResponseMap.get(`${qid}::${participantId}`) || null;
  };

  const scoredQuestions = uniqueQuestions.filter(
    (q) =>
      mode === "quiz" &&
      revealedSet.has(q.id) &&
      Number.isInteger(getEffectiveCorrectIndex(q))
  );

  const rows = participants.map((p) => {
    let score = 0;
    let correctCount = 0;
    let answeredCount = 0;
    let streak = 0;
    let bestStreak = 0;
    let totalElapsedMs = 0;
    let timedAnswers = 0;

    for (const q of uniqueQuestions) {
      const r = getEffectiveResponse(q.id, p.id);
      if (r && Array.isArray(r.optionIndices) && r.optionIndices.length > 0) {
        answeredCount += 1;
      }
      const correctIdx = getEffectiveCorrectIndex(q);
      if (mode !== "quiz" || !revealedSet.has(q.id) || !Number.isInteger(correctIdx)) {
        continue;
      }
      const isCorrect =
        Boolean(r) &&
        Array.isArray(r.optionIndices) &&
        r.optionIndices.length === 1 &&
        r.optionIndices[0] === correctIdx;

      if (isCorrect) {
        correctCount += 1;
        streak += 1;
        if (streak > bestStreak) bestStreak = streak;
        const base = getEffectivePoints(q);
        let bonus = 0;
        const qTimer = Number(r.timerSeconds ?? timerSeconds) || 0;
        if (qTimer > 0 && Number.isFinite(r.elapsedMs)) {
          const clampedElapsed = Math.max(0, Math.min(qTimer * 1000, r.elapsedMs));
          const ratio = 1 - clampedElapsed / (qTimer * 1000);
          bonus = Math.round(SPEED_BONUS_MAX * ratio);
          totalElapsedMs += clampedElapsed;
          timedAnswers += 1;
        } else if (Number.isFinite(r.elapsedMs)) {
          totalElapsedMs += Math.max(0, r.elapsedMs);
          timedAnswers += 1;
        }
        score += base + bonus;
      } else {
        streak = 0;
      }
    }

    const avgResponseMs =
      timedAnswers > 0 ? Math.round(totalElapsedMs / timedAnswers) : null;
    const accuracyPercent =
      scoredQuestions.length > 0
        ? Math.round((correctCount / scoredQuestions.length) * 100)
        : 0;

    return {
      id: p.id,
      name: p.name,
      role: p.role,
      isDemo: Boolean(p.isDemo),
      avatarColor: p.avatarColor || pickAvatarColor(p.id),
      joinedAt: Number(p.joinedAt) || 0,
      score,
      correctCount,
      answeredCount,
      scoredQuestionCount: scoredQuestions.length,
      accuracyPercent,
      streak,
      bestStreak,
      avgResponseMs,
      rank: 1,
    };
  });

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    // Faster average response time wins ties; participants with a measured time beat null
    if (a.avgResponseMs !== b.avgResponseMs) {
      if (a.avgResponseMs === null) return 1;
      if (b.avgResponseMs === null) return -1;
      return a.avgResponseMs - b.avgResponseMs;
    }
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    const nameCmp = a.name.localeCompare(b.name);
    if (nameCmp !== 0) return nameCmp;
    return a.id.localeCompare(b.id);
  });

  for (let i = 0; i < rows.length; i++) {
    if (i === 0) {
      rows[i].rank = 1;
    } else {
      const prev = rows[i - 1];
      const tied =
        rows[i].score === prev.score &&
        rows[i].correctCount === prev.correctCount &&
        rows[i].avgResponseMs === prev.avgResponseMs;
      rows[i].rank = tied ? prev.rank : i + 1;
    }
  }

  return rows;
}

export function detectSessionIssues(snapshot) {
  const issues = [];
  if (!snapshot) return issues;
  const { meta, questions } = snapshot;

  if (!questions || questions.length === 0) {
    issues.push({
      id: "empty-deck",
      severity: "error",
      message: "This deck has no questions yet.",
      actionLabel: "Load Science Trivia",
      actionType: "load_pack",
      payload: { packId: "science-trivia" },
    });
    return issues;
  }

  if (meta.mode === "quiz") {
    const missing = questions
      .map((q, i) => ({ q, i }))
      .filter(({ q }) => !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length);
    if (missing.length > 0) {
      const nums = missing.map(({ i }) => `Q${i + 1}`).join(", ");
      issues.push({
        id: "missing-correct",
        severity: "warning",
        message: `${nums} ${missing.length === 1 ? "has" : "have"} no correct answer set for Quiz Mode scoring.`,
        actionLabel: "Mark Option A Correct",
        actionType: "auto_mark_correct",
        secondaryLabel: "Switch to Live Poll",
        secondaryType: "switch_to_poll",
      });
    }
  }

  return issues;
}

export function getQuizSnapshot(doc) {
  const metaMap = doc.getMap("quizMeta");
  const questionsArr = doc.getArray("quizQuestions");
  const participantsMap = doc.getMap("quizParticipants");
  const responsesMap = doc.getMap("quizResponses");
  const revealedMap = doc.getMap("quizRevealed");
  const locksMap = doc.getMap("quizLocks");

  const roundSeq = Number(metaMap.get("roundSeq")) || 1;
  const mode = QUIZ_MODES.includes(metaMap.get("mode")) ? metaMap.get("mode") : "quiz";
  const stage = metaMap.get("stage");
  const rawPhase =
    stage && typeof stage === "object" && QUIZ_PHASES.includes(stage.phase)
      ? stage.phase
      : metaMap.get("phase");
  const phase = QUIZ_PHASES.includes(rawPhase) ? rawPhase : "lobby";
  const questions = deduplicateQuestions(questionsArr.toArray(), mode);
  const rawIndex =
    stage && typeof stage === "object" && Number.isInteger(stage.currentIndex)
      ? stage.currentIndex
      : Number(metaMap.get("currentIndex")) || 0;
  const currentIndex =
    questions.length > 0 ? Math.max(0, Math.min(questions.length - 1, rawIndex)) : 0;
  const questionStartedAt =
    stage && typeof stage === "object" && stage.questionStartedAt !== undefined
      ? stage.questionStartedAt
      : metaMap.get("questionStartedAt") ?? null;
  const questionLockedAt =
    stage && typeof stage === "object" && stage.questionLockedAt !== undefined
      ? stage.questionLockedAt
      : metaMap.get("questionLockedAt") ?? null;

  const meta = {
    initialized: Boolean(metaMap.get("initialized")),
    mode,
    phase,
    currentIndex,
    packId: String(metaMap.get("packId") || "science-trivia"),
    packTitle: String(metaMap.get("packTitle") || "Science & Research Trivia"),
    roomCode: String(metaMap.get("roomCode") || "LIVE01"),
    timerSeconds: Number(metaMap.get("timerSeconds")) || 0,
    questionStartedAt,
    questionLockedAt,
    allowMultiChoice: Boolean(metaMap.get("allowMultiChoice")),
    roundSeq,
    hostId: String(metaMap.get("hostId") || ""),
  };

  // Derive host role dynamically from meta.hostId so peers never fight over role fields on failover
  const participants = [...participantsMap.values()]
    .filter((p) => p && typeof p.id === "string")
    .map((p) => ({
      ...p,
      role: meta.hostId ? (p.id === meta.hostId ? "host" : "participant") : p.role,
    }))
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0) || a.name.localeCompare(b.name));

  const prefix = `${roundSeq}::`;
  const liveResponses = [];
  for (const [key, val] of responsesMap.entries()) {
    if (key.startsWith(prefix) && val && typeof val.questionId === "string") {
      liveResponses.push(val);
    }
  }

  const revealedIds = new Set();
  const revealedMeta = new Map();
  for (const [key, val] of revealedMap.entries()) {
    if (val && key.startsWith(prefix)) {
      const qid = key.slice(prefix.length);
      revealedIds.add(qid);
      if (typeof val === "object") {
        revealedMeta.set(qid, val);
      }
    }
  }

  const lockedMeta = new Map();
  for (const [key, val] of locksMap.entries()) {
    if (val && typeof val === "object" && key.startsWith(prefix)) {
      lockedMeta.set(key.slice(prefix.length), val);
    }
  }

  // Resolve effective responses per question: sealed reveal/lock snapshots ALWAYS take precedence over late CRDT writes
  const responses = [];
  const sealedQids = new Set();
  for (const q of questions) {
    const revEntry = revealedMeta.get(q.id);
    const lockEntry = lockedMeta.get(q.id);
    if (revEntry && revEntry.lockedResponses && typeof revEntry.lockedResponses === "object") {
      sealedQids.add(q.id);
      for (const r of Object.values(revEntry.lockedResponses)) {
        if (r && r.questionId === q.id) responses.push(r);
      }
    } else if (
      lockEntry &&
      lockEntry.lockedResponses &&
      typeof lockEntry.lockedResponses === "object"
    ) {
      sealedQids.add(q.id);
      for (const r of Object.values(lockEntry.lockedResponses)) {
        if (r && r.questionId === q.id) responses.push(r);
      }
    }
  }
  for (const r of liveResponses) {
    if (!sealedQids.has(r.questionId)) {
      responses.push(r);
    }
  }

  const currentQuestion = questions[currentIndex] || null;
  const currentRevealed = Boolean(
    currentQuestion && (phase === "revealed" || revealedIds.has(currentQuestion.id))
  );
  const frozenReveal =
    currentQuestion && currentRevealed ? revealedMeta.get(currentQuestion.id) : null;
  const effectiveCurrentQuestion =
    currentQuestion && frozenReveal
      ? {
          ...currentQuestion,
          options:
            Array.isArray(frozenReveal.options) && frozenReveal.options.length >= 2
              ? frozenReveal.options
              : currentQuestion.options,
          correctIndex:
            frozenReveal.correctIndex !== undefined
              ? frozenReveal.correctIndex
              : currentQuestion.correctIndex,
          points: Number.isFinite(frozenReveal.points)
            ? frozenReveal.points
            : currentQuestion.points,
        }
      : currentQuestion;

  const tally = computeTally({
    question: effectiveCurrentQuestion,
    participants,
    responses,
    mode,
    revealed: currentRevealed,
    allowMultiChoice: meta.allowMultiChoice,
  });

  const leaderboard = computeLeaderboard({
    questions,
    participants,
    responses,
    revealedIds,
    revealedMeta,
    mode,
    timerSeconds: meta.timerSeconds,
  });

  const snapshot = {
    meta,
    questions,
    participants,
    responses,
    revealedIds,
    revealedMeta,
    lockedMeta,
    currentQuestion: effectiveCurrentQuestion,
    currentRevealed,
    tally,
    leaderboard,
  };
  snapshot.issues = detectSessionIssues(snapshot);
  return snapshot;
}

export function exportQuizState(doc) {
  const snap = getQuizSnapshot(doc);
  return {
    meta: snap.meta,
    questions: snap.questions,
    participants: snap.participants,
    responses: snap.responses,
    revealedIds: [...snap.revealedIds],
    revealedMeta: Object.fromEntries(snap.revealedMeta.entries()),
    lockedMeta: Object.fromEntries(snap.lockedMeta.entries()),
  };
}

export function importQuizState(doc, saved) {
  if (!saved || typeof saved !== "object" || !saved.meta) return false;
  const metaMap = doc.getMap("quizMeta");
  const questionsArr = doc.getArray("quizQuestions");
  const participantsMap = doc.getMap("quizParticipants");
  const responsesMap = doc.getMap("quizResponses");
  const revealedMap = doc.getMap("quizRevealed");
  const locksMap = doc.getMap("quizLocks");

  doc.transact(() => {
    const m = saved.meta;
    const roundSeq = Number(m.roundSeq) || 1;
    metaMap.set("initialized", true);
    metaMap.set("mode", QUIZ_MODES.includes(m.mode) ? m.mode : "quiz");
    const restoredPhase = QUIZ_PHASES.includes(m.phase) ? m.phase : "lobby";
    const restoredIndex = Number(m.currentIndex) || 0;
    const restoredStart = m.questionStartedAt ?? null;
    const restoredLock = m.questionLockedAt ?? null;
    metaMap.set("phase", restoredPhase);
    metaMap.set("currentIndex", restoredIndex);
    metaMap.set("stage", {
      phase: restoredPhase,
      currentIndex: restoredIndex,
      questionStartedAt: restoredStart,
      questionLockedAt: restoredLock,
    });
    metaMap.set("packId", String(m.packId || "science-trivia"));
    metaMap.set("packTitle", String(m.packTitle || "Quiz Room"));
    metaMap.set("roomCode", String(m.roomCode || generateRoomCode()));
    metaMap.set("timerSeconds", Number(m.timerSeconds) || 0);
    metaMap.set("questionStartedAt", restoredStart);
    metaMap.set("questionLockedAt", restoredLock);
    metaMap.set("allowMultiChoice", Boolean(m.allowMultiChoice));
    metaMap.set("roundSeq", roundSeq);
    metaMap.set("hostId", String(m.hostId || ""));

    if (questionsArr.length > 0) questionsArr.delete(0, questionsArr.length);
    if (Array.isArray(saved.questions) && saved.questions.length > 0) {
      questionsArr.insert(0, deduplicateQuestions(saved.questions, m.mode));
    }

    for (const k of [...participantsMap.keys()]) participantsMap.delete(k);
    if (Array.isArray(saved.participants)) {
      for (const p of saved.participants) {
        if (p?.id) participantsMap.set(p.id, p);
      }
    }

    for (const k of [...responsesMap.keys()]) responsesMap.delete(k);
    if (Array.isArray(saved.responses)) {
      for (const r of saved.responses) {
        if (r?.questionId && r?.participantId) {
          responsesMap.set(responseKey(roundSeq, r.questionId, r.participantId), r);
        }
      }
    }

    for (const k of [...revealedMap.keys()]) revealedMap.delete(k);
    if (saved.revealedMeta && typeof saved.revealedMeta === "object") {
      for (const [qid, entry] of Object.entries(saved.revealedMeta)) {
        revealedMap.set(revealedKey(roundSeq, qid), entry);
      }
    }
    if (Array.isArray(saved.revealedIds)) {
      for (const qid of saved.revealedIds) {
        const key = revealedKey(roundSeq, qid);
        if (!revealedMap.has(key)) revealedMap.set(key, true);
      }
    }

    for (const k of [...locksMap.keys()]) locksMap.delete(k);
    if (saved.lockedMeta && typeof saved.lockedMeta === "object") {
      for (const [qid, entry] of Object.entries(saved.lockedMeta)) {
        locksMap.set(revealedKey(roundSeq, qid), entry);
      }
    }
  });
  return true;
}

export function subscribeQuiz(doc, listener) {
  const handler = () => listener(getQuizSnapshot(doc));
  doc.on("update", handler);
  return () => doc.off("update", handler);
}

export function createQuizRoom(doc = new Y.Doc()) {
  const metaMap = doc.getMap("quizMeta");
  const questionsArr = doc.getArray("quizQuestions");
  const participantsMap = doc.getMap("quizParticipants");
  const responsesMap = doc.getMap("quizResponses");
  const revealedMap = doc.getMap("quizRevealed");
  const locksMap = doc.getMap("quizLocks");

  const getRoundSeq = () => Number(metaMap.get("roundSeq")) || 1;

  function clearRoundData() {
    for (const k of [...responsesMap.keys()]) responsesMap.delete(k);
    for (const k of [...revealedMap.keys()]) revealedMap.delete(k);
    for (const k of [...locksMap.keys()]) locksMap.delete(k);
  }

  function snapshotResponsesForQuestion(roundSeq, questionId) {
    const out = {};
    const prefix = `${roundSeq}::${questionId}::`;
    for (const [key, val] of responsesMap.entries()) {
      if (key.startsWith(prefix) && val && val.participantId) {
        out[val.participantId] = { ...val, optionIndices: [...(val.optionIndices || [])] };
      }
    }
    return out;
  }

  function getUniqueQuestions() {
    const mode = QUIZ_MODES.includes(metaMap.get("mode")) ? metaMap.get("mode") : "quiz";
    return deduplicateQuestions(questionsArr.toArray(), mode);
  }

  function findRawIndexByUniqueIndex(uniqueIndex) {
    const unique = getUniqueQuestions();
    const target = unique[uniqueIndex];
    if (!target) return -1;
    const raw = questionsArr.toArray();
    return raw.findIndex((q) => q?.id === target.id);
  }

  function getStage() {
    const s = metaMap.get("stage");
    return {
      phase:
        s && typeof s === "object" && QUIZ_PHASES.includes(s.phase)
          ? s.phase
          : metaMap.get("phase") || "lobby",
      currentIndex:
        s && typeof s === "object" && Number.isInteger(s.currentIndex)
          ? s.currentIndex
          : Number(metaMap.get("currentIndex")) || 0,
      questionStartedAt:
        s && typeof s === "object" && s.questionStartedAt !== undefined
          ? s.questionStartedAt
          : metaMap.get("questionStartedAt") ?? null,
      questionLockedAt:
        s && typeof s === "object" && s.questionLockedAt !== undefined
          ? s.questionLockedAt
          : metaMap.get("questionLockedAt") ?? null,
    };
  }

  function writeStage(next) {
    const stageObj = {
      phase: next.phase,
      currentIndex: next.currentIndex,
      questionStartedAt: next.questionStartedAt ?? null,
      questionLockedAt: next.questionLockedAt ?? null,
    };
    metaMap.set("stage", stageObj);
    metaMap.set("phase", stageObj.phase);
    metaMap.set("currentIndex", stageObj.currentIndex);
    metaMap.set("questionStartedAt", stageObj.questionStartedAt);
    metaMap.set("questionLockedAt", stageObj.questionLockedAt);
  }

  function setHostId(hostId) {
    if (!hostId || typeof hostId !== "string") return { ok: false, reason: "missing_id" };
    if (metaMap.get("hostId") === hostId) return { ok: true, changed: false };
    doc.transact(() => {
      metaMap.set("hostId", hostId);
    });
    return { ok: true, changed: true };
  }

  function ensureInitialized({
    packId = "science-trivia",
    roomCode,
    host = { id: "host-local", name: "You" },
    seedDemo = false,
    nowMs = Date.now(),
  } = {}) {
    if (metaMap.get("initialized")) {
      if (host?.id && !participantsMap.has(host.id)) {
        addParticipant({ id: host.id, name: host.name || "Host", role: "host", isDemo: false, nowMs });
      }
      return getQuizSnapshot(doc);
    }
    const pack = getQuizPack(packId);
    doc.transact(() => {
      metaMap.set("initialized", true);
      metaMap.set("mode", pack.mode);
      writeStage({
        phase: "lobby",
        currentIndex: 0,
        questionStartedAt: null,
        questionLockedAt: null,
      });
      metaMap.set("packId", pack.id);
      metaMap.set("packTitle", pack.title);
      metaMap.set("roomCode", generateRoomCode(roomCode));
      metaMap.set("timerSeconds", pack.timerSeconds);
      metaMap.set("allowMultiChoice", false);
      metaMap.set("roundSeq", 1);
      metaMap.set("hostId", host?.id || "host-local");

      if (questionsArr.length > 0) questionsArr.delete(0, questionsArr.length);
      questionsArr.insert(
        0,
        pack.questions.map((q, i) => normalizeQuestion(q, i, pack.mode))
      );

      if (host?.id) {
        participantsMap.set(host.id, {
          id: host.id,
          name: String(host.name || "You").slice(0, 48),
          role: "host",
          isDemo: false,
          joinedAt: nowMs,
          avatarColor: AVATAR_COLORS[0],
        });
      }

      if (seedDemo) {
        DEMO_PARTICIPANTS.forEach((dp, idx) => {
          participantsMap.set(dp.id, {
            ...dp,
            joinedAt: nowMs + idx + 1,
          });
        });
      }
    });
    return getQuizSnapshot(doc);
  }

  function addParticipant({
    id,
    name,
    role = "participant",
    isDemo = false,
    avatarColor,
    nowMs = Date.now(),
  }) {
    if (!id) return { ok: false, reason: "missing_id" };
    const cleanName = String(name || "Participant").trim().slice(0, 48) || "Participant";
    const existing = participantsMap.get(id);
    // Role is derived from meta.hostId in snapshots; never rewrite an existing entry solely for role
    if (
      existing &&
      existing.name === cleanName &&
      Boolean(existing.isDemo) === Boolean(isDemo)
    ) {
      return { ok: true, changed: false };
    }
    doc.transact(() => {
      participantsMap.set(id, {
        id: String(id),
        name: cleanName,
        role: existing?.role || (role === "host" ? "host" : "participant"),
        isDemo: Boolean(isDemo),
        joinedAt: existing?.joinedAt ?? nowMs,
        avatarColor: existing?.avatarColor || avatarColor || pickAvatarColor(id),
      });
    });
    return { ok: true, changed: true };
  }

  function removeParticipant(participantId) {
    if (!participantsMap.has(participantId)) return { ok: false, reason: "not_found" };
    doc.transact(() => {
      participantsMap.delete(participantId);
    });
    return { ok: true };
  }

  function seedDemoParticipants(nowMs = Date.now()) {
    doc.transact(() => {
      DEMO_PARTICIPANTS.forEach((dp, idx) => {
        if (!participantsMap.has(dp.id)) {
          participantsMap.set(dp.id, { ...dp, joinedAt: nowMs + idx + 1 });
        }
      });
    });
    return getQuizSnapshot(doc);
  }

  function addExtraDemoParticipant(nowMs = Date.now()) {
    const names = [
      "Sora Tanaka",
      "Elena Rossi",
      "Marcus Bell",
      "Nadia Farah",
      "Owen Wright",
      "Tessa Kim",
    ];
    const existingNames = new Set([...participantsMap.values()].map((p) => p.name));
    const nextName =
      names.find((n) => !existingNames.has(n)) ||
      `Guest ${participantsMap.size + 1}`;
    const id = `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    addParticipant({ id, name: nextName, role: "participant", isDemo: true, nowMs });
    return id;
  }

  function setMode(mode) {
    if (!QUIZ_MODES.includes(mode)) return { ok: false, reason: "invalid_mode" };
    if (metaMap.get("mode") === mode) return { ok: true, changed: false };
    doc.transact(() => {
      metaMap.set("mode", mode);
      if (mode === "quiz" && (Number(metaMap.get("timerSeconds")) || 0) === 0) {
        metaMap.set("timerSeconds", 20);
      }
    });
    return { ok: true, changed: true };
  }

  function setTimerSeconds(seconds) {
    const clean = Math.max(0, Math.min(300, Math.round(Number(seconds) || 0)));
    doc.transact(() => {
      metaMap.set("timerSeconds", clean);
    });
    return { ok: true, timerSeconds: clean };
  }

  function setAllowMultiChoice(allow) {
    doc.transact(() => {
      metaMap.set("allowMultiChoice", Boolean(allow));
    });
    return { ok: true };
  }

  function loadPack(packId) {
    const pack = getQuizPack(packId);
    doc.transact(() => {
      clearRoundData();
      metaMap.set("mode", pack.mode);
      writeStage({
        phase: "lobby",
        currentIndex: 0,
        questionStartedAt: null,
        questionLockedAt: null,
      });
      metaMap.set("packId", pack.id);
      metaMap.set("packTitle", pack.title);
      metaMap.set("timerSeconds", pack.timerSeconds);
      metaMap.set("roundSeq", getRoundSeq() + 1);
      if (questionsArr.length > 0) questionsArr.delete(0, questionsArr.length);
      questionsArr.insert(
        0,
        pack.questions.map((q, i) => normalizeQuestion(q, i, pack.mode))
      );
    });
    return { ok: true, packId: pack.id };
  }

  function addQuestion(rawQuestion) {
    const mode = metaMap.get("mode") || "quiz";
    const normalized = normalizeQuestion(rawQuestion, questionsArr.length, mode);
    doc.transact(() => {
      questionsArr.push([normalized]);
      metaMap.set("packId", "custom");
    });
    return { ok: true, question: normalized, index: questionsArr.length - 1 };
  }

  function updateQuestion(index, patch) {
    const rawIdx = findRawIndexByUniqueIndex(index);
    if (!Number.isInteger(index) || rawIdx < 0) {
      return { ok: false, reason: "out_of_range" };
    }
    const mode = metaMap.get("mode") || "quiz";
    const current = questionsArr.get(rawIdx);
    const updated = normalizeQuestion({ ...current, ...patch, id: current.id }, index, mode);
    doc.transact(() => {
      questionsArr.delete(rawIdx, 1);
      questionsArr.insert(rawIdx, [updated]);
      metaMap.set("packId", "custom");
    });
    return { ok: true, question: updated };
  }

  function deleteQuestion(index) {
    const unique = getUniqueQuestions();
    if (!Number.isInteger(index) || index < 0 || index >= unique.length) {
      return { ok: false, reason: "out_of_range" };
    }
    const targetId = unique[index].id;
    doc.transact(() => {
      // Remove all copies of this question id from the raw Y.Array
      for (let i = questionsArr.length - 1; i >= 0; i--) {
        if (questionsArr.get(i)?.id === targetId) {
          questionsArr.delete(i, 1);
        }
      }
      const remainingCount = unique.length - 1;
      const st = getStage();
      if (remainingCount === 0) {
        writeStage({
          phase: "lobby",
          currentIndex: 0,
          questionStartedAt: null,
          questionLockedAt: null,
        });
      } else if (index < st.currentIndex) {
        // Shift currentIndex down so the live question and its timer stay intact
        writeStage({
          ...st,
          currentIndex: st.currentIndex - 1,
        });
      } else if (index === st.currentIndex) {
        const nextIdx = Math.min(st.currentIndex, remainingCount - 1);
        if (st.phase === "active" || st.phase === "locked") {
          writeStage({
            phase: "lobby",
            currentIndex: nextIdx,
            questionStartedAt: null,
            questionLockedAt: null,
          });
        } else {
          writeStage({ ...st, currentIndex: nextIdx });
        }
      }
      metaMap.set("packId", "custom");
    });
    return { ok: true };
  }

  function autoMarkMissingCorrectAnswers() {
    const mode = metaMap.get("mode") || "quiz";
    doc.transact(() => {
      const items = questionsArr.toArray();
      for (let i = 0; i < items.length; i++) {
        const q = items[i];
        if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) {
          const fixed = normalizeQuestion({ ...q, correctIndex: 0 }, i, mode);
          questionsArr.delete(i, 1);
          questionsArr.insert(i, [fixed]);
        }
      }
    });
    return { ok: true };
  }

  function importQuestionsFromMarkdown(markdownText, { mode, replace = true } = {}) {
    const targetMode = QUIZ_MODES.includes(mode) ? mode : metaMap.get("mode") || "quiz";
    const parsed = parseQuestionsFromMarkdown(markdownText, targetMode);
    if (parsed.questions.length === 0) {
      return { ok: false, reason: "no_questions", warnings: parsed.warnings, count: 0 };
    }
    doc.transact(() => {
      if (replace) {
        clearRoundData();
        metaMap.set("packId", "custom");
        metaMap.set("packTitle", parsed.title);
        metaMap.set("mode", targetMode);
        writeStage({
          phase: "lobby",
          currentIndex: 0,
          questionStartedAt: null,
          questionLockedAt: null,
        });
        metaMap.set("roundSeq", getRoundSeq() + 1);
        if (questionsArr.length > 0) questionsArr.delete(0, questionsArr.length);
        questionsArr.insert(0, parsed.questions);
      } else {
        questionsArr.push(parsed.questions);
        metaMap.set("packId", "custom");
      }
    });
    return {
      ok: true,
      count: parsed.questions.length,
      title: parsed.title,
      warnings: parsed.warnings,
    };
  }

  // --- State machine transitions ---

  function openLobby() {
    const curr = getStage();
    doc.transact(() => {
      writeStage({
        phase: "lobby",
        currentIndex: curr.currentIndex,
        questionStartedAt: null,
        questionLockedAt: null,
      });
    });
    return { ok: true, phase: "lobby" };
  }

  function pruneUnsealedResponses(roundSeq, questionId, sealed) {
    if (!sealed || typeof sealed !== "object") return;
    const prefix = `${roundSeq}::${questionId}::`;
    for (const key of [...responsesMap.keys()]) {
      if (!key.startsWith(prefix)) continue;
      const pid = key.slice(prefix.length);
      if (!Object.hasOwn(sealed, pid)) {
        responsesMap.delete(key);
      } else {
        responsesMap.set(key, sealed[pid]);
      }
    }
  }

  function startQuestion(index, nowMs = Date.now()) {
    const unique = getUniqueQuestions();
    if (unique.length === 0) return { ok: false, reason: "empty_deck" };
    const st = getStage();
    const target =
      Number.isInteger(index)
        ? Math.max(0, Math.min(unique.length - 1, index))
        : Math.max(0, Math.min(unique.length - 1, st.currentIndex));
    const q = unique[target];
    const roundSeq = getRoundSeq();
    const rKey = revealedKey(roundSeq, q.id);
    // Already-revealed questions open read-only in revealed phase so scores cannot be altered after the answer was shown
    if (revealedMap.has(rKey)) {
      const rev = revealedMap.get(rKey);
      doc.transact(() => {
        writeStage({
          phase: "revealed",
          currentIndex: target,
          questionStartedAt: st.questionStartedAt,
          questionLockedAt: rev?.revealedAt ?? nowMs,
        });
      });
      return { ok: true, phase: "revealed", currentIndex: target };
    }
    doc.transact(() => {
      const existingLock = locksMap.get(rKey);
      if (existingLock?.lockedResponses) {
        pruneUnsealedResponses(roundSeq, q.id, existingLock.lockedResponses);
      }
      locksMap.delete(rKey);
      writeStage({
        phase: "active",
        currentIndex: target,
        questionStartedAt: nowMs,
        questionLockedAt: null,
      });
    });
    return { ok: true, phase: "active", currentIndex: target };
  }

  function nextQuestion(nowMs = Date.now()) {
    const unique = getUniqueQuestions();
    if (unique.length === 0) return { ok: false, reason: "empty_deck" };
    const st = getStage();
    if (st.phase === "lobby") {
      return startQuestion(0, nowMs);
    }
    if (st.currentIndex + 1 < unique.length) {
      return startQuestion(st.currentIndex + 1, nowMs);
    }
    return showLeaderboard();
  }

  function prevQuestion(nowMs = Date.now()) {
    const unique = getUniqueQuestions();
    if (unique.length === 0) return { ok: false, reason: "empty_deck" };
    const st = getStage();
    const target = Math.max(0, st.currentIndex - 1);
    return startQuestion(target, nowMs);
  }

  function lockVoting(nowMs = Date.now()) {
    const st = getStage();
    if (st.phase !== "active") {
      return { ok: false, reason: "not_active", phase: st.phase };
    }
    const unique = getUniqueQuestions();
    const curr = Math.max(0, Math.min(unique.length - 1, st.currentIndex));
    const q = unique[curr];
    const roundSeq = getRoundSeq();
    doc.transact(() => {
      writeStage({
        phase: "locked",
        currentIndex: curr,
        questionStartedAt: st.questionStartedAt,
        questionLockedAt: nowMs,
      });
      if (q) {
        const rKey = revealedKey(roundSeq, q.id);
        const existingLock = locksMap.get(rKey);
        const currentResponses = snapshotResponsesForQuestion(roundSeq, q.id);
        // Merge with any existing lock snapshot so a concurrent empty lock never drops an on-time vote
        const mergedResponses = {
          ...(existingLock?.lockedResponses || {}),
          ...currentResponses,
        };
        locksMap.set(rKey, {
          lockedAt: nowMs,
          lockedResponses: mergedResponses,
        });
      }
    });
    return { ok: true, phase: "locked" };
  }

  function reopenVoting(nowMs = Date.now()) {
    const st = getStage();
    if (st.phase !== "locked" && st.phase !== "revealed") {
      return { ok: false, reason: "cannot_reopen", phase: st.phase };
    }
    const unique = getUniqueQuestions();
    const curr = Math.max(0, Math.min(unique.length - 1, st.currentIndex));
    const q = unique[curr];
    const roundSeq = getRoundSeq();
    const rKey = q ? revealedKey(roundSeq, q.id) : null;
    doc.transact(() => {
      if (q && rKey) {
        // Prune any delayed responses that arrived after lock/reveal so they do not materialize on reopen
        const sealed =
          (st.phase === "revealed" ? revealedMap.get(rKey)?.lockedResponses : null) ||
          locksMap.get(rKey)?.lockedResponses ||
          null;
        pruneUnsealedResponses(roundSeq, q.id, sealed);
        locksMap.delete(rKey);
        if (st.phase === "revealed") revealedMap.delete(rKey);
      }
      writeStage({
        phase: "active",
        currentIndex: curr,
        questionStartedAt: nowMs,
        questionLockedAt: null,
      });
    });
    return { ok: true, phase: "active" };
  }

  function revealAnswer(nowMs = Date.now()) {
    const st = getStage();
    if (st.phase !== "active" && st.phase !== "locked") {
      return { ok: false, reason: "invalid_phase", phase: st.phase };
    }
    const unique = getUniqueQuestions();
    const curr = Math.max(0, Math.min(unique.length - 1, st.currentIndex));
    const q = unique[curr];
    if (!q) return { ok: false, reason: "empty_deck" };
    const roundSeq = getRoundSeq();
    const rKey = revealedKey(roundSeq, q.id);
    const existingLock = locksMap.get(rKey);
    const sealedResponses =
      existingLock?.lockedResponses && typeof existingLock.lockedResponses === "object"
        ? existingLock.lockedResponses
        : snapshotResponsesForQuestion(roundSeq, q.id);
    doc.transact(() => {
      writeStage({
        phase: "revealed",
        currentIndex: curr,
        questionStartedAt: st.questionStartedAt,
        questionLockedAt: st.questionLockedAt || nowMs,
      });
      revealedMap.set(rKey, {
        revealedAt: nowMs,
        prompt: q.prompt,
        options: [...q.options],
        correctIndex: q.correctIndex,
        points: q.points,
        lockedResponses: sealedResponses,
      });
    });
    return { ok: true, phase: "revealed", questionId: q.id };
  }

  function showLeaderboard() {
    const st = getStage();
    doc.transact(() => {
      writeStage({
        phase: "leaderboard",
        currentIndex: st.currentIndex,
        questionStartedAt: st.questionStartedAt,
        questionLockedAt: st.questionLockedAt,
      });
    });
    return { ok: true, phase: "leaderboard" };
  }

  function resetSession() {
    doc.transact(() => {
      clearRoundData();
      writeStage({
        phase: "lobby",
        currentIndex: 0,
        questionStartedAt: null,
        questionLockedAt: null,
      });
      metaMap.set("roundSeq", getRoundSeq() + 1);
    });
    return { ok: true, phase: "lobby", roundSeq: getRoundSeq() };
  }

  // --- Participant Voting ---

  function submitVote({
    participantId,
    participantName,
    questionId,
    optionIndices,
    nowMs = Date.now(),
  }) {
    const st = getStage();
    if (st.phase !== "active") {
      return { ok: false, reason: "voting_closed", phase: st.phase };
    }
    const timerSeconds = Number(metaMap.get("timerSeconds")) || 0;
    const startedAt = Number(st.questionStartedAt) || 0;
    if (timerSeconds > 0 && startedAt > 0 && nowMs > startedAt + timerSeconds * 1000) {
      return { ok: false, reason: "timer_expired", phase: st.phase };
    }
    if (!participantId || typeof participantId !== "string") {
      return { ok: false, reason: "missing_participant" };
    }
    const unique = getUniqueQuestions();
    const currIndex = Math.max(0, Math.min(unique.length - 1, st.currentIndex));
    const question = unique[currIndex];
    if (!question) {
      return { ok: false, reason: "empty_deck" };
    }
    if (questionId && questionId !== question.id) {
      return { ok: false, reason: "question_mismatch" };
    }
    const roundSeq = getRoundSeq();
    if (revealedMap.has(revealedKey(roundSeq, question.id))) {
      return { ok: false, reason: "voting_closed", phase: "revealed" };
    }

    const mode = metaMap.get("mode") || "quiz";
    const allowMulti =
      mode === "poll" && Boolean(question.multiSelect || metaMap.get("allowMultiChoice"));

    const rawList = Array.isArray(optionIndices)
      ? optionIndices
      : Number.isInteger(optionIndices)
      ? [optionIndices]
      : [];

    if (rawList.length === 0) {
      return { ok: false, reason: "invalid_option" };
    }
    for (const idx of rawList) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= question.options.length) {
        return { ok: false, reason: "invalid_option" };
      }
    }
    const cleanIndices = [...new Set(rawList)].sort((a, b) => a - b);
    if (!allowMulti && cleanIndices.length > 1) {
      return { ok: false, reason: "multi_not_allowed" };
    }

    const key = responseKey(roundSeq, question.id, participantId);
    const existing = responsesMap.get(key);

    // Duplicate identical submission is a pure no-op
    if (
      existing &&
      Array.isArray(existing.optionIndices) &&
      existing.optionIndices.length === cleanIndices.length &&
      existing.optionIndices.every((v, i) => v === cleanIndices[i])
    ) {
      return { ok: true, changed: false, updated: false, optionIndices: cleanIndices };
    }

    const effectiveStart = startedAt || nowMs;
    const elapsedMs = Math.max(0, nowMs - effectiveStart);

    doc.transact(() => {
      if (!participantsMap.has(participantId)) {
        participantsMap.set(participantId, {
          id: participantId,
          name: String(participantName || "Participant").slice(0, 48),
          role: "participant",
          isDemo: false,
          joinedAt: nowMs,
          avatarColor: pickAvatarColor(participantId),
        });
      }
      responsesMap.set(key, {
        roundSeq,
        questionId: question.id,
        participantId,
        optionIndices: cleanIndices,
        submittedAt: existing?.submittedAt ?? nowMs,
        updatedAt: nowMs,
        elapsedMs,
        timerSeconds,
        revision: (existing?.revision || 0) + 1,
      });
    });

    return {
      ok: true,
      changed: true,
      updated: Boolean(existing),
      optionIndices: cleanIndices,
    };
  }

  // --- Offline Single-Device Demo Vote Simulator ---

  function simulateDemoVotes({ nowMs = Date.now(), rng = Math.random } = {}) {
    if (questionsArr.length === 0) return { ok: false, reason: "empty_deck", simulated: 0 };

    // Ensure demo participants exist
    const hasDemo = [...participantsMap.values()].some((p) => p.isDemo);
    if (!hasDemo) {
      seedDemoParticipants(nowMs);
    }

    // If currently in lobby, start current question automatically so 1-click simulation always works!
    if (metaMap.get("phase") === "lobby") {
      startQuestion(Number(metaMap.get("currentIndex")) || 0, nowMs);
    }
    if (metaMap.get("phase") !== "active") {
      return { ok: false, reason: "voting_closed", simulated: 0 };
    }

    const snap = getQuizSnapshot(doc);
    const q = snap.currentQuestion;
    if (!q) return { ok: false, reason: "empty_deck", simulated: 0 };

    const demoPeers = snap.participants.filter((p) => p.isDemo);
    const mode = snap.meta.mode;
    const allowMulti = mode === "poll" && Boolean(q.multiSelect || snap.meta.allowMultiChoice);
    const roundSeq = snap.meta.roundSeq;
    const timerMs = (snap.meta.timerSeconds || 20) * 1000;
    const startedAt = Number(snap.meta.questionStartedAt) || nowMs;

    let simulated = 0;
    const unvoted = demoPeers.filter(
      (p) => !responsesMap.has(responseKey(roundSeq, q.id, p.id))
    );
    const targets = unvoted.length > 0 ? unvoted : demoPeers;

    doc.transact(() => {
      targets.forEach((peer, idx) => {
        let chosen;
        if (allowMulti) {
          // Pick 1 to 2 distinct options
          const first = Math.floor(rng() * q.options.length);
          chosen = [first];
          if (q.options.length > 2 && rng() > 0.35) {
            const second = (first + 1 + Math.floor(rng() * (q.options.length - 1))) % q.options.length;
            chosen = [first, second].sort((a, b) => a - b);
          }
        } else if (mode === "quiz" && Number.isInteger(q.correctIndex)) {
          // ~62% realistic accuracy in quiz mode
          if (rng() < 0.62) {
            chosen = [q.correctIndex];
          } else {
            const wrong = q.options
              .map((_, i) => i)
              .filter((i) => i !== q.correctIndex);
            chosen = [wrong[Math.floor(rng() * wrong.length)]];
          }
        } else {
          // Weighted poll distribution so one option naturally leads
          const r = rng();
          const pick =
            r < 0.42
              ? 0
              : r < 0.72
              ? Math.min(1, q.options.length - 1)
              : Math.floor(rng() * q.options.length);
          chosen = [pick];
        }

        const key = responseKey(roundSeq, q.id, peer.id);
        const existing = responsesMap.get(key);
        const fakeElapsed = Math.round(
          Math.min(timerMs * 0.85, 1800 + (idx * 950) + rng() * 4500)
        );
        responsesMap.set(key, {
          roundSeq,
          questionId: q.id,
          participantId: peer.id,
          optionIndices: chosen,
          submittedAt: existing?.submittedAt ?? startedAt + fakeElapsed,
          updatedAt: nowMs,
          elapsedMs: fakeElapsed,
          timerSeconds: snap.meta.timerSeconds,
          revision: (existing?.revision || 0) + 1,
        });
        simulated += 1;
      });
    });

    return { ok: true, simulated };
  }

  return {
    doc,
    getSnapshot: () => getQuizSnapshot(doc),
    subscribe: (fn) => subscribeQuiz(doc, fn),
    ensureInitialized,
    setHostId,
    addParticipant,
    removeParticipant,
    seedDemoParticipants,
    addExtraDemoParticipant,
    setMode,
    setTimerSeconds,
    setAllowMultiChoice,
    loadPack,
    addQuestion,
    updateQuestion,
    deleteQuestion,
    autoMarkMissingCorrectAnswers,
    importQuestionsFromMarkdown,
    openLobby,
    startQuestion,
    nextQuestion,
    prevQuestion,
    lockVoting,
    reopenVoting,
    revealAnswer,
    showLeaderboard,
    resetSession,
    submitVote,
    simulateDemoVotes,
    exportState: () => exportQuizState(doc),
    importState: (saved) => importQuizState(doc, saved),
  };
}
