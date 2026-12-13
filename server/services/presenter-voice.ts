// ── Presenter voice matching (Dec 13, 2026) ──────────────────────────
// Chris: ALL generated videos' voice must match the presenter —
// female presenter = female voice, male presenter = urban male voice
// (G/Yusuf-style deep warm). Previously narration was ALWAYS Yusuf,
// so a woman on screen got a man's voice. Gender is declared on the
// script, voice selection derives from it, mismatch is impossible:
// the only way to pick a voice is voiceForPresenterGender().
export type PresenterGender = 'female' | 'male';

/** Male = G: Yusuf Hakeem Kiser, urban-male deep warm (ABBA preset).
 *  Female = Rachel, the app's female ElevenLabs preset. Fallbacks are
 *  OpenAI TTS voices of the same gender (onyx deep male / nova female). */
export const PRESENTER_VOICES: Record<PresenterGender, { elevenLabs: string; elevenLabsName: string; openai: string }> = {
  male: { elevenLabs: 'nJvj5shg2xu1GKGxqfkE', elevenLabsName: 'Yusuf Hakeem Kiser (G, urban male)', openai: 'onyx' },
  female: { elevenLabs: '21m00Tcm4TlvDq8ikWAM', elevenLabsName: 'Rachel (female)', openai: 'nova' },
};

export function voiceForPresenterGender(gender: PresenterGender) {
  return PRESENTER_VOICES[gender === 'female' ? 'female' : 'male'];
}

/** Infer presenter gender from the declared field or presenter text.
 *  Explicit declaration wins; female markers next; default male
 *  (DEFAULT_PRESENTER is a man, and G is the house voice). */
export function presenterGenderOf(declared: unknown, presenterText?: string): PresenterGender {
  if (declared === 'female' || declared === 'male') return declared;
  const t = ` ${String(presenterText ?? '').toLowerCase()} `;
  if (/\b(woman|female|she|her|girl|lady|queen|sister)\b/.test(t)) return 'female';
  return 'male';
}

/** Veo/Replicate native-audio direction so the presenter's built-in
 *  voice also matches — same person, own lines, matching voice. */
export function presenterVoiceDirection(gender: PresenterGender): string {
  return gender === 'female'
    ? 'The presenter is a woman and speaks in her own warm, confident female voice — only she speaks, no male voiceover.'
    : 'The presenter is a man and speaks in his own deep, warm urban male voice — only he speaks, no female voiceover.';
}
