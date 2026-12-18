import type {
  ChapterDependencyRecord,
  ChapterRecord,
  DependencyStrength,
  SubjectId,
} from "../types";

/**
 * Canonical NCERT Class 12 conceptual dependencies.
 * IMPORTANT:
 * - Only matched and applied when the user has verified matching chapter titles
 *   in their Syllabus (never imposed on placeholder chapters or uncertain titles).
 * - Unverified or user-drafted dependencies NEVER impose automatic locks.
 */
export interface CanonicalDependencyTemplate {
  subjectId: SubjectId;
  chapterMatch: RegExp;
  prerequisiteMatch: RegExp;
  requiredConcept: string;
  strength: DependencyStrength;
  minDiagnosticPercent: number;
  reason: string;
  sourceLabel: string;
}

export const VERIFIED_CURRICULUM_TEMPLATES: CanonicalDependencyTemplate[] = [
  {
    subjectId: "physics",
    chapterMatch: /moving charges|magnetism/i,
    prerequisiteMatch: /current electricity|electric charges/i,
    requiredConcept: "Drift velocity, electric field, and vector cross products",
    strength: "required",
    minDiagnosticPercent: 60,
    reason:
      "Lorentz force and Biot-Savart derivations directly depend on electric field vectors and steady current definitions.",
    sourceLabel: "NCERT Class 12 Physics Part I sequence",
  },
  {
    subjectId: "physics",
    chapterMatch: /electromagnetic induction|alternating current/i,
    prerequisiteMatch: /moving charges|magnetism/i,
    requiredConcept: "Magnetic flux, magnetic field due to currents, and right-hand rules",
    strength: "required",
    minDiagnosticPercent: 60,
    reason:
      "Faraday's law and AC impedance phasors build directly upon magnetic flux and magnetic field relations.",
    sourceLabel: "NCERT Class 12 Physics Part I sequence",
  },
  {
    subjectId: "chemistry",
    chapterMatch: /electrochemistry/i,
    prerequisiteMatch: /solutions/i,
    requiredConcept: "Molarity, concentration units, and colligative solution behavior",
    strength: "required",
    minDiagnosticPercent: 60,
    reason:
      "Nernst equation and molar conductivity calculations rely on solution concentration and ionic dilution concepts.",
    sourceLabel: "NCERT Class 12 Chemistry Part I sequence",
  },
  {
    subjectId: "chemistry",
    chapterMatch: /aldehydes|ketones|carboxylic|amines/i,
    prerequisiteMatch: /haloalkanes|alcohols/i,
    requiredConcept: "Nucleophilic substitution, inductive/resonance effects, and oxidation",
    strength: "required",
    minDiagnosticPercent: 60,
    reason:
      "Carbonyl reactivity and amine basicity follow electronic effects and functional group interconversions.",
    sourceLabel: "NCERT Class 12 Chemistry Organic sequence",
  },
  {
    subjectId: "mathematics",
    chapterMatch: /application of derivatives|applications of derivatives/i,
    prerequisiteMatch: /continuity and differentiability/i,
    requiredConcept: "Chain rule, implicit differentiation, and derivative sign tests",
    strength: "required",
    minDiagnosticPercent: 65,
    reason:
      "Maxima, minima, and rate-of-change problems require fluency in computing and interpreting first/second derivatives.",
    sourceLabel: "NCERT Class 12 Mathematics Part I Calculus sequence",
  },
  {
    subjectId: "mathematics",
    chapterMatch: /integrals|differential equations/i,
    prerequisiteMatch: /continuity and differentiability/i,
    requiredConcept: "Standard derivative formulas and substitution rules",
    strength: "required",
    minDiagnosticPercent: 65,
    reason:
      "Integration is the inverse of differentiation; solving ODEs requires both differentiation and integration techniques.",
    sourceLabel: "NCERT Class 12 Mathematics Part II Calculus sequence",
  },
  {
    subjectId: "mathematics",
    chapterMatch: /differential equations/i,
    prerequisiteMatch: /integrals/i,
    requiredConcept: "Indefinite & definite integration techniques",
    strength: "required",
    minDiagnosticPercent: 65,
    reason:
      "Variable-separable, homogeneous, and linear ODE solutions depend directly on integration methods.",
    sourceLabel: "NCERT Class 12 Mathematics Part II Calculus sequence",
  },
  {
    subjectId: "computer_science",
    chapterMatch: /data structures|stack/i,
    prerequisiteMatch: /exception handling|file handling|python revision/i,
    requiredConcept: "Python list operations, functions, and runtime exception safety",
    strength: "required",
    minDiagnosticPercent: 60,
    reason:
      "Stack push/pop implementations and overflow/underflow checks rely on Python functions and list manipulation.",
    sourceLabel: "CBSE Class 12 CS (083) sequence",
  },
];

