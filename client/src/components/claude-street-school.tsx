import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { STREET_COURSES, type StreetCourse, type StreetLesson } from "@shared/claude-street-school";
import { ListenButton } from "@/components/listen-button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckCircle2, ChevronRight, ExternalLink, GraduationCap, Play, Pause, Target } from "lucide-react";

// VEDD Initiative — Claude Academy Street School (Dec 26, 2026).
// Animated incident explainer (4 scenes, auto-advance) + G-voice narration
// (server-generated/cached, requireRecordedVoice — never robotic) + street
// breakdown + mainly-needed-to-pass box + check + 8-question practice quiz.
// Progress in localStorage; official badge earned on Claude Academy.
const KEY = "vedd-street-school-progress-v1";
function loadDone(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

function Explainer({ lesson }: { lesson: StreetLesson }) {
  const scenes = [
    { label: "The incident", text: lesson.incident, icon: "🎬" },
    { label: "The example", text: lesson.example, icon: "👀" },
    { label: "The reason", text: lesson.reason, icon: "🧠" },
    { label: "Mainly needed to pass", text: lesson.pass.join(" · "), icon: "🎯" },
  ];
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => { setI(0); setPlaying(true); }, [lesson.id]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setI(v => (v + 1) % scenes.length), 3600);
    return () => clearInterval(t);
  }, [playing, scenes.length]);
  const s = scenes[i];
  return (
    <div className="rounded-2xl bg-black/50 border border-amber-400/30 p-4 overflow-hidden" data-testid="street-explainer">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11px] font-bold tracking-widest text-amber-300">ANIMATED EXPLAINER</span>
        <button onClick={() => setPlaying(p => !p)} className="text-amber-200" aria-label={playing ? "Pause explainer" : "Play explainer"}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={i} initial={{ opacity: 0, x: 40, scale: .97 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: .45 }} className="min-h-[92px]">
          <div className="text-3xl mb-1">{s.icon}</div>
          <div className="text-xs font-bold text-amber-200">{s.label}</div>
          <p className="text-sm text-white/85 leading-relaxed mt-1">{s.text}</p>
        </motion.div>
      </AnimatePresence>
      <div className="flex gap-1.5 mt-3">
        {scenes.map((_, d) => (
          <button key={d} onClick={() => setI(d)} aria-label={`Scene ${d + 1}`}
            className={`h-1.5 flex-1 rounded-full ${d === i ? "bg-amber-400" : "bg-white/15"}`} />
        ))}
      </div>
    </div>
  );
}

function Check({ lesson }: { lesson: StreetLesson }) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [lesson.id]);
  const c = lesson.check;
  return (
    <div className="rounded-2xl bg-white/5 border border-white/10 p-4">
      <div className="text-xs font-bold text-amber-200 mb-2">CHECK YOURSELF</div>
      <p className="text-sm font-semibold mb-2">{c.q}</p>
      <div className="space-y-2">
        {c.options.map((o, i) => (
          <button key={i} onClick={() => setPicked(i)}
            className={`w-full text-left text-sm rounded-xl px-3 py-2 border ${picked === null ? "border-white/15 bg-black/30" : i === c.correct ? "border-green-400/60 bg-green-400/10" : i === picked ? "border-red-400/60 bg-red-400/10" : "border-white/10 bg-black/20 opacity-60"}`}>
            {o}
          </button>
        ))}
      </div>
      {picked !== null && <p className="text-xs text-white/70 mt-2">{picked === c.correct ? "✅ " : "Real talk: "}{c.why}</p>}
    </div>
  );
}

function Quiz({ course }: { course: StreetCourse }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const done = Object.keys(answers).length;
  const score = course.quiz.filter((q, i) => answers[i] === q.correct).length;
  return (
    <div className="rounded-2xl bg-black/40 border border-amber-400/25 p-4" data-testid="street-quiz">
      <div className="font-bold flex items-center gap-2"><Target className="h-4 w-4 text-amber-300" /> Practice quiz — {course.title.split("—")[0]}</div>
      <p className="text-xs text-white/60 mt-1">Original practice questions. Official badge quiz lives on Claude Academy.</p>
      <div className="space-y-4 mt-3">
        {course.quiz.map((q, qi) => (
          <div key={qi}>
            <p className="text-sm font-semibold">{qi + 1}. {q.q}</p>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {q.options.map((o, oi) => (
                <button key={oi} onClick={() => setAnswers(a => ({ ...a, [qi]: oi }))}
                  className={`text-xs rounded-full px-3 py-1.5 border ${answers[qi] === undefined ? "border-white/20" : oi === q.correct ? "border-green-400/70 bg-green-400/10" : answers[qi] === oi ? "border-red-400/70 bg-red-400/10" : "border-white/10 opacity-50"}`}>{o}</button>
              ))}
            </div>
            {answers[qi] !== undefined && <p className="text-[11px] text-white/60 mt-1">{q.why}</p>}
          </div>
        ))}
      </div>
      {done === course.quiz.length && (
        <p className="text-sm font-bold mt-3">{score}/{course.quiz.length} — {score >= 7 ? "ready for the official quiz. Go earn that badge." : "run the lessons back, then retake."}</p>
      )}
    </div>
  );
}

