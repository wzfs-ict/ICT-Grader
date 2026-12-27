import Papa from 'papaparse';
import {
  CoreValueBand,
  CoreValueIndicatorScores,
  CoreValuePillarId,
  CoreValuesGrade,
  CoreValuesSheet,
  SchoologyStudent,
} from '../types/grader';

export interface CoreValueIndicatorDef {
  id: string;
  pillarId: CoreValuePillarId;
  /** Original school wording from Core_Values_Score_Sheet_*.csv */
  schoolIndicator: string;
  /** Age-appropriate ICT wording shown to teacher during marking */
  ictLabel: string;
  /** Short concrete classroom evidence teachers look for */
  evidence: string;
}

export interface CoreValuePillarDef {
  id: CoreValuePillarId;
  name: string;
  maxPoints: 20;
  indicators: CoreValueIndicatorDef[];
}

export const CV_LEVEL_SCALE: {
  score: 5 | 4 | 3 | 2 | 1;
  label: string;
  shortDesc: string;
}[] = [
  { score: 5, label: 'Exemplary', shortDesc: 'Consistently models skill independently' },
  { score: 4, label: 'Proficient', shortDesc: 'Meets ICT expectation reliably' },
  { score: 3, label: 'Developing', shortDesc: 'Usually meets with minor reminders' },
  { score: 2, label: 'Emerging', shortDesc: 'Inconsistent; needs guided support' },
  { score: 1, label: 'Needs Support', shortDesc: 'Rarely shown; requires close coaching' },
];

export function getBandForGrade(grade: CoreValuesGrade): CoreValueBand {
  return grade === 'G2' || grade === 'G3' || grade === 'G4' || grade === 'G5'
    ? 'junior'
    : 'igcse';
}

/**
 * 5 Official WZFS Core Values Pillars × 4 ICT-Adapted Indicators = 20 Indicators × 5 pts = 100 pts.
 * Directly feeds Schoology's 20% Core Values category (Total /100 × 0.20 = score out of 20%).
 */
