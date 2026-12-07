import { useEffect, useState } from "react";
import { Hammer, GraduationCap, CheckCircle2, Circle, RotateCcw, Star, Clock } from "lucide-react";
import type { LessonPractice } from "@shared/ambassador-practice";

/**
 * LessonPractice — the "do it, then prove it" layer for lessons
 * (Dec 6, 2026, Chris's direction: lessons and trainings must tie into
 * actual actions/projects/work, and learners — ambassadors above all —
 * must TEST OUT of what they were taught so they understand it well
 * enough to teach it).
 *
 * Two parts per lesson:
 *  1. DO THE WORK — a concrete action/project with steps the learner
 *     performs for real (in the app, on paper, or out in the world),
 *     then marks done.
 *  2. TEST OUT — 3 questions drawn from the lesson itself. All 3 right
 *     on one run = tested out. Miss one: the explanation shows, review
 *     and retake.
 * Both done = the lesson is mastered (ambassadors: "Teach-ready").
 *
 * State is stored per user on this device (localStorage). Server-side
 * mastery records are a separate follow-up.
 */

interface PracticeEntry {
  steps: number[];
  actionDone: boolean;
  best: number;
  passed: boolean;
}

type PracticeRecord = Record<string, PracticeEntry>;

function storageKey(surface: string) {
  return `vedd-practice-${surface}`;
}

function readRecord(surface: string): PracticeRecord {
  try {
    const raw = localStorage.getItem(storageKey(surface));
    return raw ? (JSON.parse(raw) as PracticeRecord) : {};
  } catch {
    return {};
  }
}

function writeEntry(surface: string, key: string, entry: PracticeEntry) {
  try {
    const rec = readRecord(surface);
    rec[key] = entry;
    localStorage.setItem(storageKey(surface), JSON.stringify(rec));
  } catch {
    /* storage unavailable — practice still works for the session */
  }
}

const EMPTY: PracticeEntry = { steps: [], actionDone: false, best: 0, passed: false };

