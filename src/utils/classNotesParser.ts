import {
  AssessmentCategory,
  CoreValueBand,
  CoreValueIndicatorScores,
  CoreValuesGrade,
  Grade,
  SchoologyStudent,
} from '../types/grader';
import {
  computeTotalCv100,
  getAllIndicatorIds,
  getBandForGrade,
} from './coreValuesRubric';
import { normalizeText, resolveMarksLogStudent } from './matching';

export type ParsedNoteStatus =
  | 'exemplary'
  | 'good'
  | 'almost_done'
  | 'half_done'
  | 'needs_work'
  | 'not_submitted'
  | 'absent'
  | 'custom';

export interface ParsedStudentNoteRow {
  id: string;
  rawToken: string;
  studentKey: string | null;
  matchedName: string | null;
  isFromOtherNotSubmitted: boolean;
  status: ParsedNoteStatus;
  includeInSave: boolean;
  /** Explicit numeric score 0..100 when unsubmitted (0) or blank (null) */
  score100: number | null;
  indicators: CoreValueIndicatorScores;
  note: string;
  reasons: string[];
}

export interface ParsedClassNotesResult {
  detectedGrade: CoreValuesGrade | null;
  detectedCategory: AssessmentCategory;
  detectedTaskName: string;
  detectedDate: string;
  restNotSubmittedDetected: boolean;
  rows: ParsedStudentNoteRow[];
  unmatchedTokens: string[];
}

export const NOTE_STATUS_LABELS: Record<ParsedNoteStatus, string> = {
  exemplary: 'Well done',
  good: 'Good / Complete',
  almost_done: 'Almost done',
  half_done: 'Half done',
  needs_work: 'Needs work',
  not_submitted: 'Not submitted',
  absent: 'Absent / Skip',
  custom: 'Custom',
};