export const ICT_CORE_VALUES_FRAMEWORKS: Record<CoreValueBand, CoreValuePillarDef[]> = {
  junior: [
    {
      id: 'responsibility',
      name: 'Responsibility',
      maxPoints: 20,
      indicators: [
        {
          id: 'resp_1',
          pillarId: 'responsibility',
          schoolIndicator: 'Submit homework or task on time (timeliness)',
          ictLabel: 'Saves & hands in lab work on time',
          evidence: 'Uploads or finishes mission before lesson end',
        },
        {
          id: 'resp_2',
          pillarId: 'responsibility',
          schoolIndicator: 'Complete assigned task (completeness)',
          ictLabel: 'Completes all mission steps',
          evidence: 'Finishes each required block, slide, or challenge step',
        },
        {
          id: 'resp_3',
          pillarId: 'responsibility',
          schoolIndicator: 'Uses support resources independently (acknowledges sources)',
          ictLabel: 'Uses hints/guides & credits pictures',
          evidence: 'Checks class guide before asking; names where images came from',
        },
        {
          id: 'resp_4',
          pillarId: 'responsibility',
          schoolIndicator: 'Shows revision after feedback',
          ictLabel: 'Fixes work after teacher tips',
          evidence: 'Tries again to correct mistakes when shown feedback',
        },
      ],
    },
    {
      id: 'respect',
      name: 'Respect',
      maxPoints: 20,
      indicators: [
        {
          id: 'respct_1',
          pillarId: 'respect',
          schoolIndicator: 'Maintain a clean work area (cleanliness)',
          ictLabel: 'Takes care of ICT lab & computers',
          evidence: 'Gentle keyboard/mouse/screen care, tidies headphones, pushes chair in',
        },
        {
          id: 'respct_2',
          pillarId: 'respect',
          schoolIndicator: 'Use encouraging language during any class activity (empathy/kindness)',
          ictLabel: 'Uses kind words online & in class',
          evidence: 'Encourages classmates and speaks kindly during teamwork',
        },
        {
          id: 'respct_3',
          pillarId: 'respect',
          schoolIndicator: 'Come to class with proper uniform (obedience)',
          ictLabel: 'Independent login, setup & lab rules',
          evidence: 'Logs in independently, opens required app/site, follows no-food/approved-tab rules',
        },
        {
          id: 'respct_4',
          pillarId: 'respect',
          schoolIndicator: 'Pay attention when others are talking (respect and consideration to others)',
          ictLabel: 'Hands off screen during instructions',
          evidence: 'Eyes on teacher/speaker during demos and peer sharing',
        },
      ],
    },
    {
      id: 'holistic',
      name: 'Holistic Education',
      maxPoints: 20,
      indicators: [
        {
          id: 'hol_1',
          pillarId: 'holistic',
          schoolIndicator: 'Demonstrate high level of engagement on a class activity (level of engagement)',
          ictLabel: 'Stays focused on ICT activity',
          evidence: 'Works steadily on the lesson task without switching tabs',
        },
        {
          id: 'hol_2',
          pillarId: 'holistic',
          schoolIndicator: 'Show evidence of learning in other aspects (ex. Outside target goals)',
          ictLabel: 'Explores extra digital challenges',
          evidence: 'Tries bonus challenges or connects ICT to other subjects',
        },
        {
          id: 'hol_3',
          pillarId: 'holistic',
          schoolIndicator: 'Use their imagination and creativity in their learning',
          ictLabel: 'Shows creativity in digital creations',
          evidence: 'Adds thoughtful design, colours, sprites, or story ideas',
        },
        {
          id: 'hol_4',
          pillarId: 'holistic',
          schoolIndicator: 'Willing to reflect on their learning (ex. Initiative to work towards given feedback)',
          ictLabel: 'Reflects on what worked & what to improve',
          evidence: 'Can say one thing learned and one next step at wrap-up',
        },
      ],
    },
    {
      id: 'wisdom',
      name: 'Wisdom',
      maxPoints: 20,
      indicators: [
        {
          id: 'wis_1',
          pillarId: 'wisdom',
          schoolIndicator: 'Willing to participate in and respond positively to learning opportunities (class participation and initiative)',
          ictLabel: 'Tries new tools with curiosity',
          evidence: 'Volunteers ideas, asks good questions, welcomes challenges',
        },
        {
          id: 'wis_2',
          pillarId: 'wisdom',
          schoolIndicator: 'Do work or learning task logically and creatively (Logic and creativity)',
          ictLabel: 'Breaks tasks into clear steps',
          evidence: 'Uses sequence, patterns, or debugging when something breaks',
        },
        {
          id: 'wis_3',
          pillarId: 'wisdom',
          schoolIndicator: 'Apply knowledge and skills on classroom tasks (application of knowledge and skills)',
          ictLabel: 'Uses skills from earlier lessons',
          evidence: 'Reuses typing, shortcuts, saving, or coding skills correctly',
        },
        {
          id: 'wis_4',
          pillarId: 'wisdom',
          schoolIndicator: 'Submit high quality work',
          ictLabel: 'Checks work carefully before handing in',
          evidence: 'Tests output works properly with minimal errors',
        },
      ],
    },
    {
      id: 'selfExpression',
      name: 'Self-Expression',
      maxPoints: 20,
      indicators: [
        {
          id: 'self_1',
          pillarId: 'selfExpression',
          schoolIndicator: 'Speak with confidence and clarity',
          ictLabel: 'Explains digital work clearly',
          evidence: 'Shares how they made their project or solved a bug',
        },
        {
          id: 'self_2',
          pillarId: 'selfExpression',
          schoolIndicator: 'Write neatly and legibly',
          ictLabel: 'Neat digital layout & clear file names',
          evidence: 'Readable text/spacing and saves files with own name',
        },
        {
          id: 'self_3',
          pillarId: 'selfExpression',
          schoolIndicator: 'Work independently (no evidence of any form of plagiarism) on individual assignment',
          ictLabel: 'Creates own original work',
          evidence: 'Completes own file without copying a partner’s answer',
        },
        {
          id: 'self_4',
          pillarId: 'selfExpression',
          schoolIndicator: 'Follow given instructions',
          ictLabel: 'Follows digital & spoken instructions',
          evidence: 'Saves in the right folder and meets each task rule',
        },
      ],
    },
  ],

  igcse: [
    {
      id: 'responsibility',
      name: 'Responsibility',
      maxPoints: 20,
      indicators: [
        {
          id: 'resp_1',
          pillarId: 'responsibility',
          schoolIndicator: 'Submit homework or task on time (timeliness)',
          ictLabel: 'Punctual submission & backup habit',
          evidence: 'Submits correct file format to lab portal/Schoology by deadline',
        },
        {
          id: 'resp_2',
          pillarId: 'responsibility',
          schoolIndicator: 'Complete assigned task (completeness)',
          ictLabel: 'Completes all spec & task requirements',
          evidence: 'Addresses every IGCSE prompt, screenshot, and evidence item',
        },
        {
          id: 'resp_3',
          pillarId: 'responsibility',
          schoolIndicator: 'Uses support resources independently (acknowledges sources)',
          ictLabel: 'Uses docs independently & cites sources',
          evidence: 'Checks study guide/docs first and acknowledges external code/media',
        },
        {
          id: 'resp_4',
          pillarId: 'responsibility',
          schoolIndicator: 'Shows revision after feedback',
          ictLabel: 'Debugs & refines work after feedback',
          evidence: 'Acts on marking comments to fix logic, layout, or exam answers',
        },
      ],
    },
    {
      id: 'respect',
      name: 'Respect',
      maxPoints: 20,
      indicators: [
        {
          id: 'respct_1',
          pillarId: 'respect',
          schoolIndicator: 'Maintain a clean work area (cleanliness)',
          ictLabel: 'Takes care of ICT lab, PC & shutdown',
          evidence: 'Treats hardware carefully, leaves desk spotless, logs out/shuts down properly',
        },
        {
          id: 'respct_2',
          pillarId: 'respect',
          schoolIndicator: 'Use encouraging language during any class activity (empathy/kindness)',
          ictLabel: 'Constructive digital & peer collaboration',
          evidence: 'Gives respectful peer feedback and supports struggling classmates',
        },
        {
          id: 'respct_3',
          pillarId: 'respect',
          schoolIndicator: 'Come to class with proper uniform (obedience)',
          ictLabel: 'Fluent login, workstation setup & AUP',
          evidence: 'Signs in, maps folders/tools fast, follows cybersecurity & browser rules',
        },
        {
          id: 'respct_4',
          pillarId: 'respect',
          schoolIndicator: 'Pay attention when others are talking (respect and consideration to others)',
          ictLabel: 'Focused during demos & briefings',
          evidence: 'Screens paused/attentive during explanations and peer reviews',
        },
      ],
    },
    {
      id: 'holistic',
      name: 'Holistic Education',
      maxPoints: 20,
      indicators: [
        {
          id: 'hol_1',
          pillarId: 'holistic',
          schoolIndicator: 'Demonstrate high level of engagement on a class activity (level of engagement)',
          ictLabel: 'Sustained practical & theory engagement',
          evidence: 'Remains on-task during coding, spreadsheets, web, and theory work',
        },
        {
          id: 'hol_2',
          pillarId: 'holistic',
          schoolIndicator: 'Show evidence of learning in other aspects (ex. Outside target goals)',
          ictLabel: 'Extends learning beyond minimum brief',
          evidence: 'Explores optimization, accessibility, or real-world ICT connections',
        },
        {
          id: 'hol_3',
          pillarId: 'holistic',
          schoolIndicator: 'Use their imagination and creativity in their learning',
          ictLabel: 'Thoughtful UX, design & solution creativity',
          evidence: 'Balances usability, aesthetics, and purpose in digital artifacts',
        },
        {
          id: 'hol_4',
          pillarId: 'holistic',
          schoolIndicator: 'Willing to reflect on their learning (ex. Initiative to work towards given feedback)',
          ictLabel: 'Self-evaluates & tracks skill gaps',
          evidence: 'Identifies errors, updates notes, sets clear IGCSE revision targets',
        },
      ],
    },
    {
      id: 'wisdom',
      name: 'Wisdom',
      maxPoints: 20,
      indicators: [
        {
          id: 'wis_1',
          pillarId: 'wisdom',
          schoolIndicator: 'Willing to participate in and respond positively to learning opportunities (class participation and initiative)',
          ictLabel: 'Active inquiry & initiative in class',
          evidence: 'Contributes technical ideas and tests alternatives proactively',
        },
        {
          id: 'wis_2',
          pillarId: 'wisdom',
          schoolIndicator: 'Do work or learning task logically and creatively (Logic and creativity)',
          ictLabel: 'Algorithmic thinking & troubleshooting',
          evidence: 'Decomposes problems systematically and tests edge cases',
        },
        {
          id: 'wis_3',
          pillarId: 'wisdom',
          schoolIndicator: 'Apply knowledge and skills on classroom tasks (application of knowledge and skills)',
          ictLabel: 'Applies IGCSE ICT theory & practical tools',
          evidence: 'Transfers concepts accurately (HTML/CSS, formulas, DB, networks)',
        },
        {
          id: 'wis_4',
          pillarId: 'wisdom',
          schoolIndicator: 'Submit high quality work',
          ictLabel: 'Accurate, tested, exam-standard output',
          evidence: 'Thoroughly verified work with clear precision and zero broken links',
        },
      ],
    },
    {
      id: 'selfExpression',
      name: 'Self-Expression',
      maxPoints: 20,
      indicators: [
        {
          id: 'self_1',
          pillarId: 'selfExpression',
          schoolIndicator: 'Speak with confidence and clarity',
          ictLabel: 'Uses precise ICT terminology',
          evidence: 'Explains solutions clearly using syllabus terms orally & in notes',
        },
        {
          id: 'self_2',
          pillarId: 'selfExpression',
          schoolIndicator: 'Write neatly and legibly',
          ictLabel: 'Clean formatting, code & file naming',
          evidence: 'Organized folders, consistent naming, readable code/documents',
        },
        {
          id: 'self_3',
          pillarId: 'selfExpression',
          schoolIndicator: 'Work independently (no evidence of any form of plagiarism) on individual assignment',
          ictLabel: 'Academic integrity & original code/work',
          evidence: 'No copy-paste plagiarism or uncredited AI output in submissions',
        },
        {
          id: 'self_4',
          pillarId: 'selfExpression',
          schoolIndicator: 'Follow given instructions',
          ictLabel: 'Follows technical specs & folder rules',
          evidence: 'Exact file type, naming convention, constraints, and folder path',
        },
      ],
    },
  ],
};

