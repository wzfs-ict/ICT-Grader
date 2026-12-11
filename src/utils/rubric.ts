import { AssessmentCategory, RubricScores } from '../types/grader';

export interface RubricCriterionDef {
  id: keyof RubricScores;
  title: string;
  coreValue: string;
  levels: {
    score: 4 | 3 | 2 | 1;
    label: string;
  }[];
}

export const ICT_CORE_VALUES_RUBRIC: RubricCriterionDef[] = [
  {
    id: 'completion',
    title: 'Task Completion & Deadlines',
    coreValue: 'Responsibility',
    levels: [
      { score: 4, label: 'Complete & on time' },
      { score: 3, label: 'Mostly complete, on time' },
      { score: 2, label: 'Partial or late' },
      { score: 1, label: 'Incomplete / missing' },
    ],
  },
  {
    id: 'problemSolving',
    title: 'Applied ICT & Problem-Solving',
    coreValue: 'Wisdom & Holistic Ed.',
    levels: [
      { score: 4, label: 'Creative / independent debugging' },
      { score: 3, label: 'Effective with minor help' },
      { score: 2, label: 'Basic, struggles when stuck' },
      { score: 1, label: 'Needs heavy support' },
    ],
  },
  {
    id: 'clarityNaming',
    title: 'Digital Clarity & Naming',
    coreValue: 'Self-Expression',
    levels: [
      { score: 4, label: 'Clean layout & clear naming' },
      { score: 3, label: 'Clear with minor slips' },
      { score: 2, label: 'Messy naming / structure' },
      { score: 1, label: 'Disorganized' },
    ],
  },
  {
    id: 'conductCollaboration',
    title: 'Lab Conduct & Collaboration',
    coreValue: 'Respect & Responsibility',
    levels: [
      { score: 4, label: 'Exemplary conduct & helps peers' },
      { score: 3, label: 'Follows rules well' },
      { score: 2, label: 'Needs frequent reminders' },
      { score: 1, label: 'Disruptive / off-task' },
    ],
  },
];

/**
 * Exact 16 -> 100 WZFS School Conversion Table:
 * 16=100, 15=96, 14=93, 13=89, 12=85, 11=81, 10=78, 9=74, 8=70, 7=65, 1-6=60 (0 or unsubmitted = 0)
 */
export const RUBRIC_CONVERSION_TABLE: Record<number, number> = {
  0: 0,
  1: 60,
  2: 60,
  3: 60,
  4: 60,
  5: 60,
  6: 60,
  7: 65,
  8: 70,
  9: 74,
  10: 78,
  11: 81,
  12: 85,
  13: 89,
  14: 93,
  15: 96,
  16: 100,
};

export function sumRubric(rubric: RubricScores): number {
  return (
    (rubric.completion || 0) +
    (rubric.problemSolving || 0) +
    (rubric.clarityNaming || 0) +
    (rubric.conductCollaboration || 0)
  );
}

export function convertRubricTotalTo100(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const clamped = Math.max(0, Math.min(16, Math.round(total)));
  return RUBRIC_CONVERSION_TABLE[clamped] ?? 0;
}

export const ASSESSMENT_CATEGORIES: {
  name: AssessmentCategory;
  weight: number;
  label: string;
}[] = [
  { name: 'Core Values', weight: 20, label: 'Core Values (20%)' },
  { name: 'Homework', weight: 10, label: 'Homework (10%)' },
  { name: 'Unit tests', weight: 30, label: 'Unit tests (30%)' },
  { name: 'Mid Term/Final Exam', weight: 40, label: 'Mid Term/Final Exam (40%)' },
];

export const OUT_OF_PRESETS = [1, 10, 16, 20, 30, 36, 50, 100, 124];

export function scaleRawScoreTo100(rawScore: number | null, outOf: number): number | null {
  if (rawScore === null || Number.isNaN(rawScore) || outOf <= 0) return null;
  return Math.round((rawScore / outOf) * 100);
}
