/* Knowledge Worth — pure data + math (Chris approved build Dec 20, 2026).
   SOURCE OF TRUTH: shared/worth-spec.json (copied from the validated
   Dec 20, 2026 market-check spec). WORTH_SPEC below is generated from
   that JSON — never hand-edit a price here. scripts/check-knowledge-worth.ts
   deep-compares this twin against the JSON and fails on any drift.
   Worth = what comparable training costs out there. It is NEVER a
   promise of income, profit, a job, a rate, or a filled room.
   No engine/pool/token/mastery/switch code lives here or is touched. */

export type WorthRange = { low: number; high: number; unit: string };
export type WorthCourse = {
  id: string; name: string; audience: string; demand_tier: string; demand_note: string;
  self_paced_worth: WorthRange; virtual_seminar_seat: WorthRange; in_person_seat_tulsa: WorthRange;
  one_on_one_hour: WorthRange; one_on_one_package_4_sessions: WorthRange;
  teach_it: {
    virtual_session_seat?: WorthRange; example_gross_10_to_20_seats?: WorthRange;
    private_team_virtual?: WorthRange; private_team_tulsa_half_day?: WorthRange;
    clinic_monthly?: WorthRange; note: string;
  };
  evidence: string[]; honesty_label: string;
};
export type WorthLocationId = "tulsa" | "remote" | "nyc";

/* Kill switch: flip to false (one line, redeploy) to hide every worth
   card/strip. A device can also hide them with
   localStorage "vedd-knowledge-worth" = "off" (support/debug). */
export const KNOWLEDGE_WORTH_ENABLED = true;
export function knowledgeWorthEnabled(deviceValue?: string | null): boolean {
  return KNOWLEDGE_WORTH_ENABLED && deviceValue !== "off";
}