export function getAllIndicatorIds(band: CoreValueBand): string[] {
  return ICT_CORE_VALUES_FRAMEWORKS[band].flatMap((p) => p.indicators.map((i) => i.id));
}

export function computePillarTotal(
  scores: CoreValueIndicatorScores | undefined,
  pillar: CoreValuePillarDef
): number {
  if (!scores) return 0;
  return pillar.indicators.reduce((sum, ind) => sum + (Number(scores[ind.id]) || 0), 0);
}

export function computePillarTotals(
  scores: CoreValueIndicatorScores | undefined,
  band: CoreValueBand
): Record<CoreValuePillarId, number> {
  const result: Record<CoreValuePillarId, number> = {
    responsibility: 0,
    respect: 0,
    holistic: 0,
    wisdom: 0,
    selfExpression: 0,
  };
  for (const pillar of ICT_CORE_VALUES_FRAMEWORKS[band]) {
    result[pillar.id] = computePillarTotal(scores, pillar);
  }
  return result;
}

export function computeTotalCv100(
  scores: CoreValueIndicatorScores | undefined,
  band: CoreValueBand
): number {
  if (!scores) return 0;
  const totals = computePillarTotals(scores, band);
  return (
    totals.responsibility +
    totals.respect +
    totals.holistic +
    totals.wisdom +
    totals.selfExpression
  );
}

