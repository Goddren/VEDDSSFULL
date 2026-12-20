/* ─── VEDD Beginner Night seminar registration — pure core (Dec 20, 2026) ──
   Free 90-minute virtual Beginner Night. The date is NOT locked yet (a
   January date was proposed, never confirmed), so every surface says
   "date announced soon — join the list" and never prints a date as fact.

   This module is the PURE half shared by client, server, and the check
   script: constants, experience options, input validation/normalizing,
   attribution defaulting, and the cap/waitlist decision. No DB, no env,
   no side effects here (env reads live in the server service).

   Honest by construction:
   - Teach first, pitch last. No profit claims, no testimonials.
   - Practice/shadow/paper trading is labeled as practice, never as
     real-money results.
   - The VEDD Initiative nonprofit is being built, not formed — no
     accreditation or tax-exempt claim anywhere in this copy. */

import {
  CampaignAttribution,
  sanitizeAttribution,
} from "./campaign-tracking";

/** Stable key for this seminar's list. A future dated seminar gets its own
 *  key, so dedupe/cap counts never bleed across events. */
export const SEMINAR_KEY = "beginner-night-virtual-tbd";
export const SEMINAR_TITLE = "VEDD Beginner Night";
export const SEMINAR_PATH = "/seminar";
/** Default campaign when a visitor arrives with no UTMs of their own, so
 *  seminar signups still read as seminar signups in Campaign Captain. */
export const SEMINAR_DEFAULT_CAMPAIGN = "vedd_seminar_virtual";
export const SEMINAR_DEFAULT_CAP = 100;

export type SeminarStatus = "registered" | "waitlisted";

export const SEMINAR_EXPERIENCE_OPTIONS = [
  { value: "brand_new", label: "Brand new — never traded" },
  { value: "learning", label: "Learning — watching, reading, paper trading" },
  { value: "traded_live", label: "Traded with real money before" },
  { value: "experienced", label: "Experienced — here for the system" },
] as const;

export type SeminarExperience =
  (typeof SEMINAR_EXPERIENCE_OPTIONS)[number]["value"];

const EXPERIENCE_VALUES = new Set<string>(
  SEMINAR_EXPERIENCE_OPTIONS.map((o) => o.value),
);

export interface SeminarRegistrationInput {
  name: string;
  email: string; // normalized: trimmed + lowercased (the dedupe key)
  mobile: string | null; // normalized +digits / digits, or null
  consent: boolean; // may we text/email about this seminar
  experience: SeminarExperience | null;
  attribution: CampaignAttribution;
}

export type SeminarValidation =
  | { ok: true; value: SeminarRegistrationInput }
  | { ok: false; error: string; field: "name" | "email" | "mobile" | "experience" };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Strip control characters and collapse whitespace; cap length. */
function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/** Normalize an optional mobile number to +digits (or digits). Returns
 *  null when blank, undefined when present-but-invalid. */
export function normalizeMobile(raw: unknown): string | null | undefined {
  if (raw == null) return null;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\+?[0-9\s().-]+$/.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return undefined;
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

/** Fill in the seminar defaults on attribution: campaign defaults to
 *  vedd_seminar_virtual and the landing path to /seminar when the visitor
 *  brought neither. A visitor's own UTMs are kept verbatim (sanitized). */
export function seminarAttribution(input: unknown): CampaignAttribution {
  const a = sanitizeAttribution(input);
  return {
    ...a,
    utmCampaign: a.utmCampaign ?? SEMINAR_DEFAULT_CAMPAIGN,
    landingPath: a.landingPath ?? SEMINAR_PATH,
  };
}

/** Validate + normalize one registration payload. Unknown keys are dropped
 *  (field-pick, never a body spread). Consent is optional and only an
 *  explicit boolean true counts — anything else reads as no consent. */
export function validateSeminarRegistration(input: unknown): SeminarValidation {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  const name = cleanText(o.name, 100);
  if (name.length < 2) {
    return { ok: false, field: "name", error: "Put your name in — at least 2 characters." };
  }

  const email = cleanText(o.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, field: "email", error: "That email does not look right — check it and try again." };
  }

  const mobile = normalizeMobile(o.mobile);
  if (mobile === undefined) {
    return { ok: false, field: "mobile", error: "That mobile number does not look right — fix it or leave it blank." };
  }

  let experience: SeminarExperience | null = null;
  if (o.experience != null && o.experience !== "") {
    if (typeof o.experience !== "string" || !EXPERIENCE_VALUES.has(o.experience)) {
      return { ok: false, field: "experience", error: "Pick one of the experience options, or leave it blank." };
    }
    experience = o.experience as SeminarExperience;
  }

  return {
    ok: true,
    value: {
      name,
      email,
      mobile,
      consent: o.consent === true,
      experience,
      attribution: seminarAttribution(o.attribution),
    },
  };
}

/** Cap decision: a seat while registered count is under the cap, waitlist
 *  after that. A non-positive/garbage cap falls back to the default. */
export function seminarCapFromEnv(raw: unknown): number {
  const n = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n < 1) return SEMINAR_DEFAULT_CAP;
  return Math.min(Math.floor(n), 10000);
}

export function decideSeminarStatus(registeredCount: number, cap: number): SeminarStatus {
  return registeredCount < cap ? "registered" : "waitlisted";
}
