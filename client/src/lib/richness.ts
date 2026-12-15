// One shared "Folder richness" score so the home page and the profile page always agree.
import type { Persona, Trait, Memory, Media } from "@shared/schema";

// The guided questions have four sections; each counts once it has any answer.
export const QUESTION_SECTIONS: string[][] = [
  ["description", "unique", "loved", "extra"],
  ["value", "love_language", "comfort_style", "decision_making", "grounding"],
  ["childhood", "favorite_place", "sensory", "humor", "hard_times", "defining_moment"],
  ["interview_childhood", "interview_relationships", "interview_turning_points", "interview_wisdom", "interview_legacy"],
];

export function countAnsweredSections(traits: Pick<Trait, "category" | "content">[]): number {
  return QUESTION_SECTIONS.filter(cats => traits.some(t => cats.includes(t.category) && t.content?.trim())).length;
}

export interface RichnessInput {
  persona: Persona;
  traits: Pick<Trait, "category" | "content">[];
  memories: Pick<Memory, "type">[];
  media: Pick<Media, "type">[];
}

export function folderRichness({ persona, traits, memories, media }: RichnessInput) {
  const p = persona as any;
  let score = 0;
  if (persona.bio) score += 10;
  if (p.photo || p.avatarUrl) score += 5;
  if (persona.pronouns) score += 3;
  if (persona.birthYear) score += 3;
  if (p.spouse) score += 4;
  score += Math.round((countAnsweredSections(traits) / QUESTION_SECTIONS.length) * 25); // guided questions
  score += Math.min(memories.length * 5, 35);                                          // folder items
  if (media.some(m => m.type === "audio")) score += 15;                                 // a recording
  score = Math.min(score, 100);

  const label = score < 25 ? "Just getting started" : score < 50 ? "Building nicely" : score < 75 ? "Getting rich" : "Full and rich";
  const tone: "low" | "mid" | "high" = score < 25 ? "low" : score < 75 ? "mid" : "high";
  return { score, label, tone };
}