export function hasAnyCvScore(scores: CoreValueIndicatorScores | undefined): boolean {
  if (!scores) return false;
  return Object.values(scores).some((v) => Number(v) > 0);
}

/** Convert /100 Core Values total directly into Schoology's 20% weighted contribution (0..20.0). */
export function computeCvWeighted20(score100: number): number {
  if (!Number.isFinite(score100) || score100 <= 0) return 0;
  return Math.round(score100 * 0.2 * 10) / 10;
}

/**
 * Export a CoreValuesSheet in the EXACT school matrix CSV layout
 * matching Core_Values_Score_Sheet_G9.csv & Core_Values_Score_Sheet_ICT.csv.
 */
export function buildCoreValuesScoreSheetCsv(
  sheet: CoreValuesSheet,
  students: SchoologyStudent[]
): string {
  const framework = ICT_CORE_VALUES_FRAMEWORKS[sheet.band];
  const header = ['Core Value Indicators', ...students.map((s) => s.calledName || s.firstName || s.fullName)];
  const rows: (string | number)[][] = [header];

  for (const pillar of framework) {
    rows.push([
      pillar.name,
      ...students.map((s) => computePillarTotal(sheet.entries[s.key]?.indicators, pillar)),
    ]);
    for (const ind of pillar.indicators) {
      rows.push([
        ind.schoolIndicator,
        ...students.map((s) => {
          const val = sheet.entries[s.key]?.indicators?.[ind.id];
          return val && val > 0 ? val : '';
        }),
      ]);
    }
  }

  rows.push([
    'Total CV Score (Out of 100)',
    ...students.map((s) => computeTotalCv100(sheet.entries[s.key]?.indicators, sheet.band)),
  ]);
  rows.push([
    'Weighted Core Values (Out of 20%)',
    ...students.map((s) =>
      computeCvWeighted20(computeTotalCv100(sheet.entries[s.key]?.indicators, sheet.band))
    ),
  ]);

  return Papa.unparse(rows);
}