export function ClaudeStreetSchool() {
  const [courseId, setCourseId] = useState<StreetCourse["id"]>("claude-101");
  const course = STREET_COURSES.find(c => c.id === courseId)!;
  const [lessonId, setLessonId] = useState(course.lessons[0].id);
  const lesson = course.lessons.find(l => l.id === lessonId) || course.lessons[0];
  const [done, setDone] = useState<Record<string, boolean>>(loadDone);
  const total = STREET_COURSES.reduce((n, c) => n + c.lessons.length, 0);
  const doneCount = useMemo(() => Object.values(done).filter(Boolean).length, [done]);
  const toggle = (key: string) => setDone(d => {
    const next = { ...d, [key]: !d[key] };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const pickCourse = (id: StreetCourse["id"]) => {
    setCourseId(id);
    setLessonId(STREET_COURSES.find(c => c.id === id)!.lessons[0].id);
  };
  const key = `${course.id}:${lesson.id}`;
  return (
    <div className="space-y-4" data-testid="claude-street-school">
      <Card className="bg-black/40 border-amber-400/30">
        <CardContent className="p-4">
          <div className="flex items-center gap-2 font-black text-lg"><GraduationCap className="h-5 w-5 text-amber-300" /> Claude Academy Street School</div>
          <p className="text-xs text-white/65 mt-1 leading-relaxed">
            Claude 101 + AI Fluency, broken down street-simple (6th-grade clear) with animated explainers and G voice.
            Badges are earned free on official Claude Academy — this school gets you ready to pass.
            Progress: {doneCount}/{total} lessons.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {STREET_COURSES.map(c => (
              <button key={c.id} onClick={() => pickCourse(c.id)}
                className={`text-xs font-bold rounded-full px-3 py-2 border ${c.id === courseId ? "bg-amber-400 text-black border-amber-300" : "border-white/20 text-white/80"}`}>
                {c.title}
              </button>
            ))}
          </div>
          <p className="text-xs text-white/55 mt-2">{course.tagline}</p>
          <a href={course.officialUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-amber-200 mt-2">
            Official course + badge <ExternalLink className="h-3 w-3" />
          </a>
        </CardContent>
      </Card>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {course.lessons.map((l, i) => (
          <button key={l.id} onClick={() => setLessonId(l.id)}
            className={`shrink-0 text-left rounded-2xl border px-3 py-2 w-[150px] ${l.id === lesson.id ? "border-amber-400/70 bg-amber-400/10" : "border-white/12 bg-black/30"}`}>
            <div className="text-[10px] font-bold text-amber-200 flex items-center gap-1">
              {done[`${course.id}:${l.id}`] && <CheckCircle2 className="h-3 w-3 text-green-400" />} {i + 1} · {l.minutes} MIN
            </div>
            <div className="text-xs font-semibold leading-snug mt-0.5">{l.title}</div>
          </button>
        ))}
      </div>

      <Card className="bg-black/40 border-white/12">
        <CardContent className="p-4 space-y-4">
          <div>
            <h3 className="font-black text-base">{lesson.title}</h3>
            <Badge className="bg-amber-400/15 text-amber-200 border border-amber-400/30 mt-1">Street version · 6th-grade clear</Badge>
          </div>
          <Explainer lesson={lesson} />
          <div className="flex items-center gap-2">
            <ListenButton text={`${lesson.title}. ${lesson.street}`} requireRecordedVoice
              audioUrl={`/api/academy/street-school/${course.id}/${lesson.id}/narration`} />
            <span className="text-[11px] text-white/55">G voice reads the street breakdown</span>
          </div>
          <p className="text-sm leading-relaxed text-white/88">{lesson.street}</p>
          <div className="rounded-2xl bg-amber-400/10 border border-amber-400/35 p-4">
            <div className="text-xs font-black tracking-wide text-amber-200">🎯 MAINLY NEEDED TO KNOW TO PASS</div>
            <ul className="mt-2 space-y-1.5">
              {lesson.pass.map(p => <li key={p} className="text-sm flex gap-2"><ChevronRight className="h-4 w-4 text-amber-300 shrink-0" />{p}</li>)}
            </ul>
          </div>
          <div className="grid sm:grid-cols-3 gap-2 text-xs leading-relaxed">
            <div className="rounded-xl bg-white/5 border border-white/10 p-3"><b className="text-amber-200">Incident</b><br />{lesson.incident}</div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3"><b className="text-amber-200">Example</b><br />{lesson.example}</div>
            <div className="rounded-xl bg-white/5 border border-white/10 p-3"><b className="text-amber-200">Reason</b><br />{lesson.reason}</div>
          </div>
          <Check lesson={lesson} />
          <Button onClick={() => toggle(key)} className={done[key] ? "bg-green-500 text-black font-bold" : "bg-amber-400 text-black font-bold"}>
            {done[key] ? "✓ Lesson done — tap to undo" : "Mark lesson done"}
          </Button>
        </CardContent>
      </Card>

      <Quiz course={course} />
    </div>
  );
}
