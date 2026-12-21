import { useState } from "react";
import { Lock, Sparkles } from "lucide-react";
import {
  WORTH_SPEC, WORTH_AS_OF, WORTH_HONESTY_LINE, WORTH_LOCATIONS,
  applyLocation, fmtRange, knowledgeWorthEnabled, worthCourse,
  type WorthLocationId,
} from "@shared/knowledge-worth";

/* Knowledge Worth Card (Chris approved Dec 20, 2026).
   Every number reads from shared/worth-spec.json via @shared/knowledge-worth
   — no hard-coded prices in this UI. Ranges only, source + as-of date +
   honesty label on every card. Location toggle moves in-person/private
   fields ONLY; virtual seats price the same everywhere. Teach-it numbers
   stay locked until the course is completed (completion is the gate,
   not payment). Devotional is $0 — included, not for sale.
   Kill switch: KNOWLEDGE_WORTH_ENABLED in shared/knowledge-worth.ts,
   or localStorage "vedd-knowledge-worth" = "off" on a device. */

function deviceKillValue(): string | null {
  try { return localStorage.getItem("vedd-knowledge-worth"); } catch { return null; }
}

export function KnowledgeWorthCard({
  courseId,
  completed = false,
  completionLabel,
}: {
  courseId: string;
  completed?: boolean;
  completionLabel?: string;
}) {
  const [loc, setLoc] = useState<WorthLocationId>("tulsa");
  const course = worthCourse(courseId);
  if (!course || !knowledgeWorthEnabled(deviceKillValue())) return null;

  const isDevotional = course.id === "devotional-stewardship";
  const teach = course.teach_it;
  const sources = course.evidence
    .map((id) => WORTH_SPEC.sources[id])
    .filter(Boolean);
  const locNote = WORTH_LOCATIONS.find((l) => l.id === loc)?.note;

  return (
    <section
      data-testid={`knowledge-worth-${course.id}`}
      className="rounded-3xl border border-amber-400/25 bg-white/[0.03] p-5 text-left"
    >
      <div className="flex items-center gap-2 mb-1">
        <Sparkles className="h-5 w-5 text-amber-300 shrink-0" />
        <h3 className="font-bold text-white">What this knowledge sells for out there</h3>
      </div>
      <p className="text-xs font-semibold text-amber-200 mb-3">{course.name}</p>

      {isDevotional ? (
        <p className="text-sm text-white/75 leading-relaxed">
          <span className="font-black text-amber-200">$0 — included, not for sale.</span>{" "}
          The devotional is never priced as a product and counts $0 in every total,
          on purpose. Scripture backs the principle, never a profit promise.
        </p>
      ) : (
        <>
          <p className="text-sm text-white/75 leading-relaxed">
            Courses like this sell for{" "}
            <strong className="text-white">{fmtRange(course.self_paced_worth)} self-paced</strong>.
            Live, a seat runs{" "}
            <strong className="text-white">{fmtRange(course.virtual_seminar_seat)} virtual</strong>{" "}
            (same price everywhere) /{" "}
            <strong className="text-white">
              {fmtRange(applyLocation(course.in_person_seat_tulsa, loc))} in-person
              {loc === "nyc" ? " (NYC / high-demand)" : " (Tulsa base)"}
            </strong>.
            One-on-one coaching on this runs{" "}
            <strong className="text-white">{fmtRange(course.one_on_one_hour)}/hr</strong>{" "}
            ({fmtRange(course.one_on_one_package_4_sessions)} for 4 sessions).
            Inside VEDD: included with your plan or earned with tokens
            (500 = Premium week, 2,000 = Premium month; tokens have no cash value).
          </p>
          <p className="text-xs text-white/60 mt-2">
            Demand: {course.demand_tier}. Highest paid demand is remote/national for
            AI skills; NYC in-person seats price 1.5-2x Tulsa.
          </p>

          {/* Location toggle — in-person/private only, virtual never moves */}
          <div className="flex flex-wrap gap-2 mt-4" role="group" aria-label="Location pricing">
            {WORTH_LOCATIONS.map((l) => (
              <button
                key={l.id}
                onClick={() => setLoc(l.id)}
                aria-pressed={loc === l.id}
                data-testid={`worth-loc-${l.id}`}
                className={`rounded-full px-3 py-1.5 text-xs font-bold border ${
                  loc === l.id
                    ? "bg-amber-400 text-black border-amber-400"
                    : "bg-white/5 text-white/70 border-white/15"
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-white/50 mt-1.5">{locNote}</p>

          {/* Teach-it unlock — gated on completion, not payment */}
          <div className="rounded-2xl bg-black/30 border border-white/10 p-4 mt-4">
            {completed && teach.virtual_session_seat ? (
              <>
                <p className="font-bold text-amber-200 text-sm mb-1">
                  You finished it. Now you can teach it.
                </p>
                <p className="text-sm text-white/75 leading-relaxed">
                  People charge {fmtRange(teach.virtual_session_seat)} a seat to teach
                  this live virtual.
                  {teach.example_gross_10_to_20_seats &&
                    ` A 10-20 seat room grosses ${fmtRange(teach.example_gross_10_to_20_seats)} before costs — if you fill it.`}
                  {teach.private_team_virtual &&
                    ` Private team sessions on this topic run ${fmtRange(applyLocation(teach.private_team_virtual, loc))}${loc === "nyc" ? " (NYC / high-demand)" : ""}.`}
                  {teach.clinic_monthly &&
                    ` A monthly clinic/group on this runs ${fmtRange(teach.clinic_monthly)}/mo.`}{" "}
                  Your room, your material, your price.
                </p>
                <p className="text-xs text-white/55 mt-2">{teach.note}</p>
              </>
            ) : (
              <p className="text-sm text-white/70 flex items-start gap-2">
                <Lock className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-white">Teach-it unlock is locked.</strong>{" "}
                  Finish this course{completionLabel ? ` (${completionLabel})` : ""} and
                  the teach-it numbers open — completion is the gate, not payment.
                  No numbers shown early, no earnings promised ever.
                </span>
              </p>
            )}
            <ul className="text-xs text-white/60 leading-relaxed mt-3 space-y-1 list-disc pl-4">
              <li>Teach in your own words with your own material — do not resell VEDD recordings, slides, or app access.</li>
              <li>Never claim VEDD, Anthropic, or any hiring platform endorses, certifies, or sponsors your session. VEDD INITIATIVE is the nonprofit sector being built — not formed, no accreditation or tax-exempt claim.</li>
              <li>No profit, income, job, or win-rate claims, ever. Shadow/paper labeled when trading is shown.</li>
              <li>Inside VEDD, sharing follows Ambassador rules: warm people who asked, teach-first, 30% split on real sales, opt-out stops, no cold DMs.</li>
              <li>Free Anthropic workshops stay free and are never paid inventory. Charging on your own = your taxes, refunds, and local rules.</li>
            </ul>
          </div>
        </>
      )}

      <p className="text-[11px] text-white/50 leading-relaxed mt-4">
        {course.honesty_label}
      </p>
      <p className="text-[11px] text-white/50 leading-relaxed mt-1">
        Market check {WORTH_AS_OF} — comparable training prices. {WORTH_HONESTY_LINE}
      </p>
      {sources.length > 0 && (
        <p className="text-[11px] text-white/45 leading-relaxed mt-1">
          Sources:{" "}
          {sources.map((s, i) => (
            <span key={s.label}>
              {i > 0 && " · "}
              {s.url.startsWith("http") ? (
                <a href={s.url} target="_blank" rel="noreferrer" className="underline text-amber-200/80">
                  {s.label}
                </a>
              ) : (
                s.label
              )}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/* Small lesson footer strip: "part of a $X-$Y course" + honesty line. */
export function LessonWorthStrip({ courseId }: { courseId: string }) {
  const course = worthCourse(courseId);
  if (!course || !knowledgeWorthEnabled(deviceKillValue())) return null;
  if (course.id === "devotional-stewardship") {
    return (
      <p data-testid="lesson-worth-strip-devotional" className="text-[11px] text-white/50 mt-4">
        Daily Devotional — included, not for sale ($0 in every total, on purpose).
      </p>
    );
  }
  return (
    <p data-testid={`lesson-worth-strip-${course.id}`} className="text-[11px] text-white/50 leading-relaxed mt-4">
      This lesson is part of a {fmtRange(course.self_paced_worth)} self-paced course
      out there ({course.name}). Inside VEDD it is in your plan or earnable with
      tokens. Market check {WORTH_AS_OF} — {WORTH_HONESTY_LINE}
    </p>
  );
}