/**
 * Import an existing Core_Values_Score_Sheet_*.csv (matching the school's uploaded format).
 * Returns parsed student names and indicator scores mapped to our canonical indicator IDs.
 */
export function parseCoreValuesScoreSheetCsv(
  csvText: string,
  band: CoreValueBand
): {
  studentColumns: { name: string; scores: CoreValueIndicatorScores }[];
} {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  const parsed = Papa.parse<string[]>(cleaned, { header: false, skipEmptyLines: false });
  const data = parsed.data;
  if (data.length === 0) return { studentColumns: [] };

  const headerRow = data[0] || [];
  const validColIndices: { colIdx: number; name: string }[] = [];
  for (let c = 1; c < headerRow.length; c++) {
    const nm = (headerRow[c] || '').trim();
    if (nm) validColIndices.push({ colIdx: c, name: nm });
  }

  const allIndicators = ICT_CORE_VALUES_FRAMEWORKS[band].flatMap((p) => p.indicators);
  const norm = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const studentMap = validColIndices.map(({ name }) => ({
    name,
    scores: {} as CoreValueIndicatorScores,
  }));

  for (let r = 1; r < data.length; r++) {
    const row = data[r];
    if (!row || !row[0]) continue;
    const label = norm(row[0]);
    if (!label || label.startsWith('total cv score') || label.startsWith('weighted core')) {
      continue;
    }

    const matchedIndicator = allIndicators.find(
      (ind) =>
        norm(ind.schoolIndicator) === label ||
        norm(ind.ictLabel) === label ||
        norm(ind.schoolIndicator).startsWith(label.slice(0, 24)) ||
        label.startsWith(norm(ind.schoolIndicator).slice(0, 24))
    );
    if (!matchedIndicator) continue;

    validColIndices.forEach(({ colIdx }, i) => {
      const raw = (row[colIdx] ?? '').trim();
      const num = Number(raw);
      if (raw !== '' && !Number.isNaN(num) && num >= 1 && num <= 5) {
        studentMap[i].scores[matchedIndicator.id] = Math.round(num);
      }
    });
  }

  return { studentColumns: studentMap };
}

/**
 * Ready-to-paste prompt for integrating these exact G2–G5 Core Values indicators into Summit Trail.
 */
export function buildSummitTrailCoreValuesPrompt(): string {
  const pillars = ICT_CORE_VALUES_FRAMEWORKS.junior;
  const lines = [
    'Add an ICT Core Values (20% weight) rubric tab to Summit Trail for Grades 2 to 5 using the 5 official WZFS pillars (4 indicators × 5 points = 20 per pillar, 100 total, feeding Schoology Core Values 20%):',
    '',
  ];
  for (const p of pillars) {
    lines.push(`- ${p.name} (20 pts):`);
    for (const ind of p.indicators) {
      lines.push(`  • ${ind.ictLabel} (maps to: ${ind.schoolIndicator}) — 1 to 5`);
    }
  }
  lines.push('');
  lines.push(
    'Include quick-fill buttons (All 5s, All 4s), pillar /20 totals, total /100, weighted /20%, export to the official Core Values Score Sheet CSV layout, and Schoology Easy Import CSV (/100).'
  );
  return lines.join('\n');
}