export const WORTH_SPEC = {
  "spec_version": "1.0",
  "as_of": "2026-12-20",
  "owner": "VEDDBUILD (Chris)",
  "status": "Display build approved by Chris Dec 20, 2026 (~5:31 PM CT); shows only after Chris merges the PR and it deploys. Prices unchanged from the Dec 20, 2026 market check.",
  "definition_of_worth": "Worth = the comparable market price of similar training, or the going rate for the skill hour, from the Dec 20, 2026 evidence below. Worth is NEVER guaranteed income, profit, a job, a rate, or a filled room.",
  "sources": {
    "square1": {
      "label": "Square1 corporate AI training (US): live online $110/person; in-person $1,900/day up to 20 people",
      "url": "https://www.square1ai.com/corporate-ai-training/united-states",
      "as_of": "2026-12-20"
    },
    "better_by_design": {
      "label": "Better by Design AI training cost guide (Dec 18, 2026): SMB team workshop $1,500/60 min up to 10; $2,100 virtual 11-25; public bootcamp seat $495",
      "url": "https://betterbydesignai.com/guides/corporate-ai-training-cost.html",
      "as_of": "2026-12-20"
    },
    "safelab": {
      "label": "SafeLab AI training cost overview: self-paced anchors incl. Google AI Essentials $49/mo, Coursera Teams $399/license/yr",
      "url": "https://www.safelab.dev/insights/how-much-does-ai-training-cost",
      "as_of": "2026-12-20"
    },
    "trading_courses": {
      "label": "Trading-course market: Udemy $10-20 sale courses; BabyPips Premium $29/mo; Bullish Bears $297/yr-$797; Warrior Trading $797-$2,997; Rayner Teo $2,499-$4,999 (premium ceiling, NOT used as the anchor)",
      "url": "https://mojolin.com/best/best-trading-courses",
      "as_of": "2026-12-20"
    },
    "expert_rates": {
      "label": "Expert task-rate listings (Dec 20, 2026): Alignerr median $40/hr, finance $60/hr, software $50/hr; Mercor median $70/hr, finance $90/hr, software $70/hr",
      "url": "https://humanswanted.io/projects/compare/alignerr-vs-mercor",
      "as_of": "2026-12-20"
    },
    "vedd_ladder": {
      "label": "VEDD's own proposed ladder (Dec 20, 2026, Chris taps before anything sells): free 90-min Beginner Night; SMB virtual 2hr $47 beta -> $97 -> $149, VIP +$100-150, private team $997 beta -> $1,497 virtual / $2,497 Tulsa half-day, clinic $497/$997 mo",
      "url": "~/workspace/vedd-virtual-seminar-growth-operator/PAID-SMB-SEMINARS.md",
      "as_of": "2026-12-20"
    }
  },
  "location_modifiers": [
    {
      "id": "tulsa_in_person",
      "label": "Tulsa in-person (base)",
      "multiplier": {
        "low": 1.0,
        "high": 1.0,
        "unit": "x"
      },
      "rationale": "Home market: lower venue/cost base, trust and word-of-mouth carry. VEDD's own Tulsa private half-day is $2,497 vs $1,497 virtual — in-person premium exists even at base."
    },
    {
      "id": "remote_national_virtual",
      "label": "Remote / national virtual audience",
      "multiplier": {
        "low": 1.0,
        "high": 1.15,
        "unit": "x"
      },
      "rationale": "Virtual seats are near location-neutral (Square1 $110/person is national pricing); a national audience mainly raises fill rate and seat count, not seat price. Small uplift only for high-demand AI topics."
    },
    {
      "id": "nyc_high_demand_in_person",
      "label": "NYC / high-demand metro in-person",
      "multiplier": {
        "low": 1.5,
        "high": 2.0,
        "unit": "x"
      },
      "rationale": "Pricing guidance, not a measured statistic: corporate budgets, venue cost, and trainer scarcity support 1.5-2x Tulsa seat prices in top metros (in-person day comp $1,900/up to 20 is the national anchor). Apply to in-person seats and private team days; do not apply to virtual seats."
    },
    {
      "id": "highest_demand_note",
      "label": "Where demand is highest",
      "multiplier": null,
      "rationale": "By topic, not zip code: AI workforce/SMB skills and AI Engineer Prep carry the highest paid demand and the strongest rate evidence ($50-90/hr listings, $110-495 live seats). Remote delivery captures that demand from Tulsa; NYC in-person is the price ceiling, not a requirement."
    }
  ],
  "vedd_price_vs_worth": {
    "vedd_plans": {
      "free": 0,
      "starter": 49.95,
      "premium": 149.99,
      "premium_annual": 999.99,
      "ambassador_split_pct": 30,
      "earn_tokens": "500 tokens = Premium week, 2,000 = Premium month; caps 500/day + 2,000/week; tokens have no cash value"
    },
    "core_university_self_paced_worth_piecemeal": {
      "low": 1786,
      "high": 4286,
      "unit": "USD"
    },
    "with_smb_curriculum_asset": {
      "low": 2083,
      "high": 4883,
      "unit": "USD"
    },
    "overlap_warning": "Piecemeal sum double-counts overlapping content (SMB curriculum vs INITIATIVE; Academy vs 44-day). Use the core total for learner-facing copy; use the with-SMB total only for the teachable-asset view.",
    "gap_reading": "Core University knowledge priced piecemeal at market = $1,786-$4,286. Inside VEDD it sits behind Free / $49.95 Starter / $149.99 Premium ($999.99/yr) or earned tokens. Even the low end is roughly 1.8x a full Premium year; the high end is roughly 4.3x. That gap is the honest headline — comparable training cost avoided, not money earned."
  },
  "courses": [
    {
      "id": "44-day-trading-foundations",
      "name": "44-Day Trading Foundations Path",
      "audience": "True beginners learning markets, candles, trend, risk, shadow-first testing",
      "demand_tier": "high-volume / commodity-priced",
      "demand_note": "Huge beginner demand, but self-paced trading content is heavily commoditized ($10-20 Udemy sales) and trust-sensitive. Structured path + live app + graded shadow practice is what lifts it above commodity floor; guru prices ($2,499+) are a ceiling comp, not the anchor.",
      "self_paced_worth": {
        "low": 297,
        "high": 797,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 47,
        "high": 97,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 97,
        "high": 197,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 75,
        "high": 150,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 250,
        "high": 500,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 97,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 1940,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 997,
          "high": 1497,
          "unit": "USD"
        },
        "note": "Gross potential IF the graduate fills seats with their own audience and own material. Not income, not a promise."
      },
      "evidence": [
        "trading_courses",
        "vedd_ladder"
      ],
      "honesty_label": "Comparable-market estimate. Anchored to Bullish Bears/BabyPips/Warrior entry tiers; Rayner Teo ceiling excluded. Worth = price of similar training, never trading profit."
    },
    {
      "id": "academy-lessons",
      "name": "VEDD Academy Lessons (deeper trading + app mastery)",
      "audience": "44-day graduates going deeper: strategy, grading, engines, risk systems",
      "demand_tier": "medium-high",
      "demand_note": "Smaller, more serious audience than foundations; willingness to pay rises with depth and feedback, falls without live coaching attached.",
      "self_paced_worth": {
        "low": 197,
        "high": 497,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 47,
        "high": 97,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 97,
        "high": 197,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 75,
        "high": 150,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 250,
        "high": 500,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 97,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 1940,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 997,
          "high": 1497,
          "unit": "USD"
        },
        "note": "Teach only what you have completed and can explain in your own words/material; shadow/paper labeled, no profit claims."
      },
      "evidence": [
        "trading_courses",
        "vedd_ladder"
      ],
      "honesty_label": "Comparable-market estimate, same trading-course anchors as 44-day, sized smaller because it is a depth layer, not the full path."
    },
    {
      "id": "vedd-initiative-ai-workforce",
      "name": "VEDD INITIATIVE — AI Workforce / SMB Skills",
      "audience": "Workers and small-business owners learning practical AI for leads, follow-up, retention, back office",
      "demand_tier": "highest",
      "demand_note": "Strongest paid demand in the stack: businesses already pay $110/person live online and $495/bootcamp seat for exactly this. INITIATIVE is the nonprofit sector being built — not formed, no accreditation or tax-exempt claim; worth is for the skills training, not a credential.",
      "self_paced_worth": {
        "low": 399,
        "high": 799,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 97,
        "high": 149,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 149,
        "high": 297,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 100,
        "high": 200,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 350,
        "high": 700,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 149,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 2980,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 997,
          "high": 1497,
          "unit": "USD"
        },
        "private_team_tulsa_half_day": {
          "low": 2497,
          "high": 2497,
          "unit": "USD"
        },
        "clinic_monthly": {
          "low": 497,
          "high": 997,
          "unit": "USD"
        },
        "note": "Mirrors VEDD's own SMB ladder ($47 beta -> $97 -> $149) under the $110/person and $495-seat market comps. Gross potential only."
      },
      "evidence": [
        "square1",
        "better_by_design",
        "safelab",
        "vedd_ladder"
      ],
      "honesty_label": "Comparable-market estimate. Self-paced anchored to Google AI Essentials $49/mo and Coursera Teams $399/license/yr; live seats anchored to Square1/Better by Design. No job, revenue, or savings guarantee."
    },
    {
      "id": "ai-engineer-prep",
      "name": "AI Engineer Prep (29 Breakdowns)",
      "audience": "Aspiring AI engineers / AI model reviewers building interview- and assessment-ready skill",
      "demand_tier": "highest",
      "demand_note": "Skill-rate evidence is the strongest in the stack: software/finance expert listings run $50-90/hr. That prices the SKILL HOUR, not a job outcome — assessments, interviews, and hiring stay the learner's own gate.",
      "self_paced_worth": {
        "low": 399,
        "high": 999,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 97,
        "high": 149,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 149,
        "high": 297,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 100,
        "high": 200,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 350,
        "high": 700,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 97,
          "high": 149,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 970,
          "high": 2980,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 1497,
          "high": 2100,
          "unit": "USD"
        },
        "note": "Private-team top end uses the $2,100 virtual 11-25 comp. Teach prep/coaching only; never sell answers to a live assessment or imply affiliation with any hiring platform."
      },
      "evidence": [
        "expert_rates",
        "safelab",
        "better_by_design",
        "square1"
      ],
      "honesty_label": "Comparable-market estimate. Self-paced anchored to Coursera Teams $399/yr and $495 bootcamp seat; 1-on-1 anchored above $50-70/hr software listing medians because live coaching is scarcer than task work. No job or rate guarantee."
    },
    {
      "id": "ambassador-training",
      "name": "Ambassador Training (warm sharing + sales ethics)",
      "audience": "Members learning to share VEDD warm, teach-first, 30% Ambassador split",
      "demand_tier": "medium",
      "demand_note": "Sales/sharing training sells, but this module's value is mostly inside VEDD (the 30% split on real sales), so standalone market worth is priced conservatively.",
      "self_paced_worth": {
        "low": 197,
        "high": 497,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 47,
        "high": 97,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 97,
        "high": 197,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 75,
        "high": 150,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 250,
        "high": 500,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 97,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 1940,
          "unit": "USD"
        },
        "note": "Inside VEDD the earn path is the 30% Ambassador split under warm-only rules — that is commission on real sales, never guaranteed. Teaching others outside VEDD must use own material and no VEDD endorsement claim."
      },
      "evidence": [
        "vedd_ladder",
        "better_by_design"
      ],
      "honesty_label": "Estimate anchored to VEDD's own seminar ladder; no direct third-party comp gathered Dec 20, so range stays wide and conservative. No earnings claim."
    },
    {
      "id": "seminar-study-host",
      "name": "Seminar Study (13 lessons — host/teach the room)",
      "audience": "Future hosts learning to run a 90-min beginner seminar / workshop",
      "demand_tier": "medium-high",
      "demand_note": "Host skill is the multiplier: one trained host can run the free room that fills every paid rung. Priced as train-the-trainer, below corporate AI training, above a single course.",
      "self_paced_worth": {
        "low": 297,
        "high": 697,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 97,
        "high": 149,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 149,
        "high": 297,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 100,
        "high": 175,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 350,
        "high": 600,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 149,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 2980,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 997,
          "high": 1497,
          "unit": "USD"
        },
        "note": "A graduate host running their own room charges their own prices under the guardrails in the feature spec. Anthropic free workshops stay free and are never inventory."
      },
      "evidence": [
        "square1",
        "better_by_design",
        "vedd_ladder"
      ],
      "honesty_label": "Comparable-market estimate from live-training comps ($110/person online, $1,500-2,100 team workshops). No attendance or income guarantee."
    },
    {
      "id": "paid-smb-seminar-curriculum",
      "name": "Paid SMB AI Seminar Curriculum (2-hour teachable asset)",
      "audience": "Owners/operators; also the asset a trained host teaches",
      "demand_tier": "highest",
      "demand_note": "Overlaps INITIATIVE content — counted here as the packaged, teachable 2-hour asset. Do NOT add both at full value for the same learner (see overlap warning).",
      "self_paced_worth": {
        "low": 297,
        "high": 597,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 47,
        "high": 149,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 149,
        "high": 297,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 100,
        "high": 200,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 350,
        "high": 700,
        "unit": "USD"
      },
      "teach_it": {
        "virtual_session_seat": {
          "low": 47,
          "high": 149,
          "unit": "USD"
        },
        "example_gross_10_to_20_seats": {
          "low": 470,
          "high": 2980,
          "unit": "USD"
        },
        "private_team_virtual": {
          "low": 997,
          "high": 1497,
          "unit": "USD"
        },
        "private_team_tulsa_half_day": {
          "low": 2497,
          "high": 2497,
          "unit": "USD"
        },
        "clinic_monthly": {
          "low": 497,
          "high": 997,
          "unit": "USD"
        },
        "note": "Exactly VEDD's Dec 20 ladder. $47 is beta/proof pricing, $149 is post-proof; market comps sit at/above the top of this range."
      },
      "evidence": [
        "vedd_ladder",
        "square1",
        "better_by_design"
      ],
      "honesty_label": "VEDD's own proposed prices (Chris taps before sale) checked against market comps that sit higher. Overlap with INITIATIVE — see totals note."
    },
    {
      "id": "devotional-stewardship",
      "name": "Daily Devotional / Stewardship",
      "audience": "All members; principle and discipline layer",
      "demand_tier": "not monetized",
      "demand_note": "Deliberately not priced as a product. Scripture backs the principle, never a profit promise. Shown in-app as included/bundle value only, excluded from the money total.",
      "self_paced_worth": {
        "low": 0,
        "high": 0,
        "unit": "USD"
      },
      "virtual_seminar_seat": {
        "low": 0,
        "high": 0,
        "unit": "USD"
      },
      "in_person_seat_tulsa": {
        "low": 0,
        "high": 0,
        "unit": "USD"
      },
      "one_on_one_hour": {
        "low": 0,
        "high": 0,
        "unit": "USD"
      },
      "one_on_one_package_4_sessions": {
        "low": 0,
        "high": 0,
        "unit": "USD"
      },
      "teach_it": {
        "note": "Share freely; do not sell the devotional itself."
      },
      "evidence": [],
      "honesty_label": "Not for sale. $0 in every total on purpose."
    }
  ],
  "feature_spec": {
    "name": "Knowledge Worth Card",
    "where_it_shows": [
      "University course header (each path/course page)",
      "Lesson footer strip (small: this lesson is part of a $X-$Y course)",
      "Completion modal / certificate moment (teach-it unlock)",
      "Member profile 'Knowledge Portfolio' (sum of completed courses only)",
      "Pricing page (one summary card: core worth vs Free/Starter/Premium/earn)",
      "AI Engineer Prep header + completion (same card, skill-rate anchor line)"
    ],
    "worth_card_copy": {
      "title": "What this knowledge sells for out there",
      "body_template": "Courses like this sell for ${self_paced_low}-${self_paced_high} self-paced. Live, a seat runs ${virtual_low}-${virtual_high} virtual / ${in_person_low}-${in_person_high} in-person (Tulsa). One-on-one coaching on this runs ${one_on_one_low}-${one_on_one_high}/hr. Inside VEDD: included with {plan_or_earn}.",
      "source_line": "Market check Dec 20, 2026 — comparable training prices, linked in-app. Worth = what similar training costs, not a promise you will earn it.",
      "demand_line_template": "Demand: {demand_tier}. Highest paid demand is remote/national for AI skills; NYC in-person seats price 1.5-2x Tulsa."
    },
    "completion_unlock_copy": {
      "title": "You finished it. Now you can teach it.",
      "body_template": "People charge ${teach_seat_low}-${teach_seat_high} a seat to teach this live virtual. A 10-20 seat room grosses ${example_low}-${example_high} before costs — if you fill it. Private team sessions on this topic run ${private_low}-${private_high}. Your room, your material, your price.",
      "guardrails": [
        "Teach in your own words with your own material — do not resell VEDD recordings, slides, or app access.",
        "Never claim VEDD, Anthropic, or any hiring platform endorses, certifies, or sponsors your session. INITIATIVE is being built, not an accredited credential.",
        "No profit, income, job, or win-rate claims — ever. Shadow/paper labeled when trading is shown.",
        "Inside VEDD, sharing follows Ambassador rules: warm people who asked, teach-first, 30% split on real sales, opt-out stops, no cold DMs.",
        "Free Anthropic workshops stay free and are never paid inventory.",
        "You are responsible for your own taxes, refunds, and local rules when you charge."
      ]
    },
    "display_rules": [
      "Ranges only — never a single fake-precise number.",
      "Every card carries the source line + as-of date; refresh comps quarterly, show 'market check {date}'.",
      "Teach-it numbers stay locked/blurred as a preview until course completion, then unlock — completion is the gate, not payment.",
      "Portfolio total counts completed courses only, core total (no SMB/INITIATIVE double-count), devotional shown as 'included — not for sale'.",
      "Location toggle on the card: Tulsa / Remote / NYC-high-demand applies the modifiers in this spec; virtual seat price barely moves, in-person does.",
      "No worth number ever sits next to a profit/income claim, testimonial, or countdown."
    ],
    "data_contract": "App reads worth-spec.json fields per course id; UI formats ranges, applies location multiplier to in-person/private fields only, and renders honesty_label + source links verbatim. No hard-coded prices in UI."
  },
  "refresh_cadence": "Re-check comps quarterly (next: Mar 2027) or when VEDD ladder prices change; update as_of + sources, keep old ranges in git history."
} as unknown as {
  spec_version: string; as_of: string; definition_of_worth: string;
  sources: Record<string, { label: string; url: string; as_of: string }>;
  location_modifiers: { id: string; label: string; multiplier: { low: number; high: number; unit: string } | null; rationale: string }[];
  vedd_price_vs_worth: {
    vedd_plans: { free: number; starter: number; premium: number; premium_annual: number; ambassador_split_pct: number; earn_tokens: string };
    core_university_self_paced_worth_piecemeal: WorthRange;
    with_smb_curriculum_asset: WorthRange; overlap_warning: string; gap_reading: string;
  };
  courses: WorthCourse[];
  feature_spec: {
    worth_card_copy: { title: string; body_template: string; source_line: string; demand_line_template: string };
    completion_unlock_copy: { title: string; body_template: string; guardrails: string[] };
    display_rules: string[]; data_contract: string;
  };
};

