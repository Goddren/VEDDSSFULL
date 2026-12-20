/* 44-day journey G-voice narration (Chris, Dec 20, 2026): the journey
   was the last University surface reading in robotic device speech.
   Canonical segments shared by client (animation cues) and server
   (G-voice mp3 generation) so picture, description and voice match. */
export type JourneyLessonLike = {
  title: string; tradingTopic: string; tradingLesson: string;
  scriptureText: string; scriptureReference: string;
  devotionalMessage: string; contentPrompt: string;
};
export function journeyNarrationSegments(lesson: JourneyLessonLike) {
  return [
    { heading: lesson.title, text: `${lesson.title}. ${lesson.tradingTopic}` },
    { heading: 'Trading lesson', text: lesson.tradingLesson },
    { heading: 'Scripture', text: `${lesson.scriptureText}. ${lesson.scriptureReference}` },
    { heading: 'Devotional', text: lesson.devotionalMessage },
    { heading: 'Create today', text: lesson.contentPrompt },
  ].filter((s) => s.text.trim());
}
export function journeyNarrationText(lesson: JourneyLessonLike): string {
  return journeyNarrationSegments(lesson).map((s) => s.text).join('. ');
}