/**
 * Checks whether adding edge (prerequisiteChapterId -> chapterId) creates a cycle in the DAG.
 * Prevents permanent dependency deadlocks.
 */
export function wouldCreateDependencyCycle(
  existingEdges: ChapterDependencyRecord[],
  chapterId: string,
  prerequisiteChapterId: string
): boolean {
  if (chapterId === prerequisiteChapterId) return true;

  // Build adjacency list: prerequisite -> dependent chapters
  const dependents = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const list = dependents.get(edge.prerequisiteChapterId) ?? [];
    list.push(edge.chapterId);
    dependents.set(edge.prerequisiteChapterId, list);
  }

  // If we add prerequisiteChapterId -> chapterId, a cycle exists iff prerequisiteChapterId
  // is reachable starting from chapterId.
  const visited = new Set<string>();
  const stack = [chapterId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === prerequisiteChapterId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of dependents.get(curr) ?? []) {
      if (!visited.has(next)) stack.push(next);
    }
  }
  return false;
}

/**
 * Automatically derives verified curriculum edges ONLY for non-placeholder chapters whose titles
 * unambiguously match known CBSE dependencies, while avoiding duplicates and cycles.
 */
export function suggestVerifiedDependenciesForChapters(
  chapters: ChapterRecord[],
  existingDependencies: ChapterDependencyRecord[]
): ChapterDependencyRecord[] {
  const realChapters = chapters.filter((c) => !c.isPlaceholder && !c.archived);
  if (realChapters.length < 2) return [];

  const existingPairs = new Set(
    existingDependencies.map((d) => `${d.chapterId}::${d.prerequisiteChapterId}`)
  );
  const workingEdges = [...existingDependencies];
  const created: ChapterDependencyRecord[] = [];
  const now = new Date().toISOString();

  for (const template of VERIFIED_CURRICULUM_TEMPLATES) {
    const subjChapters = realChapters.filter((c) => c.subjectId === template.subjectId);
    const targets = subjChapters.filter((c) => template.chapterMatch.test(c.title));
    const prereqs = subjChapters.filter((c) => template.prerequisiteMatch.test(c.title));

    for (const target of targets) {
      for (const prereq of prereqs) {
        if (target.id === prereq.id) continue;
        const pairKey = `${target.id}::${prereq.id}`;
        if (existingPairs.has(pairKey)) continue;
        if (wouldCreateDependencyCycle(workingEdges, target.id, prereq.id)) continue;

        const edge: ChapterDependencyRecord = {
          id: `dep-${target.id}-${prereq.id}`,
          chapterId: target.id,
          prerequisiteChapterId: prereq.id,
          requiredConcept: template.requiredConcept,
          strength: template.strength,
          minDiagnosticPercent: template.minDiagnosticPercent,
          reason: template.reason,
          verified: true,
          sourceLabel: template.sourceLabel,
          createdAt: now,
          updatedAt: now,
        };
        existingPairs.add(pairKey);
        workingEdges.push(edge);
        created.push(edge);
      }
    }
  }

  return created;
}
