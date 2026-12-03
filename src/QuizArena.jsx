import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import {
  QUIZ_PACKS,
  SAMPLE_NOTES_MARKDOWN,
} from "./lib/quiz-packs.mjs";
import {
  OPTION_LABELS,
  canonicalParticipantId,
  computeRemainingSeconds,
  computeTally,
  createQuizRoom,
  parseQuestionsFromMarkdown,
} from "./lib/quiz-room.mjs";

const PREVIEW_SANS = '"PureSans", system-ui, sans-serif';
const PREVIEW_SERIF = '"PureSerif", Georgia, serif';
const PREVIEW_MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

function CloseIcon() {
  return (
    <svg className="quiz-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

function MinusIcon() {
  return (
    <svg className="quiz-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 8h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg className="quiz-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.5 14 13.5H2L8 2.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="miter" />
      <path d="M8 6.5v3.2M8 11.2v1" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

// Escape closes, focus moves into the dialog on open and returns to the opener on close.
function useDialogFocus(onClose) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement;
    const node = dialogRef.current;
    const first =
      node?.querySelector("textarea") ||
      node?.querySelector("input[type='text']") ||
      node?.querySelector("button:not([aria-label^='Close'])");
    (first || node)?.focus?.({ preventScroll: true });
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (opener && typeof opener.focus === "function" && document.contains(opener)) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return dialogRef;
}

export function QuizPreview() {
  return (
    <svg
      className="library-art"
      viewBox="0 0 800 600"
      role="img"
      aria-label="Quizzes and Polls preview showing a live multiple-choice question, participant tally, and instant results bar chart"
    >
      <rect width="800" height="600" fill="#131e1b" />
      <g stroke="#2a443c" strokeWidth="1">
        <line x1="0" y1="76" x2="800" y2="76" />
        <line x1="548" y1="76" x2="548" y2="600" />
      </g>
      {/* Top control strip */}
      <rect x="32" y="22" width="124" height="32" fill="#2c6150" />
      <text x="52" y="42" fill="#ffffff" fontSize="13" fontWeight="600" fontFamily={PREVIEW_SANS}>
        QUIZ MODE
      </text>
      <rect x="166" y="22" width="108" height="32" fill="#1b2c27" stroke="#36574c" />
      <text x="186" y="42" fill="#b7d2c9" fontSize="13" fontFamily={PREVIEW_SANS}>
        LIVE POLL
      </text>
      <rect x="630" y="22" width="138" height="32" fill="#1b2c27" stroke="#36574c" />
      <text x="646" y="42" fill="#89e0bf" fontSize="12" fontFamily={PREVIEW_MONO}>
        ROOM · Q7K4M2
      </text>

      {/* Main question card */}
      <text x="40" y="122" fill="#7ec9ae" fontSize="12" fontFamily={PREVIEW_MONO} letterSpacing="1.5">
        QUESTION 1 OF 6 · ANSWER REVEALED
      </text>
      <text x="40" y="160" fill="#f2f7f4" fontSize="22" fontWeight="600" fontFamily={PREVIEW_SERIF}>
        Which property lets CRDTs merge offline edits
      </text>
      <text x="40" y="190" fill="#f2f7f4" fontSize="22" fontWeight="600" fontFamily={PREVIEW_SERIF}>
        without a central lock?
      </text>

      {/* Instant results bars */}
      {[
        { label: "A", text: "Strict two-phase commit", pct: "12%", w: 62, color: "#3b564e" },
        { label: "B", text: "Commutative, associative, idempotent merges", pct: "68%", w: 332, color: "#2ea87e", correct: true },
        { label: "C", text: "Sequential round-robin polling", pct: "14%", w: 74, color: "#3b564e" },
        { label: "D", text: "Fixed-length token buckets", pct: "6%", w: 34, color: "#3b564e" },
      ].map((row, idx) => {
        const y = 228 + idx * 78;
        return (
          <g key={row.label}>
            <rect
              x="40"
              y={y}
              width="474"
              height="60"
              fill={row.correct ? "#18362b" : "#192622"}
              stroke={row.correct ? "#34b88a" : "#2b423b"}
            />
            <rect x="40" y={y} width={row.w} height="60" fill={row.color} opacity={row.correct ? "0.38" : "0.35"} />
            <rect x="52" y={y + 15} width="30" height="30" fill={row.correct ? "#2ea87e" : "#253933"} />
            <text x="62" y={y + 35} fill="#ffffff" fontSize="13" fontWeight="700" fontFamily={PREVIEW_MONO}>
              {row.label}
            </text>
            <text x="96" y={y + 35} fill="#e8f3ee" fontSize="14" fontFamily={PREVIEW_SANS}>
              {row.text}
            </text>
            <text x="498" y={y + 35} textAnchor="end" fill={row.correct ? "#7ef0c7" : "#a8c1b8"} fontSize="14" fontWeight="700" fontFamily={PREVIEW_MONO}>
              {row.pct}
            </text>
          </g>
        );
      })}

      {/* Right sidebar: live tally */}
      <text x="576" y="116" fill="#89a89d" fontSize="11" fontFamily={PREVIEW_MONO} letterSpacing="1.4">
        LIVE TALLY
      </text>
      <text x="576" y="156" fill="#ffffff" fontSize="32" fontWeight="700" fontFamily={PREVIEW_MONO}>
        5 / 5
      </text>
      <text x="688" y="156" fill="#7ef0c7" fontSize="13" fontFamily={PREVIEW_SANS}>
        responded
      </text>
      <rect x="576" y="172" width="192" height="8" fill="#1e312b" />
      <rect x="576" y="172" width="192" height="8" fill="#2ea87e" />

      <text x="576" y="220" fill="#89a89d" fontSize="11" fontFamily={PREVIEW_MONO} letterSpacing="1.4">
        PARTICIPANTS
      </text>
      {[
        { name: "You (Host)", pts: "142 pts", ok: true },
        { name: "Maya Chen", pts: "138 pts", ok: true },
        { name: "Liam Okafor", pts: "131 pts", ok: true },
        { name: "Priya Nair", pts: "0 pts", ok: false },
        { name: "Devon Park", pts: "124 pts", ok: true },
      ].map((p, i) => {
        const y = 240 + i * 52;
        return (
          <g key={p.name}>
            <rect x="576" y={y} width="192" height="42" fill="#192622" stroke="#283f38" />
            <rect x="586" y={y + 11} width="20" height="20" fill={p.ok ? "#2ea87e" : "#495d56"} />
            <text x="616" y={y + 26} fill="#e6f2ed" fontSize="12" fontFamily={PREVIEW_SANS}>
              {p.name}
            </text>
            <text x="758" y={y + 26} textAnchor="end" fill="#9bc2b4" fontSize="11" fontFamily={PREVIEW_MONO}>
              {p.pts}
            </text>
          </g>
        );
      })}

      {/* Bottom status bar */}
      <text x="40" y="574" fill="#6f9085" fontSize="11" fontFamily={PREVIEW_MONO} letterSpacing="1.4">
        YJS SHARED DOCUMENT · LIVE SYNC & OFFLINE DEMO
      </text>
    </svg>
  );
}

function ResultsChart({ tally, mode, revealed, showEmptyFix, onSimulate }) {
  if (!tally || !tally.options.length) return null;
  const maxWidth = 100;
  return (
    <section
      className="quiz-chart"
      role="region"
      aria-label={`Instant results chart: ${tally.respondentCount} of ${tally.participantCount} responded`}
    >
      <div className="quiz-chart-head">
        <span className="quiz-section-label">
          Instant results
          {tally.isMultiChoice ? " · Multi-choice (% of respondents)" : ""}
        </span>
        <span className="quiz-chart-summary">
          <strong>{tally.respondentCount}</strong> / {tally.participantCount}{" "}
          responded
          {tally.isMultiChoice && tally.totalSelections > 0
            ? ` · ${tally.totalSelections} selections`
            : ""}
        </span>
      </div>

      <ol className="quiz-bars">
        {tally.options.map((opt) => {
          const width = Math.max(0, Math.min(maxWidth, opt.barWidthPercent));
          const highlightCorrect = mode === "quiz" && revealed && opt.isCorrect;
          const highlightLeading =
            (mode === "poll" || !revealed) && opt.isLeading && tally.respondentCount > 0;
          return (
            <li
              key={opt.index}
              className={`quiz-bar-row ${highlightCorrect ? "is-correct" : ""} ${
                highlightLeading ? "is-leading" : ""
              }`}
              aria-label={`Option ${opt.label}: ${opt.text}, ${opt.votes} ${
                opt.votes === 1 ? "vote" : "votes"
              }, ${opt.percentInt} percent${highlightCorrect ? ", correct answer" : ""}`}
            >
              <div className="quiz-bar-meta">
                <span className="quiz-option-key">{opt.label}</span>
                <span className="quiz-bar-text">{opt.text}</span>
                {highlightCorrect && (
                  <span className="quiz-correct-tag">Correct</span>
                )}
                <span className="quiz-bar-numbers">
                  <span className="quiz-bar-votes">
                    {opt.votes} {opt.votes === 1 ? "vote" : "votes"}
                  </span>
                  <strong className="quiz-bar-pct">{opt.percentInt}%</strong>
                </span>
              </div>
              <div className="quiz-bar-track" aria-hidden="true">
                <div
                  className="quiz-bar-fill"
                  style={{ width: `${width}%` }}
                />
              </div>
            </li>
          );
        })}
      </ol>

      {tally.respondentCount === 0 && (
        <div className="quiz-empty-tally">
          <span>No responses recorded yet for this question.</span>
          {showEmptyFix && onSimulate && (
            <button
              type="button"
              className="quiz-btn-inline"
              onClick={onSimulate}
            >
              Simulate demo votes
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function DeckEditorModal({ questions, mode, onAdd, onUpdate, onDelete, onClose }) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const safeIdx = Math.min(selectedIdx, Math.max(0, questions.length - 1));
  const current = questions[safeIdx] || null;

  const [prompt, setPrompt] = useState(current?.prompt || "");
  const [options, setOptions] = useState(current?.options || ["", ""]);
  const [correctIndex, setCorrectIndex] = useState(current?.correctIndex ?? 0);
  const [multiSelect, setMultiSelect] = useState(Boolean(current?.multiSelect));
  const [points, setPoints] = useState(current?.points ?? (mode === "quiz" ? 100 : 0));
  const [explanation, setExplanation] = useState(current?.explanation || "");
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    const q = questions[safeIdx];
    if (!q) return;
    setPrompt(q.prompt);
    setOptions([...q.options]);
    setCorrectIndex(q.correctIndex ?? 0);
    setMultiSelect(Boolean(q.multiSelect));
    setPoints(q.points ?? (mode === "quiz" ? 100 : 0));
    setExplanation(q.explanation || "");
  }, [safeIdx, questions, mode]);

  const handleSave = (e) => {
    e.preventDefault();
    const cleanedOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!prompt.trim() || cleanedOptions.length < 2) {
      setStatusMsg("Enter a question prompt and at least 2 non-empty options.");
      return;
    }
    const clampedCorrect =
      mode === "quiz"
        ? Math.max(0, Math.min(cleanedOptions.length - 1, Number(correctIndex) || 0))
        : null;
    if (current) {
      onUpdate(safeIdx, {
        prompt: prompt.trim(),
        options: cleanedOptions,
        correctIndex: clampedCorrect,
        multiSelect: mode === "poll" ? multiSelect : false,
        points: mode === "quiz" ? Number(points) || 100 : 0,
        explanation: explanation.trim(),
      });
      setStatusMsg("Saved changes to live Yjs deck.");
    }
  };

  const handleNew = () => {
    const res = onAdd({
      prompt: `New ${mode === "quiz" ? "quiz" : "poll"} question ${questions.length + 1}`,
      options: ["First option", "Second option", "Third option"],
      correctIndex: mode === "quiz" ? 0 : null,
      multiSelect: false,
      points: mode === "quiz" ? 100 : 0,
      explanation: "",
    });
    if (res?.ok) {
      setSelectedIdx(res.index);
      setStatusMsg("Added new question.");
    }
  };

  const dialogRef = useDialogFocus(onClose);

  return (
    <div className="quiz-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="quiz-modal quiz-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Edit quiz and poll deck"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="quiz-modal-head">
          <div>
            <span className="quiz-section-label">Deck editor</span>
            <h2>Create &amp; edit questions</h2>
          </div>
          <button
            type="button"
            className="quiz-icon-btn"
            onClick={onClose}
            aria-label="Close deck editor"
            title="Close (Esc)"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="quiz-editor-grid">
          <aside className="quiz-editor-list">
            <div className="quiz-editor-list-head">
              <span>{questions.length} questions</span>
              <button type="button" className="quiz-btn-primary" onClick={handleNew}>
                + Add
              </button>
            </div>
            <ol>
              {questions.map((q, i) => (
                <li key={q.id}>
                  <button
                    type="button"
                    className={i === safeIdx ? "selected" : ""}
                    onClick={() => {
                      setSelectedIdx(i);
                      setStatusMsg("");
                    }}
                  >
                    <span className="quiz-step-num">Q{i + 1}</span>
                    <span className="quiz-editor-item-title">{q.prompt}</span>
                  </button>
                </li>
              ))}
            </ol>
          </aside>

          <form className="quiz-editor-form" onSubmit={handleSave}>
            {current ? (
              <>
                <label className="quiz-field">
                  <span>Question prompt</span>
                  <textarea
                    rows={2}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Ask something clear and specific..."
                  />
                </label>

                <div className="quiz-field">
                  <div className="quiz-field-row">
                    <span>Options ({options.length}/6)</span>
                    {options.length < 6 && (
                      <button
                        type="button"
                        className="quiz-btn-inline"
                        onClick={() => setOptions([...options, `Option ${OPTION_LABELS[options.length]}`])}
                      >
                        + Add option
                      </button>
                    )}
                  </div>
                  <div className="quiz-option-inputs">
                    {options.map((opt, i) => (
                      <div key={i} className="quiz-option-edit-row">
                        <span className="quiz-option-key">{OPTION_LABELS[i]}</span>
                        <input
                          type="text"
                          value={opt}
                          aria-label={`Option ${OPTION_LABELS[i]}`}
                          onChange={(e) => {
                            const next = [...options];
                            next[i] = e.target.value;
                            setOptions(next);
                          }}
                        />
                        {mode === "quiz" && (
                          <label className="quiz-radio-label">
                            <input
                              type="radio"
                              name="correct-option"
                              checked={correctIndex === i}
                              onChange={() => setCorrectIndex(i)}
                            />
                            Correct
                          </label>
                        )}
                        {options.length > 2 && (
                          <button
                            type="button"
                            aria-label={`Remove option ${OPTION_LABELS[i]}`}
                            onClick={() => {
                              const next = options.filter((_, idx) => idx !== i);
                              setOptions(next);
                              if (correctIndex >= next.length) setCorrectIndex(0);
                            }}
                          >
                            <MinusIcon />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {mode === "quiz" ? (
                  <div className="quiz-editor-row">
                    <label className="quiz-field">
                      <span>Base points</span>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step={10}
                        value={points}
                        onChange={(e) => setPoints(e.target.value)}
                      />
                    </label>
                    <label className="quiz-field quiz-field-grow">
                      <span>Reveal explanation (optional)</span>
                      <input
                        type="text"
                        value={explanation}
                        onChange={(e) => setExplanation(e.target.value)}
                        placeholder="Shown after revealing the answer"
                      />
                    </label>
                  </div>
                ) : (
                  <label className="quiz-check-label">
                    <input
                      type="checkbox"
                      checked={multiSelect}
                      onChange={(e) => setMultiSelect(e.target.checked)}
                    />
                    Allow participants to select multiple options on this poll question
                  </label>
                )}

                {statusMsg && (
                  <p className="quiz-editor-status" role="status">
                    {statusMsg}
                  </p>
                )}

                <div className="quiz-modal-actions">
                  <button
                    type="button"
                    className="quiz-btn-danger"
                    disabled={questions.length <= 1}
                    onClick={() => {
                      onDelete(safeIdx);
                      setSelectedIdx(Math.max(0, safeIdx - 1));
                      setStatusMsg("Deleted question.");
                    }}
                  >
                    Delete question
                  </button>
                  <div className="quiz-modal-actions-right">
                    <button type="button" onClick={onClose}>
                      Done
                    </button>
                    <button type="submit" className="quiz-btn-primary">
                      Save question
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="quiz-empty-tally">
                <span>No questions in deck.</span>
                <button type="button" className="quiz-btn-primary" onClick={handleNew}>
                  Create first question
                </button>
              </div>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}

function NotesImportModal({ mode, onImport, onClose }) {
  const [text, setText] = useState(SAMPLE_NOTES_MARKDOWN);
  const [targetMode, setTargetMode] = useState(mode);
  const preview = useMemo(
    () => parseQuestionsFromMarkdown(text, targetMode),
    [text, targetMode]
  );

  const dialogRef = useDialogFocus(onClose);

  return (
    <div className="quiz-modal-backdrop" role="presentation" onClick={onClose}>
      <section
        ref={dialogRef}
        tabIndex={-1}
        className="quiz-modal quiz-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Quiz from notes"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="quiz-modal-head">
          <div>
            <span className="quiz-section-label">Quiz from notes</span>
            <h2>Paste Markdown or bulleted questions</h2>
          </div>
          <button
            type="button"
            className="quiz-icon-btn"
            onClick={onClose}
            aria-label="Close notes importer"
            title="Close (Esc)"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="quiz-notes-toolbar">
          <div className="quiz-seg" role="group" aria-label="Import format mode">
            <button
              type="button"
              aria-pressed={targetMode === "quiz"}
              onClick={() => setTargetMode("quiz")}
            >
              Import as Quiz
            </button>
            <button
              type="button"
              aria-pressed={targetMode === "poll"}
              onClick={() => setTargetMode("poll")}
            >
              Import as Poll
            </button>
          </div>
          <button
            type="button"
            className="quiz-btn-inline"
            onClick={() => setText(SAMPLE_NOTES_MARKDOWN)}
          >
            Load example notes
          </button>
        </div>

        <p className="quiz-notes-hint">
          Use numbered lines (<code>1. Question?</code>) or <code>## Heading</code>, bulleted options (<code>- option</code>), mark correct answers with <code>- [x] Answer</code>, add <code>[multi]</code> for multi-choice polls, and <code>&gt; explanation</code> for reveal notes.
        </p>

        <textarea
          className="quiz-notes-textarea"
          rows={11}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Markdown questions input"
          spellCheck={false}
        />

        <div className="quiz-notes-summary">
          <span>
            Parsed <strong>{preview.questions.length}</strong>{" "}
            {preview.questions.length === 1 ? "question" : "questions"} · Deck title:{" "}
            <strong>{preview.title}</strong>
          </span>
        </div>

        {preview.warnings.length > 0 && (
          <div className="quiz-flag-banner is-warning" role="status">
            <div className="quiz-flag-message">
              <FlagIcon />
              <span>
                <strong>Format check ({preview.warnings.length}):</strong>{" "}
                {preview.warnings[0]}
              </span>
            </div>
            <button
              type="button"
              className="quiz-btn-inline"
              onClick={() => setText(SAMPLE_NOTES_MARKDOWN)}
            >
              Use valid example
            </button>
          </div>
        )}

        <div className="quiz-modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <div className="quiz-modal-actions-right">
            <button
              type="button"
              disabled={preview.questions.length === 0}
              onClick={() => {
                onImport(text, { mode: targetMode, replace: false });
                onClose();
              }}
            >
              Append to deck
            </button>
            <button
              type="button"
              className="quiz-btn-primary"
              disabled={preview.questions.length === 0}
              onClick={() => {
                onImport(text, { mode: targetMode, replace: true });
                onClose();
              }}
            >
              Replace deck ({preview.questions.length})
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function QuizArena({
  remoteDoc = null,
  localDoc = null,
  remote = false,
  remoteUser = null,
  code = "",
  id = "local",
  peers = null,
  hostControls = true,
  connected = true,
  initialArena = "open",
  initialDemo = "",
  onInvite = null,
}) {
  const ownedDocRef = useRef(null);
  if (!remoteDoc && !localDoc && !ownedDocRef.current) {
    ownedDocRef.current = new Y.Doc();
  }
  const activeDoc = remoteDoc || localDoc || ownedDocRef.current;

  // Destroy fallback Y.Doc only if QuizArena created it itself
  useEffect(() => {
    return () => {
      if (ownedDocRef.current) {
        ownedDocRef.current.destroy();
        ownedDocRef.current = null;
      }
    };
  }, []);

  const room = useMemo(() => createQuizRoom(activeDoc), [activeDoc]);
  const selfPeer = remote ? remoteUser || peers?.get(id) : null;
  const canonicalSelfId = remote
    ? canonicalParticipantId(selfPeer, id)
    : id || "local";
  const selfName = remote ? selfPeer?.name || "Player" : "You";

  const initialPackId =
    initialArena === "islands" ? "team-retro" : "science-trivia";

  const [snapshot, setSnapshot] = useState(() => {
    if (remote && !hostControls) {
      return room.getSnapshot();
    }
    const snap = room.ensureInitialized({
      packId: initialPackId,
      roomCode: code || undefined,
      host: { id: canonicalSelfId, name: selfName },
      seedDemo: !remote,
    });
    if (!remote && initialDemo === "results" && snap.meta.phase === "lobby") {
      room.startQuestion(0);
      room.simulateDemoVotes();
      return room.getSnapshot();
    }
    return snap;
  });

  const [viewMode, setViewMode] = useState(hostControls ? "host" : "participant");
  const [activePersonaId, setActivePersonaId] = useState(canonicalSelfId);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editorOpen, setEditorOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [voteFeedback, setVoteFeedback] = useState("");
  const copyTimerRef = useRef(null);
  const mountedRef = useRef(true);
  const autoLockedRef = useRef("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Subscribe cleanly to Yjs doc updates; only host initializes remote doc
  useEffect(() => {
    if (!remote || hostControls) {
      setSnapshot(
        room.ensureInitialized({
          packId: initialPackId,
          roomCode: code || undefined,
          host: { id: canonicalSelfId, name: selfName },
          seedDemo: !remote,
        })
      );
    } else {
      setSnapshot(room.getSnapshot());
    }
    return room.subscribe((next) => setSnapshot(next));
  }, [room, initialPackId, code, canonicalSelfId, selfName, remote, hostControls]);

  // Register only our own canonical identity in remote rooms, and update hostId once on host failover
  useEffect(() => {
    if (!remote || !connected) return;
    room.addParticipant({
      id: canonicalSelfId,
      name: selfName,
      role: hostControls ? "host" : "participant",
      isDemo: false,
    });
    if (hostControls && snapshot.meta.initialized && snapshot.meta.hostId !== canonicalSelfId) {
      room.setHostId(canonicalSelfId);
    }
  }, [
    remote,
    connected,
    room,
    canonicalSelfId,
    selfName,
    hostControls,
    snapshot.meta.initialized,
    snapshot.meta.hostId,
  ]);

  // Keep viewMode aligned if remote hostControls changes
  useEffect(() => {
    if (remote && !hostControls && viewMode === "host") {
      setViewMode("participant");
    }
  }, [remote, hostControls, viewMode]);

  // Keep activePersonaId valid if participants change
  useEffect(() => {
    if (remote) {
      setActivePersonaId(canonicalSelfId);
    } else if (!snapshot.participants.some((p) => p.id === activePersonaId)) {
      setActivePersonaId(snapshot.participants[0]?.id || canonicalSelfId);
    }
  }, [remote, canonicalSelfId, snapshot.participants, activePersonaId]);

  // Timer tick interval (only active when phase === "active" and timed)
  useEffect(() => {
    if (snapshot.meta.phase !== "active" || snapshot.meta.timerSeconds <= 0) {
      return undefined;
    }
    setNowMs(Date.now());
    const interval = setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      const rem = computeRemainingSeconds(snapshot.meta, t);
      const lockToken = `${snapshot.meta.roundSeq}:${snapshot.meta.currentIndex}:${snapshot.meta.questionStartedAt}`;
      if (rem === 0 && hostControls && autoLockedRef.current !== lockToken) {
        autoLockedRef.current = lockToken;
        room.lockVoting(t);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [
    snapshot.meta.phase,
    snapshot.meta.timerSeconds,
    snapshot.meta.roundSeq,
    snapshot.meta.currentIndex,
    snapshot.meta.questionStartedAt,
    hostControls,
    room,
  ]);

  // Clean up clipboard feedback timer
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const effectiveParticipantId = remote ? canonicalSelfId : activePersonaId;
  const currentQuestion = snapshot.currentQuestion;
  const { meta, questions, participants, tally, leaderboard, issues } = snapshot;
  const isHostView = hostControls && viewMode === "host";
  const remainingSeconds = computeRemainingSeconds(meta, nowMs);
  const timerProgressPct =
    meta.timerSeconds > 0 && remainingSeconds !== null
      ? Math.max(0, Math.min(100, (remainingSeconds / meta.timerSeconds) * 100))
      : 100;

  const myResponse = useMemo(() => {
    if (!currentQuestion) return null;
    return (
      snapshot.responses.find(
        (r) =>
          r.questionId === currentQuestion.id &&
          r.participantId === effectiveParticipantId
      ) || null
    );
  }, [snapshot.responses, currentQuestion, effectiveParticipantId]);

  const mySelected = myResponse?.optionIndices || [];
  const isMultiChoice =
    meta.mode === "poll" &&
    Boolean(currentQuestion?.multiSelect || meta.allowMultiChoice);

  const castVote = (optionIndex) => {
    if (!currentQuestion || meta.phase !== "active" || !connected) return;
    let nextIndices;
    if (isMultiChoice) {
      const exists = mySelected.includes(optionIndex);
      nextIndices = exists
        ? mySelected.filter((i) => i !== optionIndex)
        : [...mySelected, optionIndex].sort((a, b) => a - b);
      if (nextIndices.length === 0) {
        setVoteFeedback("Keep at least one choice selected, or pick another option.");
        return;
      }
    } else {
      nextIndices = [optionIndex];
    }
    const person = participants.find((p) => p.id === effectiveParticipantId);
    const res = room.submitVote({
      participantId: effectiveParticipantId,
      participantName: person?.name || "You",
      questionId: currentQuestion.id,
      optionIndices: nextIndices,
    });
    if (res.ok) {
      setVoteFeedback(
        res.updated
          ? "Selection updated."
          : res.changed
          ? "Response recorded."
          : "Already selected."
      );
    }
  };

  // Keyboard shortcuts (1-6) in Participant View when active
  useEffect(() => {
    if (isHostView || meta.phase !== "active" || !connected || editorOpen || notesOpen) return undefined;
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const num = Number(e.key);
      if (
        Number.isInteger(num) &&
        num >= 1 &&
        currentQuestion &&
        num <= currentQuestion.options.length
      ) {
        e.preventDefault();
        castVote(num - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleCopyCode = async () => {
    const roomCode = code || meta.roomCode;
    try {
      await navigator.clipboard?.writeText(roomCode);
    } catch {
      // Fallback noop if clipboard restricted
    }
    if (!mountedRef.current) return;
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setCopied(false);
    }, 1800);
  };

  const handleFixIssue = (type, payload) => {
    if (type === "load_pack") {
      room.loadPack(payload?.packId || "science-trivia");
    } else if (type === "auto_mark_correct") {
      room.autoMarkMissingCorrectAnswers();
    } else if (type === "switch_to_poll") {
      room.setMode("poll");
    }
  };

  const phaseLabel =
    meta.phase === "lobby"
      ? "Lobby open"
      : meta.phase === "active"
      ? "Voting open"
      : meta.phase === "locked"
      ? "Voting locked"
      : meta.phase === "revealed"
      ? meta.mode === "quiz"
        ? "Answer revealed"
        : "Results shown"
      : meta.mode === "quiz"
      ? "Leaderboard"
      : "Poll summary";

  const isLastQuestion =
    questions.length > 0 && meta.currentIndex >= questions.length - 1;

  const myLeaderboardRow = leaderboard.find((r) => r.id === effectiveParticipantId);
  const myChoiceCorrect =
    meta.mode === "quiz" &&
    snapshot.currentRevealed &&
    currentQuestion &&
    mySelected.length === 1 &&
    mySelected[0] === currentQuestion.correctIndex;

  return (
    <div className="quiz-workspace" data-quiz-phase={meta.phase} data-quiz-mode={meta.mode}>
      {/* Persistent Top Control Bar (Stable, Zero-Jump) */}
      <header className="quiz-topbar">
        <div className="quiz-topbar-left">
          <div className="quiz-seg" role="group" aria-label="Room mode">
            <button
              type="button"
              aria-pressed={meta.mode === "quiz"}
              disabled={!hostControls || !connected}
              onClick={() => room.setMode("quiz")}
            >
              Quiz Mode
            </button>
            <button
              type="button"
              aria-pressed={meta.mode === "poll"}
              disabled={!hostControls || !connected}
              onClick={() => room.setMode("poll")}
            >
              Live Poll
            </button>
          </div>

          {hostControls && (
            <>
              <label className="quiz-select-wrap">
                <span className="sr-only">Sample pack</span>
                <select
                  aria-label="Sample pack"
                  value={QUIZ_PACKS.some((p) => p.id === meta.packId) ? meta.packId : "custom"}
                  disabled={!connected}
                  onChange={(e) => {
                    if (e.target.value !== "custom") room.loadPack(e.target.value);
                  }}
                >
                  {QUIZ_PACKS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.mode === "quiz" ? "Quiz" : "Poll"})
                    </option>
                  ))}
                  {!QUIZ_PACKS.some((p) => p.id === meta.packId) && (
                    <option value="custom">Custom: {meta.packTitle}</option>
                  )}
                </select>
              </label>

              <button
                type="button"
                className="quiz-tool-btn"
                disabled={!connected}
                onClick={() => setEditorOpen(true)}
              >
                Edit Deck
              </button>
              <button
                type="button"
                className="quiz-tool-btn"
                disabled={!connected}
                onClick={() => setNotesOpen(true)}
              >
                Quiz from Notes
              </button>
            </>
          )}
        </div>

        <div className="quiz-topbar-right">
          {hostControls && (
            <div className="quiz-seg" role="group" aria-label="Perspective view">
              <button
                type="button"
                aria-pressed={viewMode === "host"}
                onClick={() => setViewMode("host")}
              >
                Host View
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "participant"}
                onClick={() => {
                  setViewMode("participant");
                  setVoteFeedback("");
                }}
              >
                Participant View
              </button>
            </div>
          )}

          <button
            type="button"
            className={`quiz-code-pill ${copied ? "is-copied" : ""}`}
            onClick={handleCopyCode}
            title="Copy room code"
          >
            <span className="quiz-code-label">Room</span>
            <code>{code || meta.roomCode}</code>
            <span className="quiz-code-action" aria-live="polite">
              {copied ? "Copied" : "Copy"}
            </span>
          </button>

          {onInvite && (
            <button type="button" className="quiz-tool-btn" onClick={onInvite}>
              Invite
            </button>
          )}
        </div>
      </header>

      {/* Host Stage Control Strip */}
      {hostControls && (
        <div className="quiz-host-strip" role="toolbar" aria-label="Host controls">
          <div className="quiz-host-strip-group">
            <button
              type="button"
              aria-pressed={meta.phase === "lobby"}
              disabled={!connected}
              onClick={() => room.openLobby()}
            >
              Open Lobby
            </button>
            <button
              type="button"
              className="quiz-btn-primary quiz-advance-btn"
              disabled={!connected || questions.length === 0}
              onClick={() => {
                if (meta.phase === "lobby") room.startQuestion(meta.currentIndex);
                else room.nextQuestion();
              }}
            >
              {meta.phase === "lobby"
                ? `Start Q${meta.currentIndex + 1}`
                : isLastQuestion
                ? meta.mode === "quiz"
                  ? "Show Leaderboard"
                  : "Show Summary"
                : "Next Question"}
            </button>
            {meta.phase === "locked" ? (
              <button
                type="button"
                className="quiz-lock-btn"
                disabled={!connected}
                onClick={() => room.reopenVoting()}
              >
                Open Voting
              </button>
            ) : (
              <button
                type="button"
                className="quiz-lock-btn"
                disabled={!connected || meta.phase !== "active"}
                onClick={() => room.lockVoting()}
              >
                {meta.mode === "poll" ? "Close Voting" : "Lock Voting"}
              </button>
            )}
            <button
              type="button"
              className="quiz-reveal-btn"
              disabled={
                !connected ||
                (meta.phase !== "active" && meta.phase !== "locked")
              }
              onClick={() => room.revealAnswer()}
            >
              {meta.mode === "quiz" ? "Reveal Answer" : "Show Results"}
            </button>
            <button
              type="button"
              aria-pressed={meta.phase === "leaderboard"}
              disabled={!connected || questions.length === 0}
              onClick={() => room.showLeaderboard()}
            >
              {meta.mode === "quiz" ? "Show Leaderboard" : "Session Summary"}
            </button>
            <button
              type="button"
              disabled={!connected}
              onClick={() => {
                room.resetSession();
                setVoteFeedback("");
              }}
            >
              Reset Session
            </button>
          </div>

          <div className="quiz-host-strip-group quiz-host-strip-right">
            <label className="quiz-timer-select">
              <span>Timer</span>
              <select
                aria-label="Question timer"
                value={meta.timerSeconds}
                disabled={!connected}
                onChange={(e) => room.setTimerSeconds(Number(e.target.value))}
              >
                <option value={0}>Off</option>
                <option value={15}>15s</option>
                <option value={20}>20s</option>
                <option value={30}>30s</option>
                <option value={45}>45s</option>
              </select>
            </label>

            {meta.mode === "poll" && (
              <label className="quiz-multi-toggle">
                <input
                  type="checkbox"
                  checked={meta.allowMultiChoice}
                  disabled={!connected}
                  onChange={(e) => room.setAllowMultiChoice(e.target.checked)}
                />
                Multi-choice
              </label>
            )}

            {!remote && (
              <button
                type="button"
                className="quiz-btn-demo"
                disabled={questions.length === 0 || (meta.phase !== "lobby" && meta.phase !== "active")}
                onClick={() => room.simulateDemoVotes()}
              >
                Demo: Simulate Votes
              </button>
            )}
          </div>
        </div>
      )}

      {/* Actionable Flagged Issues */}
      {issues.length > 0 && (
        <div className="quiz-issues-stack">
          {issues.map((issue) => (
            <div
              key={issue.id}
              className={`quiz-flag-banner is-${issue.severity}`}
              role="alert"
            >
              <span className="quiz-flag-message">
                <FlagIcon />
                <span>{issue.message}</span>
              </span>
              <div className="quiz-flag-actions">
                {hostControls && issue.actionLabel && (
                  <button
                    type="button"
                    className="quiz-btn-inline"
                    onClick={() => handleFixIssue(issue.actionType, issue.payload)}
                  >
                    {issue.actionLabel}
                  </button>
                )}
                {hostControls && issue.secondaryLabel && (
                  <button
                    type="button"
                    className="quiz-btn-inline"
                    onClick={() => handleFixIssue(issue.secondaryType)}
                  >
                    {issue.secondaryLabel}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Content Grid */}
      <div className="quiz-grid">
        <main className="quiz-stage">
          {/* Question Stepper + Timer Header */}
          {questions.length > 0 && (
            <div className="quiz-stepper-bar">
              <div className="quiz-step-pills" role="tablist" aria-label="Questions">
                {questions.map((q, idx) => {
                  const isCurrent = idx === meta.currentIndex && meta.phase !== "leaderboard";
                  const isRevealed = snapshot.revealedIds.has(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      role="tab"
                      aria-selected={isCurrent}
                      className={`quiz-step-pill ${isCurrent ? "is-current" : ""} ${
                        isRevealed ? "is-revealed" : ""
                      }`}
                      disabled={!hostControls || !connected}
                      onClick={() => room.startQuestion(idx)}
                      title={`Question ${idx + 1}: ${q.prompt}`}
                    >
                      Q{idx + 1}
                    </button>
                  );
                })}
              </div>

              <div className="quiz-stage-badges">
                <span className={`quiz-phase-badge phase-${meta.phase}`}>
                  {phaseLabel}
                </span>
                {meta.timerSeconds > 0 &&
                  (meta.phase === "active" || meta.phase === "locked" || meta.phase === "revealed") && (
                    <span
                      className={`quiz-timer-readout ${
                        remainingSeconds !== null && remainingSeconds <= 5 && meta.phase === "active"
                          ? "is-urgent"
                          : ""
                      }`}
                      aria-live="off"
                    >
                      {String(remainingSeconds ?? 0).padStart(2, "0")}s
                    </span>
                  )}
              </div>
            </div>
          )}

          {/* Stays mounted through locked/revealed so the question card never jumps up when voting stops. */}
          {meta.timerSeconds > 0 &&
            (meta.phase === "active" || meta.phase === "locked" || meta.phase === "revealed") && (
            <div
              className="quiz-timer-bar"
              aria-hidden="true"
              data-timer-state={meta.phase === "active" ? "running" : "stopped"}
            >
              <div
                className={`quiz-timer-fill ${
                  meta.phase === "active" && remainingSeconds !== null && remainingSeconds <= 5
                    ? "is-urgent"
                    : ""
                }`}
                style={{ width: `${timerProgressPct}%` }}
              />
            </div>
          )}

          {/* STAGE VIEW 1: LOBBY */}
          {meta.phase === "lobby" && (
            <section className="quiz-card quiz-lobby-card" aria-label="Room lobby">
              <div className="quiz-lobby-head">
                <div>
                  <span className="quiz-section-label">
                    {meta.mode === "quiz" ? "Multiplayer Quiz Room" : "Live Audience Poll Room"} ·{" "}
                    {remote ? "PureServer Yjs Live Sync" : "Offline Single-Device Demo"}
                  </span>
                  <h1>{meta.packTitle}</h1>
                </div>
                <div className="quiz-lobby-code-box">
                  <span>Room code</span>
                  <strong>{code || meta.roomCode}</strong>
                </div>
              </div>

              <p className="quiz-lobby-desc">
                {meta.mode === "quiz"
                  ? `${questions.length} multiple-choice questions · ${
                      meta.timerSeconds > 0 ? `${meta.timerSeconds}s timer per question` : "Untimed"
                    } · Live leaderboard & answer reveals.`
                  : `${questions.length} live poll prompts · Instant results bar chart · Open/close voting on demand.`}
              </p>

              <div className="quiz-lobby-actions">
                {hostControls ? (
                  <>
                    <button
                      type="button"
                      className="quiz-btn-primary quiz-btn-lg"
                      disabled={questions.length === 0 || !connected}
                      onClick={() => room.startQuestion(0)}
                    >
                      Start Question 1
                    </button>
                    {!remote && (
                      <button
                        type="button"
                        className="quiz-btn-demo quiz-btn-lg"
                        disabled={questions.length === 0}
                        onClick={() => room.simulateDemoVotes()}
                      >
                        Start &amp; Simulate Live Votes
                      </button>
                    )}
                    <button
                      type="button"
                      className="quiz-btn-lg"
                      onClick={() => setNotesOpen(true)}
                    >
                      Quiz from Notes
                    </button>
                  </>
                ) : (
                  <p className="quiz-wait-note" role="status">
                    You are in the lobby. Waiting for the host to start Question 1…
                  </p>
                )}
              </div>

              {questions.length > 0 && (
                <div className="quiz-deck-preview">
                  <span className="quiz-section-label">Deck overview</span>
                  <ol>
                    {questions.map((q, i) => (
                      <li key={q.id}>
                        <span className="quiz-step-num">Q{i + 1}</span>
                        <span className="quiz-deck-prompt">{q.prompt}</span>
                        <span className="quiz-deck-meta">
                          {q.options.length} choices
                          {meta.mode === "poll" && q.multiSelect ? " · Multi" : ""}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </section>
          )}

          {/* STAGE VIEW 2: LEADERBOARD / SUMMARY */}
          {meta.phase === "leaderboard" && (
            <section
              className="quiz-card quiz-leaderboard-card"
              aria-label={meta.mode === "quiz" ? "Live leaderboard" : "Poll session summary"}
            >
              <div className="quiz-card-kicker">
                <span className="quiz-section-label">
                  {meta.mode === "quiz" ? "Live leaderboard" : "Session summary"}
                </span>
                <span>
                  {snapshot.revealedIds.size} of {questions.length}{" "}
                  {meta.mode === "quiz" ? "questions scored" : "polls recorded"}
                </span>
              </div>
              <h2>
                {meta.mode === "quiz"
                  ? `${meta.packTitle} — Standings`
                  : `${meta.packTitle} — All Results`}
              </h2>

              {meta.mode === "quiz" ? (
                <>
                  {snapshot.revealedIds.size === 0 && (
                    <div className="quiz-flag-banner is-warning">
                      <span className="quiz-flag-message">
                        <FlagIcon />
                        <span>
                          No questions have been revealed yet, so scores are still at 0.
                        </span>
                      </span>
                      {hostControls && questions.length > 0 && (
                        <button
                          type="button"
                          className="quiz-btn-inline"
                          onClick={() => room.startQuestion(meta.currentIndex)}
                        >
                          Go to Q{meta.currentIndex + 1}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="quiz-table-wrap">
                    <table className="quiz-leaderboard-table">
                      <thead>
                        <tr>
                          <th>Rank</th>
                          <th>Participant</th>
                          <th className="num">Score</th>
                          <th className="num">Correct</th>
                          <th className="num quiz-col-optional">Streak</th>
                          <th className="num quiz-col-optional">Avg time</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leaderboard.map((row) => (
                          <tr
                            key={row.id}
                            className={
                              row.id === effectiveParticipantId ? "is-self" : ""
                            }
                          >
                            <td className="num quiz-rank-cell">
                              <span className={`quiz-rank rank-${Math.min(4, row.rank)}`}>
                                #{row.rank}
                              </span>
                            </td>
                            <td>
                              <div className="quiz-person-cell">
                                <span
                                  className="quiz-avatar"
                                  style={{ background: row.avatarColor }}
                                >
                                  {row.name.slice(0, 1).toUpperCase()}
                                </span>
                                <strong>{row.name}</strong>
                                {row.id === effectiveParticipantId && (
                                  <span className="quiz-role-tag">You</span>
                                )}
                                {row.isDemo && (
                                  <span className="quiz-role-tag is-demo">Demo</span>
                                )}
                              </div>
                            </td>
                            <td className="num quiz-score-cell">{row.score}</td>
                            <td className="num">
                              {row.correctCount}/{row.scoredQuestionCount}
                            </td>
                            <td className="num quiz-col-optional">{row.bestStreak}</td>
                            <td className="num quiz-col-optional">
                              {row.avgResponseMs !== null
                                ? `${(row.avgResponseMs / 1000).toFixed(1)}s`
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="quiz-poll-summary-list">
                  {questions.map((q, idx) => {
                    const qTally = computeTally({
                      question: q,
                      participants,
                      responses: snapshot.responses,
                      mode: "poll",
                      revealed: true,
                      allowMultiChoice: meta.allowMultiChoice,
                    });
                    return (
                      <div key={q.id} className="quiz-poll-summary-item">
                        <h3>
                          <span className="quiz-step-num">Q{idx + 1}</span> {q.prompt}
                        </h3>
                        <ResultsChart
                          tally={qTally}
                          mode="poll"
                          revealed={true}
                          showEmptyFix={false}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* STAGE VIEW 3: ACTIVE / LOCKED / REVEALED QUESTION */}
          {(meta.phase === "active" ||
            meta.phase === "locked" ||
            meta.phase === "revealed") &&
            currentQuestion && (
              <section className="quiz-card quiz-question-card" aria-label="Current question">
                {/* Offline Demo Persona Bar in Participant View */}
                {!isHostView && !remote && (
                  <div className="quiz-persona-bar">
                    <span className="quiz-section-label">Answering as</span>
                    <div className="quiz-persona-pills">
                      {participants.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          aria-pressed={p.id === effectiveParticipantId}
                          onClick={() => {
                            setActivePersonaId(p.id);
                            setVoteFeedback("");
                          }}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="quiz-card-kicker">
                  <span className="quiz-section-label">
                    Question {meta.currentIndex + 1} of {questions.length} ·{" "}
                    {meta.mode === "quiz"
                      ? `${currentQuestion.points} pts`
                      : isMultiChoice
                      ? "Multi-choice poll"
                      : "Single-choice poll"}
                  </span>
                  {!isHostView && meta.mode === "quiz" && myLeaderboardRow && (
                    <span className="quiz-my-score">
                      Your score: <strong>{myLeaderboardRow.score}</strong> pts
                    </span>
                  )}
                </div>

                <h2 className="quiz-question-prompt">{currentQuestion.prompt}</h2>

                {isHostView ? (
                  <>
                    <ResultsChart
                      tally={tally}
                      mode={meta.mode}
                      revealed={snapshot.currentRevealed}
                      showEmptyFix={!remote && meta.phase === "active"}
                      onSimulate={() => room.simulateDemoVotes()}
                    />
                    {snapshot.currentRevealed && currentQuestion.explanation && (
                      <div className="quiz-explanation">
                        <span className="quiz-section-label">Explanation</span>
                        <p>{currentQuestion.explanation}</p>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {/* Participant Answer Cards */}
                    <div
                      className="quiz-answer-grid"
                      role={isMultiChoice ? "group" : "radiogroup"}
                      aria-label="Answer choices"
                    >
                      {currentQuestion.options.map((optText, idx) => {
                        const selected = mySelected.includes(idx);
                        const showCorrect =
                          meta.mode === "quiz" &&
                          snapshot.currentRevealed &&
                          currentQuestion.correctIndex === idx;
                        const showWrong =
                          meta.mode === "quiz" &&
                          snapshot.currentRevealed &&
                          selected &&
                          currentQuestion.correctIndex !== idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={`quiz-answer-option ${
                              selected ? "is-selected" : ""
                            } ${showCorrect ? "is-correct" : ""} ${
                              showWrong ? "is-wrong" : ""
                            }`}
                            aria-pressed={selected}
                            disabled={meta.phase !== "active" || !connected}
                            onClick={() => castVote(idx)}
                          >
                            <span className="quiz-option-key">
                              {OPTION_LABELS[idx] || idx + 1}
                            </span>
                            <span className="quiz-answer-text">{optText}</span>
                            <span className="quiz-answer-state">
                              {showCorrect
                                ? "Correct"
                                : showWrong
                                ? "Your pick"
                                : selected
                                ? "Selected"
                                : meta.phase === "active"
                                ? `${idx + 1}`
                                : ""}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="quiz-participant-status" role="status">
                      {meta.phase === "active" ? (
                        mySelected.length > 0 ? (
                          <span>
                            {voteFeedback || "Response recorded."} You can change your{" "}
                            {isMultiChoice ? "selections" : "choice"} until voting locks.
                          </span>
                        ) : (
                          <span>
                            Select {isMultiChoice ? "one or more options" : "an option"} (keys{" "}
                            <kbd>1</kbd>–<kbd>{currentQuestion.options.length}</kbd>).
                          </span>
                        )
                      ) : meta.phase === "locked" ? (
                        <span>
                          Voting is locked.{" "}
                          {mySelected.length > 0
                            ? "Your response is in — waiting for reveal."
                            : "No response submitted for this question."}
                        </span>
                      ) : meta.mode === "quiz" ? (
                        <span className={myChoiceCorrect ? "is-correct-text" : ""}>
                          {mySelected.length === 0
                            ? "Answer revealed — you did not submit a response."
                            : myChoiceCorrect
                            ? `Correct! Total score: ${myLeaderboardRow?.score ?? 0} pts.`
                            : `Incorrect. Correct answer: ${
                                OPTION_LABELS[currentQuestion.correctIndex] || ""
                              }.`}
                        </span>
                      ) : (
                        <span>Poll results are live below.</span>
                      )}
                    </div>

                    {snapshot.currentRevealed && currentQuestion.explanation && (
                      <div className="quiz-explanation">
                        <span className="quiz-section-label">Explanation</span>
                        <p>{currentQuestion.explanation}</p>
                      </div>
                    )}

                    {(snapshot.currentRevealed || meta.mode === "poll") && (
                      <ResultsChart
                        tally={tally}
                        mode={meta.mode}
                        revealed={snapshot.currentRevealed}
                        showEmptyFix={false}
                      />
                    )}
                  </>
                )}
              </section>
            )}
        </main>

        {/* Right Sidebar: Live Response Tally & Participant Roster */}
        <aside className="quiz-sidebar" aria-label="Live participant tally and roster">
          <section className="quiz-side-card">
            <div className="quiz-side-head">
              <span className="quiz-section-label">Live response tally</span>
              <span className="quiz-sync-tag">
                {remote ? "Live Yjs" : "Local Yjs"}
              </span>
            </div>
            <div className="quiz-tally-figure">
              <strong>
                {tally.respondentCount} / {tally.participantCount}
              </strong>
              <span>responded ({tally.responseRate}%)</span>
            </div>
            <div className="quiz-tally-track" aria-hidden="true">
              <div
                className="quiz-tally-fill"
                style={{ width: `${tally.responseRate}%` }}
              />
            </div>
          </section>

          <section className="quiz-side-card quiz-roster-card">
            <div className="quiz-side-head">
              <span className="quiz-section-label">
                Participants ({participants.length})
              </span>
              {!remote && hostControls && (
                <button
                  type="button"
                  className="quiz-btn-inline"
                  onClick={() => room.addExtraDemoParticipant()}
                >
                  + Demo guest
                </button>
              )}
            </div>

            <ol className="quiz-roster">
              {tally.participantStatus.map((p) => {
                const lb = leaderboard.find((r) => r.id === p.id);
                return (
                  <li
                    key={p.id}
                    className={`quiz-roster-row ${p.answered ? "is-answered" : ""}`}
                  >
                    <span
                      className="quiz-avatar"
                      style={{ background: p.avatarColor }}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="quiz-roster-info">
                      <span className="quiz-roster-name">
                        <strong>{p.name}</strong>
                        {p.role === "host" && <em className="quiz-role-tag">Host</em>}
                        {p.isDemo && <em className="quiz-role-tag is-demo">Demo</em>}
                      </span>
                      <small className="quiz-roster-sub">
                        {meta.phase === "lobby"
                          ? "In lobby"
                          : p.isCorrect === true
                          ? "Correct"
                          : p.isCorrect === false
                          ? "Incorrect"
                          : p.answered
                          ? "Answered"
                          : "Waiting"}
                      </small>
                    </div>
                    {meta.mode === "quiz" && (
                      <span className="quiz-roster-score">{lb?.score ?? 0}</span>
                    )}
                    <span
                      className={`quiz-status-dot ${
                        p.isCorrect === true
                          ? "dot-correct"
                          : p.isCorrect === false
                          ? "dot-wrong"
                          : p.answered
                          ? "dot-answered"
                          : "dot-waiting"
                      }`}
                      aria-hidden="true"
                    />
                  </li>
                );
              })}
            </ol>
          </section>
        </aside>
      </div>

      {/* Modals */}
      {editorOpen && (
        <DeckEditorModal
          questions={questions}
          mode={meta.mode}
          onAdd={(q) => room.addQuestion(q)}
          onUpdate={(idx, patch) => room.updateQuestion(idx, patch)}
          onDelete={(idx) => room.deleteQuestion(idx)}
          onClose={() => setEditorOpen(false)}
        />
      )}

      {notesOpen && (
        <NotesImportModal
          mode={meta.mode}
          onImport={(text, opts) => room.importQuestionsFromMarkdown(text, opts)}
          onClose={() => setNotesOpen(false)}
        />
      )}
    </div>
  );
}
