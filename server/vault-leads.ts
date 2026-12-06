// ── Vault Home v3 — lead intake + Circle helpers (Dec 4, 2026) ─────────────
// Pure, dependency-free helpers for the vedd_leads intake and the "Your
// Circle" status derivation, kept apart from the router so the check
// script can exercise the real validation/dedupe/attribution logic
// without a database. Spec: goals/veddbuild-app-and-content-studio-
// improvements/files/VAULT-HOME-LEADS-TRANSITIONS-SPEC.md.

/** Where a lead came from. `finder`/`outreach` = the AI agent team,
 *  `page` = a landing-page CTA, `manual` = typed in by a human. */
export const LEAD_SOURCES = ['finder', 'outreach', 'page', 'manual'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** The lead pipeline, in order: new → invited → signed_up → on_path →
 *  trial → paid. A circle member's status is DERIVED live from their
 *  real account + Path state (see deriveCircleStatus) — never typed in. */
export const LEAD_STATUSES = ['new', 'invited', 'signed_up', 'on_path', 'trial', 'paid'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Canonical form of a contact for storage + dedupe: emails lowercased,
 *  phone numbers digits-only, handles lowercased without spaces. Two
 *  spellings of the same person must land on the same string. */
export function normalizeContact(raw: string): string {
  const trimmed = String(raw || '').trim();
  // Email-shaped only (a leading-@ handle is NOT an email).
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, '');
  // Phone-shaped input (mostly digits / +()-. chars) dedupes on digits.
  if (digits.length >= 7 && /^[\d\s()+.\-]+$/.test(trimmed)) return digits;
  return trimmed.toLowerCase().replace(/\s+/g, '');
}

/** Does this normalized contact look reachable? An email, a phone
 *  number, or a social handle — anything else is not a lead. */
export function looksLikeContact(contactNorm: string): boolean {
  if (!contactNorm) return false;
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactNorm)) return true;
  if (/^\d{7,15}$/.test(contactNorm)) return true;
  return /^@?[a-z0-9._-]{2,40}$/.test(contactNorm);
}

/** Referral codes are matched exactly against users.referral_code; the
 *  only cleanup allowed is trimming the whitespace a copy-paste adds. */
export function cleanReferralCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim();
  return code ? code.slice(0, 64) : null;
}

/** The dedupe key: the same contact from the same source is one lead,
 *  however many times the agents or the page send it. */
export function leadDedupeKey(contactNorm: string, source: LeadSource): string {
  return `${source}:${contactNorm}`;
}

export interface ValidLead {
  name: string | null;
  contact: string;
  contactNorm: string;
  source: LeadSource;
  referralCode: string | null;
  notes: string | null;
}

export type LeadValidation =
  | { ok: true; value: ValidLead }
  | { ok: false; error: string }
  | { ok: false; spam: true };

/** Validate one intake payload. The `website` field is a honeypot: real
 *  forms never render it, bots fill it — a filled honeypot is spam and
 *  the caller answers with a quiet success so the bot learns nothing. */
export function validateLeadInput(body: any): LeadValidation {
  if (body && typeof body.website === 'string' && body.website.trim() !== '') {
    return { ok: false, spam: true };
  }
  const contactRaw = typeof body?.contact === 'string' ? body.contact : '';
  const contactNorm = normalizeContact(contactRaw);
  if (!contactNorm) return { ok: false, error: 'A contact (email, phone, or handle) is required.' };
  if (!looksLikeContact(contactNorm)) {
    return { ok: false, error: 'That contact does not look right — use an email, phone number, or handle.' };
  }
  const sourceRaw = typeof body?.source === 'string' ? body.source : 'manual';
  if (!(LEAD_SOURCES as readonly string[]).includes(sourceRaw)) {
    return { ok: false, error: `Source must be one of: ${LEAD_SOURCES.join(', ')}.` };
  }
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
  const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  return {
    ok: true,
    value: {
      name: name || null,
      contact: contactRaw.trim(),
      contactNorm,
      source: sourceRaw as LeadSource,
      referralCode: cleanReferralCode(body?.referralCode ?? body?.ref),
      notes: notes || null,
    },
  };
}

/** Derive a circle member's pipeline status from REAL account state:
 *  a live Stripe subscription = Paid; a Path tool trial unlocked =
 *  Trial; at least one Path day = On the Path; otherwise Started free.
 *  `trialTool` is the highest trial the member's Path days unlocked. */
export function deriveCircleStatus(input: {
  stripeActive: boolean;
  pathDayCount: number;
  trialTool: string | null;
}): LeadStatus {
  if (input.stripeActive) return 'paid';
  if (input.trialTool) return 'trial';
  if (input.pathDayCount >= 1) return 'on_path';
  return 'signed_up';
}

/** The chip a member sees next to a person in their circle. Plain words,
 *  per the standing copy rule. */
export function circleStatusLabel(status: LeadStatus, pathDay = 0, trialTool: string | null = null): string {
  switch (status) {
    case 'new': return 'New lead';
    case 'invited': return 'Invited';
    case 'signed_up': return 'Started free';
    case 'on_path': return `On the Path — Day ${Math.max(1, pathDay)}`;
    case 'trial': return trialTool ? `Trial unlocked: ${trialTool}` : 'Trial unlocked';
    case 'paid': return 'Paid';
  }
}