/**
 * Simple Levenshtein similarity for catching quick teacher-typed nicknames
 * like "Stephy" -> "Stephie STEFANIA PETRIARIU" when strictly unique in the class.
 */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function simRatio(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

/**
 * Match a raw single or multi-word name from free-text class notes against the grade roster.
 * Reuses resolveMarksLogStudent first, then adds a safe prefix/nickname fallback
 * so casual notes like "LExi", "Stephy", or "blair" resolve reliably.
 */
export function matchNoteStudentName(
  rawToken: string,
  roster: SchoologyStudent[],
  aliases: Record<string, string>,
  grade?: Grade | null
): SchoologyStudent | null {
  const trimmed = rawToken.trim().replace(/^[,.;:()[\]\-]+|[,.;:()[\]\-]+$/g, '').trim();
  if (!trimmed || roster.length === 0) return null;

  const direct = resolveMarksLogStudent(trimmed, roster, aliases, grade);
  if (direct) return direct;

  const norm = normalizeText(trimmed);
  if (!norm || norm.length < 3) return null;

  // Fallback for casual phonetic nicknames like "Stephy" -> "Stephie", "Lexy" -> "Lexi"
  const stem = norm.replace(/y$/, 'i').replace(/ie$/, 'i').replace(/ph/, 'f');
  let best: SchoologyStudent | null = null;
  let bestSim = 0;
  let secondSim = 0;

  for (const s of roster) {
    const tokens = new Set<string>();
    const pushToks = (val?: string) => {
      if (!val) return;
      for (const t of normalizeText(val).split(' ')) {
        if (t.length >= 3) tokens.add(t);
      }
    };
    pushToks(s.firstName);
    pushToks(s.calledName);
    pushToks(s.fullName);

    let studentBest = 0;
    for (const tok of tokens) {
      const tokStem = tok.replace(/y$/, 'i').replace(/ie$/, 'i').replace(/ph/, 'f');
      const score = Math.max(simRatio(norm, tok), simRatio(stem, tokStem));
      if (score > studentBest) studentBest = score;
    }

    if (studentBest > bestSim) {
      secondSim = bestSim;
      bestSim = studentBest;
      best = s;
    } else if (studentBest > secondSim) {
      secondSim = studentBest;
    }
  }

  if (best && bestSim >= 0.78 && bestSim - secondSim >= 0.14) {
    return best;
  }
  return null;
}

function makeAllIndicators(val: number, band: CoreValueBand): CoreValueIndicatorScores {
  const out: CoreValueIndicatorScores = {};
  for (const id of getAllIndicatorIds(band)) {
    out[id] = val;
  }
  return out;
}

function clamp15(val: number): number {
  return Math.max(1, Math.min(5, Math.round(val)));
}

/**
 * Generate a balanced 20-indicator profile from a quick status preset.
 */
export function buildIndicatorsForStatus(
  status: ParsedNoteStatus,
  band: CoreValueBand
): { indicators: CoreValueIndicatorScores; score100: number | null } {
  switch (status) {
    case 'exemplary':
      return { indicators: makeAllIndicators(5, band), score100: 100 };
    case 'good': {
      const ind = makeAllIndicators(4, band);
      ind.resp_1 = 5;
      ind.resp_2 = 5;
      ind.respct_1 = 5;
      ind.self_3 = 5;
      return { indicators: ind, score100: computeTotalCv100(ind, band) };
    }
    case 'almost_done': {
      const ind = makeAllIndicators(4, band);
      ind.resp_2 = 3;
      ind.wis_4 = 3;
      return { indicators: ind, score100: computeTotalCv100(ind, band) };
    }
    case 'half_done': {
      const ind = makeAllIndicators(3, band);
      ind.resp_2 = 2;
      ind.wis_4 = 2;
      return { indicators: ind, score100: computeTotalCv100(ind, band) };
    }
    case 'needs_work': {
      const ind = makeAllIndicators(2, band);
      ind.resp_2 = 1;
      ind.resp_1 = 2;
      return { indicators: ind, score100: computeTotalCv100(ind, band) };
    }
    case 'not_submitted':
      return { indicators: {}, score100: 0 };
    case 'absent':
      return { indicators: {}, score100: null };
    default: {
      const ind = makeAllIndicators(4, band);
      return { indicators: ind, score100: computeTotalCv100(ind, band) };
    }
  }
}

/**
 * Convert an inline numeric score (like "18/20", "14/16", "85%", or "90") to 20 indicators.
 */
function buildIndicatorsFromPct(pct100: number, band: CoreValueBand): CoreValueIndicatorScores {
  const clampedPct = Math.max(0, Math.min(100, Math.round(pct100)));
  if (clampedPct === 0) return {};
  const ids = getAllIndicatorIds(band);
  const base = Math.max(1, Math.min(5, Math.floor(clampedPct / 20)));
  const out: CoreValueIndicatorScores = {};
  for (const id of ids) out[id] = base;

  let diff = clampedPct - base * 20;
  let i = 0;
  while (diff > 0 && i < ids.length) {
    if (out[ids[i]] < 5) {
      out[ids[i]] += 1;
      diff -= 1;
    }
    i++;
  }
  i = ids.length - 1;
  while (diff < 0 && i >= 0) {
    if (out[ids[i]] > 1) {
      out[ids[i]] -= 1;
      diff += 1;
    }
    i--;
  }
  return out;
}

/**
 * Analyze a free-text teacher note snippet and map phrases directly onto the 5x4 ICT Core Values rubric.
 */
export function evaluateNoteSnippet(
  noteText: string,
  band: CoreValueBand
): {
  status: ParsedNoteStatus;
  indicators: CoreValueIndicatorScores;
  score100: number | null;
  reasons: string[];
} {
  const low = noteText.toLowerCase();
  const reasons: string[] = [];

  // 1. Check Absent / Excused first
  if (/\b(absent|excused|sick|medical|away)\b/.test(low)) {
    return {
      status: 'absent',
      indicators: {},
      score100: null,
      reasons: ['Absent / excused → skipped'],
    };
  }

  // 2. Check Not Submitted / Missing
  if (
    /\b(not\s+submitted|did\s*n[o']?t\s+submit|no\s+submission|nothing\s+submitted|missing|no\s+work|not\s+handed\s+in|not\s+done|blank|empty)\b/.test(
      low
    ) &&
    !/\b(almost|nearly|half|mostly|partial|except)\b/.test(low)
  ) {
    return {
      status: 'not_submitted',
      indicators: {},
      score100: 0,
      reasons: ['Not submitted → 0/100'],
    };
  }

  // 3. Check explicit inline numeric score (e.g. "18/20", "85%", "90 out of 100")
  const fracMatch = low.match(/\b(\d{1,3}(?:\.\d+)?)\s*\/\s*(\d{1,3}(?:\.\d+)?)\b/);
  const pctMatch = low.match(/\b(\d{1,3})\s*%/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0 && num >= 0 && num <= den * 1.1) {
      const pct = Math.min(100, Math.round((num / den) * 100));
      const ind = buildIndicatorsFromPct(pct, band);
      return {
        status: pct >= 90 ? 'exemplary' : pct >= 75 ? 'good' : pct >= 55 ? 'half_done' : 'needs_work',
        indicators: ind,
        score100: pct,
        reasons: [`Detected ${fracMatch[1]}/${fracMatch[2]} → ${pct}/100`],
      };
    }
  } else if (pctMatch) {
    const pct = Math.min(100, Math.max(0, Number(pctMatch[1])));
    const ind = buildIndicatorsFromPct(pct, band);
    return {
      status: pct >= 90 ? 'exemplary' : pct >= 75 ? 'good' : pct >= 55 ? 'half_done' : 'needs_work',
      indicators: ind,
      score100: pct,
      reasons: [`Detected ${pct}% → ${pct}/100`],
    };
  }

  // 4. Determine base completion/quality status
  let status: ParsedNoteStatus = 'good';
  if (/\b(almost\s+done|nearly\s+done|mostly\s+done|almost\s+finished|nearly\s+finished|almost\s+complete|mostly\s+complete|nearly\s+complete)\b/.test(low)) {
    status = 'almost_done';
    reasons.push('Almost done → ~4s (Completeness 3)');
  } else if (/\b(half\s+done|half\s*way|only\s+half|partial|partially|some\s+work|incomplete|just\s+started|started\s+only|few\s+questions)\b/.test(low)) {
    status = 'half_done';
    reasons.push('Half / partial work → ~3s (Completeness 2)');
  } else if (/\b(needs?\s+work|very\s+little|barely|poor|minimal|struggling|incomplete\s+and\s+messy)\b/.test(low)) {
    status = 'needs_work';
    reasons.push('Needs support → ~2s');
  } else if (
    /\b(well\s+done|excellent|amazing|outstanding|perfect|super|awesome|brilliant|fantastic|exemplary|spot\s+on|great\s+job|very\s+good|great\s+work)\b/.test(
      low
    )
  ) {
    status = 'exemplary';
    reasons.push('Well done → 5/5 baseline');
  } else if (/\b(good|done|complete|completed|finished|submitted|fine|ok|okay|solid|satisfactory)\b/.test(low)) {
    status = 'good';
    reasons.push('Complete / good → 4–5 baseline');
  }

  const ind = { ...buildIndicatorsForStatus(status, band).indicators };

  // 5. Fine-grained ICT Core Values phrase modifiers
  if (/\b(consistent|consistently|steady|regular|every\s+time|keeps?\s+up|keeping\s+up)\b/.test(low)) {
    ind.resp_1 = 5;
    ind.hol_1 = 5;
    ind.wis_3 = 5;
    ind.respct_3 = Math.max(ind.respct_3 || 4, 5);
    reasons.push('Consistent habit → Resp/Engagement 5');
  }

  if (/\b(clean|neat|tidy|organized|well\s+organized|clear\s+layout|good\s+layout|well\s+named|legible)\b/.test(low)) {
    ind.self_2 = 5;
    ind.respct_1 = 5;
    ind.wis_4 = Math.max(ind.wis_4 || 3, 4);
    reasons.push('Clean work → Naming/Lab care 5');
  }

  if (/\b(messy|untidy|disorganized|sloppy|unclear|hard\s+to\s+read|wrong\s+name|bad\s+naming)\b/.test(low)) {
    ind.self_2 = clamp15(Math.min(ind.self_2, 2));
    ind.respct_1 = clamp15(Math.min(ind.respct_1, 3));
    reasons.push('Messy / naming → Self-Expr 2');
  }

  if (/\b(no\s+notebook|forgot\s+notebook|without\s+notebook|missing\s+notebook|no\s+book|just\s+paper|loose\s+paper|on\s+paper\s+only|scrap\s+paper|no\s+file)\b/.test(low)) {
    ind.resp_1 = clamp15(Math.min(ind.resp_1, 2));
    ind.respct_3 = clamp15(Math.min(ind.respct_3, 2));
    ind.self_2 = clamp15(Math.min(ind.self_2, 2));
    reasons.push('No notebook / loose paper → Prep & Layout 2');
  }

  if (/\b(late|overdue|delayed|behind)\b/.test(low)) {
    ind.resp_1 = clamp15(Math.min(ind.resp_1, 2));
    reasons.push('Late → Timeliness 2');
  }

  if (/\b(creative|imaginative|bonus|extra|impressive|original|detailed)\b/.test(low)) {
    ind.hol_2 = 5;
    ind.hol_3 = 5;
    reasons.push('Creative / extra effort → Holistic 5');
  }

  if (/\b(focused|engaged|attentive|on\s+task|hardworking|hard\s+working|diligent)\b/.test(low)) {
    ind.hol_1 = 5;
    ind.respct_4 = 5;
    reasons.push('Focused → Engagement & Respect 5');
  }

  if (/\b(distracted|off\s+task|talking|games|gaming|youtube|phone|chatting|disruptive)\b/.test(low)) {
    ind.hol_1 = clamp15(Math.min(ind.hol_1, 2));
    ind.respct_4 = clamp15(Math.min(ind.respct_4, 2));
    reasons.push('Off-task / distracted → Respect/Focus 2');
  }

  if (/\b(helpful|helped|teamwork|collaborat|kind|encourag)\b/.test(low)) {
    ind.respct_2 = 5;
    reasons.push('Helpful / kind → Respect 5');
  }

  if (/\b(copied|copying|plagiar|cheat|not\s+own|ai\s+generated|paste)\b/.test(low)) {
    ind.self_3 = 1;
    ind.resp_3 = 1;
    reasons.push('Integrity concern → Originality 1');
  }

  if (/\b(independent|independently|on\s+their\s+own|own\s+work)\b/.test(low)) {
    ind.self_3 = 5;
    ind.resp_3 = Math.max(ind.resp_3 || 4, 4);
    reasons.push('Independent → Originality 5');
  }

  if (/\b(improved|improvement|fixed|revised|corrected|better\s+than)\b/.test(low)) {
    ind.resp_4 = 5;
    ind.hol_4 = 5;
    reasons.push('Shows revision → Revision/Reflection 5');
  }

  if (/\b(needs?\s+help|needed\s+help|struggled|heavy\s+support|guided)\b/.test(low)) {
    ind.wis_2 = clamp15(Math.min(ind.wis_2, 2));
    ind.wis_3 = clamp15(Math.min(ind.wis_3, 2));
    reasons.push('Needs help → Logic/Application 2');
  }

  if (/\b(login\s+issue|forgot\s+password|wrong\s+folder|didn'?t\s+follow)\b/.test(low)) {
    ind.respct_3 = clamp15(Math.min(ind.respct_3, 2));
    ind.self_4 = clamp15(Math.min(ind.self_4, 3));
    reasons.push('Setup / instructions → Login/Rules 2');
  }

  return {
    status,
    indicators: ind,
    score100: computeTotalCv100(ind, band),
    reasons,
  };
}

function detectCvGrade(text: string): CoreValuesGrade | null {
  const m = text.match(/\b(?:grade|g)\s*(10|9|8|5|4|3|2)\b/i);
  if (m) return `G${m[1]}` as CoreValuesGrade;
  return null;
}

function detectCategory(text: string): AssessmentCategory {
  const low = text.toLowerCase();
  if (/\b(mid\s*term|final\s*exam|semester\s*exam)\b/.test(low)) return 'Mid Term/Final Exam';
  if (/\b(unit\s*test|chapter\s*test|quiz|exam)\b/.test(low)) return 'Unit tests';
  if (/\b(homework|hw)\b/.test(low)) return 'Homework';
  return 'Core Values';
}

function isMetadataHeaderLine(line: string): boolean {
  const hasGrade = /\b(?:grade|g)\s*(10|9|8|5|4|3|2)\b/i.test(line);
  const hasCategory = /\b(core\s*values?|homework|unit\s*tests?|notebook\s*-?\s*checks?|checks?|tasks?|mid\s*term|final\s*exam)\b/i.test(
    line
  );
  return hasGrade && hasCategory;
}

function isOtherNotSubmittedLine(line: string): boolean {
  const low = line.toLowerCase();
  return /\b(other|others|rest|everyone\s+else|remaining|all\s+other)\b/.test(low) &&
    /\b(not\s+submitted|did\s*n[o']?t\s+submit|missing|haven'?t\s+submitted|no\s+submission|except|incomplete|not\s+done)\b/.test(low);
}

/**
 * Parse a free-form classroom/marking note block into structured student rows
 * with pre-filled 5x4 ICT Core Values indicator scores ready to sharpen.
 */
export function parseClassNotes(
  rawText: string,
  options: {
    fallbackGrade: CoreValuesGrade;
    roster: SchoologyStudent[];
    aliases: Record<string, string>;
    defaultUnsubmittedToZero?: boolean;
  }
): ParsedClassNotesResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const detectedGrade = detectCvGrade(rawText);
  const activeGrade = detectedGrade || options.fallbackGrade;
  const band = getBandForGrade(activeGrade);
  const detectedCategory = detectCategory(rawText);
  const defaultDate = new Date().toISOString().slice(0, 10);

  let detectedTaskName = '';
  let restNotSubmittedDetected = false;
  const mentionedRows: ParsedStudentNoteRow[] = [];
  const matchedStudentKeys = new Set<string>();
  const unmatchedTokens: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check "Other students have not submitted except these names"
    if (isOtherNotSubmittedLine(line)) {
      restNotSubmittedDetected = true;
      continue;
    }

    // Header line describing grade/category (e.g. "Notebook - checks - Grade 10 - Core Value tasks")
    if (isMetadataHeaderLine(line) && !detectedTaskName) {
      continue;
    }

    // Detect delimiter between student name(s) and note comment
    // Supports: "Roy , Diane , Lexi - Well done - keeping consistent"
    //           "blair , - almost done , clean work"
    //           "Jude -  half done - no notebook just paper"
    //           "Liam: good work"
    const splitMatch = line.match(/^(.+?)\s*(?:[-–—]+|:)\s*(.+)$/);

    if (!splitMatch) {
      // No delimiter — treat early standalone line as task name (e.g. "Unit 6 ( Questions and Answers - Task )")
      if (!detectedTaskName && i <= 3) {
        detectedTaskName = line.replace(/\s+/g, ' ').trim();
      }
      continue;
    }

    const leftPart = splitMatch[1].trim().replace(/,+$/g, '').trim();
    const rightPart = splitMatch[2].trim();

    // Check if leftPart looks like a task title rather than student names (e.g. "Unit 6 ( Questions and Answers - Task )")
    const looksLikeTaskTitle =
      !detectedTaskName &&
      (/\b(unit|chapter|week|lesson|topic|module|task|lab|notebook|project|worksheet|activity|exercise|assignment|check)\b/i.test(
        leftPart
      ) ||
        /\b(task|questions|answers)\s*\)?$/i.test(rightPart));

    if (looksLikeTaskTitle) {
      detectedTaskName = line.replace(/\s+/g, ' ').trim();
      continue;
    }

    // Split leftPart into individual student tokens (comma, semicolon, "&", "and", or "/")
    const candidateTokens = leftPart
      .split(/\s*(?:,|;|&|\/|\band\b)\s*/i)
      .map((t) => t.replace(/^[-–—•*\d.)]+\s*/, '').trim())
      .filter((t) => t.length >= 2);

    if (candidateTokens.length === 0) continue;

    // Verify if tokens actually look like names (at least one matches roster, or line isn't clearly a title)
    const evaluated = evaluateNoteSnippet(rightPart, band);
    const gradeForLookup: Grade | null =
      activeGrade === 'G8' || activeGrade === 'G9' || activeGrade === 'G10'
        ? activeGrade
        : null;

    let anyMatched = false;
    const tempEntries: ParsedStudentNoteRow[] = [];

    for (const token of candidateTokens) {
      const matched = matchNoteStudentName(
        token,
        options.roster,
        options.aliases,
        gradeForLookup
      );
      if (matched) {
        anyMatched = true;
        if (matchedStudentKeys.has(matched.key)) {
          // Student mentioned twice -> keep the most recent note row or update existing
          const existingIdx = mentionedRows.findIndex((r) => r.studentKey === matched.key);
          if (existingIdx !== -1) {
            mentionedRows[existingIdx] = {
              ...mentionedRows[existingIdx],
              rawToken: token,
              status: evaluated.status,
              score100: evaluated.score100,
              indicators: { ...evaluated.indicators },
              note: rightPart,
              reasons: evaluated.reasons,
              includeInSave: evaluated.status !== 'absent',
            };
          }
          continue;
        }
        matchedStudentKeys.add(matched.key);
        tempEntries.push({
          id: `note_${matched.key}`,
          rawToken: token,
          studentKey: matched.key,
          matchedName: matched.fullName,
          isFromOtherNotSubmitted: false,
          status: evaluated.status,
          includeInSave: evaluated.status !== 'absent',
          score100: evaluated.score100,
          indicators: { ...evaluated.indicators },
          note: rightPart,
          reasons: evaluated.reasons,
        });
      } else {
        // Save as unmatched if the line appears to be student notes
        tempEntries.push({
          id: `note_unmatched_${normalizeText(token)}_${i}`,
          rawToken: token,
          studentKey: null,
          matchedName: null,
          isFromOtherNotSubmitted: false,
          status: evaluated.status,
          includeInSave: false,
          score100: evaluated.score100,
          indicators: { ...evaluated.indicators },
          note: rightPart,
          reasons: evaluated.reasons,
        });
      }
    }

    // If this was an early line with 0 matched students and looks like a title, capture as task name
    if (!anyMatched && !detectedTaskName && i <= 2) {
      detectedTaskName = line.replace(/\s+/g, ' ').trim();
      continue;
    }

    for (const entry of tempEntries) {
      if (!entry.studentKey) unmatchedTokens.push(entry.rawToken);
      mentionedRows.push(entry);
    }
  }

  // Fallback task name from header line if none isolated
  if (!detectedTaskName) {
    const headerFallback = lines.find((l) => isMetadataHeaderLine(l));
    detectedTaskName = headerFallback || `Class Notes Check (${defaultDate})`;
  }

  // Add remaining roster students as Not Submitted when requested/detected
  const remainingRows: ParsedStudentNoteRow[] = [];
  const defaultZero = options.defaultUnsubmittedToZero ?? true;
  if (restNotSubmittedDetected && options.roster.length > 0) {
    for (const student of options.roster) {
      if (matchedStudentKeys.has(student.key)) continue;
      remainingRows.push({
        id: `note_rest_${student.key}`,
        rawToken: '—',
        studentKey: student.key,
        matchedName: student.fullName,
        isFromOtherNotSubmitted: true,
        status: 'not_submitted',
        includeInSave: defaultZero,
        score100: defaultZero ? 0 : null,
        indicators: {},
        note: 'Not submitted',
        reasons: ['Not listed in submitted notes'],
      });
    }
  }

  return {
    detectedGrade,
    detectedCategory,
    detectedTaskName,
    detectedDate: defaultDate,
    restNotSubmittedDetected,
    rows: [...mentionedRows, ...remainingRows],
    unmatchedTokens,
  };
}

export const SAMPLE_CLASS_NOTE = `Notebook - checks - Grade 10 - Core Value tasks

Unit 6 ( Questions and Answers - Task )

Roy , Diane , Gemma , LExi , Stephy - Well done - keeping consistent with their work

Other students have not submitted except these names
blair , - almost done , clean work

Jude - half done - no notebook just paper`;