export function LessonPractice({
  surface,
  practiceKey,
  practice,
  masteredLabel,
}: {
  surface: string;
  practiceKey: string;
  practice: LessonPractice;
  masteredLabel: string;
}) {
  const [entry, setEntry] = useState<PracticeEntry>(EMPTY);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setEntry(readRecord(surface)[practiceKey] ?? EMPTY);
    setAnswers({});
    setSubmitted(false);
  }, [surface, practiceKey]);

  const update = (next: PracticeEntry) => {
    setEntry(next);
    writeEntry(surface, practiceKey, next);
  };

  const toggleStep = (i: number) => {
    const steps = entry.steps.includes(i) ? entry.steps.filter((s) => s !== i) : [...entry.steps, i];
    update({ ...entry, steps });
  };

  const score = practice.quiz.reduce((acc, q, qi) => acc + (answers[qi] === q.answer ? 1 : 0), 0);
  const allAnswered = practice.quiz.every((_, qi) => answers[qi] !== undefined);

  const submitQuiz = () => {
    setSubmitted(true);
    update({ ...entry, best: Math.max(entry.best, score), passed: entry.passed || score === practice.quiz.length });
  };

  const retake = () => {
    setAnswers({});
    setSubmitted(false);
  };

  const mastered = entry.actionDone && entry.passed;

  return (
    <div className="space-y-4 mt-6">
      {/* status chips */}
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${entry.actionDone ? "bg-green-500/15 border-green-500/40 text-green-300" : "bg-white/5 border-white/15 text-gray-400"}`}>
          <Hammer className="w-3 h-3" /> {entry.actionDone ? "Work done" : "Work not done yet"}
        </span>
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${entry.passed ? "bg-green-500/15 border-green-500/40 text-green-300" : "bg-white/5 border-white/15 text-gray-400"}`}>
          <GraduationCap className="w-3 h-3" /> {entry.passed ? "Tested out" : "Not tested out yet"}
        </span>
        {mastered && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-yellow-500/15 border-yellow-500/50 text-yellow-300">
            <Star className="w-3 h-3" /> {masteredLabel}
          </span>
        )}
      </div>

      {/* DO THE WORK */}
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 mb-1">
          <Hammer className="w-4 h-4 text-red-400" />
          <h4 className="text-sm font-bold text-white">Do the work</h4>
          <span className="inline-flex items-center gap-1 text-[11px] text-gray-500"><Clock className="w-3 h-3" /> about {practice.actionMinutes} min</span>
        </div>
        <p className="text-sm font-semibold text-gray-200 mb-3">{practice.actionTitle}</p>
        <ul className="space-y-2">
          {practice.actionSteps.map((step, i) => {
            const checked = entry.steps.includes(i);
            return (
              <li key={i}>
                <button type="button" onClick={() => toggleStep(i)} className="flex items-start gap-2 text-left w-full group">
                  {checked
                    ? <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5 text-green-400" />
                    : <Circle className="w-5 h-5 flex-shrink-0 mt-0.5 text-gray-600 group-hover:text-gray-400" />}
                  <span className={`text-sm ${checked ? "text-gray-500 line-through" : "text-gray-300"}`}>{step}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() => update({ ...entry, actionDone: !entry.actionDone })}
          className={`mt-4 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${entry.actionDone ? "bg-white/5 border border-white/15 text-gray-300 hover:bg-white/10" : "bg-red-600 hover:bg-red-700 text-white"}`}
        >
          {entry.actionDone ? "Done ✓ — tap to undo" : "I did the work"}
        </button>
      </div>

      {/* TEST OUT */}
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 mb-1">
          <GraduationCap className="w-4 h-4 text-red-400" />
          <h4 className="text-sm font-bold text-white">Test out</h4>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          3 questions from this lesson. Get all 3 right to test out — that is how you know you understand it well enough to teach it. Miss one and the answer is explained; review and try again.
        </p>
        <div className="space-y-5">
          {practice.quiz.map((q, qi) => (
            <div key={qi}>
              <p className="text-sm font-semibold text-white mb-2">{qi + 1}. {q.q}</p>
              <div className="space-y-1.5">
                {q.choices.map((choice, ci) => {
                  const selected = answers[qi] === ci;
                  const showState = submitted;
                  const isRight = ci === q.answer;
                  return (
                    <button
                      key={ci}
                      type="button"
                      disabled={submitted}
                      onClick={() => setAnswers((a) => ({ ...a, [qi]: ci }))}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm border transition-colors ${
                        showState && isRight
                          ? "border-green-500 bg-green-500/15 text-green-200"
                          : showState && selected && !isRight
                            ? "border-red-500 bg-red-500/15 text-red-200"
                            : selected
                              ? "border-red-500/70 bg-red-500/10 text-white"
                              : "border-white/10 bg-white/[0.02] text-gray-300 hover:bg-white/[0.06]"
                      }`}
                    >
                      {choice}
                    </button>
                  );
                })}
              </div>
              {submitted && (
                <p className={`text-xs mt-2 ${answers[qi] === q.answer ? "text-green-400" : "text-red-300"}`}>
                  {answers[qi] === q.answer ? "✓ " : "✗ "}{q.why}
                </p>
              )}
            </div>
          ))}
        </div>
        {!submitted ? (
          <button
            type="button"
            disabled={!allAnswered}
            onClick={submitQuiz}
            className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Check my answers
          </button>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className={`text-sm font-bold ${score === practice.quiz.length ? "text-green-300" : "text-yellow-300"}`}>
              {score === practice.quiz.length ? "✓ Tested out — 3 of 3." : `${score} of 3 — not yet.`}
            </span>
            {score !== practice.quiz.length && (
              <button type="button" onClick={retake} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 border border-white/15 text-gray-200 hover:bg-white/10">
                <RotateCcw className="w-3.5 h-3.5" /> Review and try again
              </button>
            )}
            {entry.best > 0 && !entry.passed && <span className="text-xs text-gray-500">Best so far: {entry.best} of 3</span>}
          </div>
        )}
      </div>
    </div>
  );
}