export const WORTH_COURSES: WorthCourse[] = WORTH_SPEC.courses;
export function worthCourse(id: string): WorthCourse | undefined {
  return WORTH_COURSES.find((c) => c.id === id);
}
export const WORTH_AS_OF = WORTH_SPEC.as_of;
export const WORTH_HONESTY_LINE =
  "Comparable training cost out there — not a promise of what you will earn. No profit, income, or job claim.";

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
export function fmtRange(r: WorthRange): string {
  return r.low === r.high ? money(r.low) : `${money(r.low)}-${money(r.high)}`;
}

/* Location modifier: in-person / private fields ONLY. Virtual seats
   price the same everywhere (Tulsa, Remote, NYC) — the toggle never
   moves a virtual number. NYC range comes from the spec modifier. */
export function locationMultiplier(loc: WorthLocationId): { low: number; high: number } {
  if (loc === "nyc") {
    const m = WORTH_SPEC.location_modifiers.find((x) => x.id === "nyc_high_demand_in_person");
    if (m?.multiplier) return { low: m.multiplier.low, high: m.multiplier.high };
  }
  return { low: 1, high: 1 };
}
export function applyLocation(r: WorthRange, loc: WorthLocationId): WorthRange {
  const m = locationMultiplier(loc);
  // Round to whole dollars, nearest $1 — ranges stay ranges, no fake cents.
  return { low: Math.round(r.low * m.low), high: Math.round(r.high * m.high), unit: r.unit };
}
export const WORTH_LOCATIONS: { id: WorthLocationId; label: string; note: string }[] = [
  { id: "tulsa", label: "Tulsa", note: "In-person base. Virtual seats price the same everywhere." },
  { id: "remote", label: "Remote", note: "Virtual seat is the same price wherever you sit. In-person shown at Tulsa base." },
  { id: "nyc", label: "NYC / high-demand", note: "In-person/private only, 1.5-2x Tulsa per spec. Virtual does not move." },
];
