import {
  Grade,
  GRADES,
  MasterStudent,
  MatchResult,
  SchoologyStudent,
} from '../types/grader';

/**
 * Normalize any free-text name or identifier for stable alias lookup and comparison.
 */
export function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Normalize a raw alias key (preserves exact lowercased/trimmed string for alias memory).
 */
export function normalizeAliasKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Parse Grade (G8 / G9 / G10) from strings like:
 * "Grade 8 - CSS Work", "Grade 10- Unit 5 Tasks", "G9", "10", "Grade 9"
 */
export function detectGradeFromString(input: string): Grade | null {
  if (!input) return null;
  const s = input.trim();
  if (/\b(grade\s*10|g\s*10|^10$)\b/i.test(s) || /grade\s*10/i.test(s) || /\(g?10\)/i.test(s)) {
    return 'G10';
  }
  if (/\b(grade\s*9|g\s*9|^9$|^09$)\b/i.test(s) || /grade\s*9/i.test(s) || /\(g?9\)/i.test(s)) {
    return 'G9';
  }
  if (/\b(grade\s*8|g\s*8|^8$|^08$)\b/i.test(s) || /grade\s*8/i.test(s) || /\(g?8\)/i.test(s)) {
    return 'G8';
  }
  return null;
}

/**
 * Parse the Lab Website's structured student tag format:
 *   "Student_ID - CalledName (Grade)"
 *   e.g. "WZFS290117 - Diane (G10)" or "WZFS300012 - Alex (Grade 8)"
 */
export function parseStructuredLabTag(raw: string): {
  studentId: string;
  calledName: string;
  grade: Grade | null;
} | null {
  const match = raw.trim().match(/^([A-Za-z0-9_-]{3,})\s*-\s*(.+?)\s*\(([^)]+)\)$/);
  if (!match) return null;
  const [, studentId, calledName, gradeRaw] = match;
  return {
    studentId: studentId.trim(),
    calledName: calledName.trim(),
    grade: detectGradeFromString(gradeRaw),
  };
}

/**
 * Remove trailing/embedded grade indicators like "G10", "Grade 9", "10" from free-text names.
 */
function stripGradeTokens(raw: string): string {
  return normalizeText(
    raw
      .replace(/\(g?\s*(8|9|10)\)/gi, ' ')
      .replace(/\bgrade\s*(8|9|10)\b/gi, ' ')
      .replace(/\bg(8|9|10)\b/gi, ' ')
      .replace(/\b(8|9|10)\b$/gi, ' ')
  );
}

/**
 * Levenshtein edit distance for fuzzy name scoring.
 */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const dist = levenshtein(a, b);
  return 1 - dist / Math.max(a.length, b.length);
}

/**
 * Build searchable candidate names for a student record.
 */
function getStudentNameVariants(student: SchoologyStudent): string[] {
  const variants = new Set<string>();
  const add = (v?: string) => {
    if (!v) return;
    const n = normalizeText(v);
    if (n.length >= 2) variants.add(n);
  };

  add(student.fullName);
  add(`${student.firstName} ${student.lastName}`);
  add(`${student.lastName} ${student.firstName}`);
  add(student.firstName);
  add(student.calledName);
  if (student.calledName && student.lastName) {
    add(`${student.calledName} ${student.lastName}`);
    add(`${student.lastName} ${student.calledName}`);
  }
  add(student.masterFullName);
  add(student.username);
  if (student.email) {
    add(student.email.split('@')[0]);
  }
  return Array.from(variants);
}

/**
 * Cross-map a Master Student List onto per-grade Schoology rosters.
 * Matches by Unique User ID == New ID, username == email prefix, or name overlap.
 */
export function crossMapMasterList(
  rosters: Record<Grade, SchoologyStudent[]>,
  masterList: MasterStudent[]
): {
  rosters: Record<Grade, SchoologyStudent[]>;
  matchedCount: number;
} {
  if (!masterList.length) {
    return { rosters, matchedCount: 0 };
  }

  let matchedCount = 0;
  const updatedRosters: Record<Grade, SchoologyStudent[]> = {
    G8: [],
    G9: [],
    G10: [],
  };

  for (const grade of GRADES) {
    const gradeMasters = masterList.filter((m) => m.grade === grade);
    const pool = gradeMasters.length > 0 ? gradeMasters : masterList;

    updatedRosters[grade] = rosters[grade].map((student) => {
      const sId = student.uniqueUserId.trim().toLowerCase();
      const sUser = student.username.trim().toLowerCase();
      const sFull = normalizeText(student.fullName);
      const sFirst = normalizeText(student.firstName);
      const sLast = normalizeText(student.lastName);

      // 1. Direct ID match
      let match = pool.find(
        (m) => sId && m.newId && m.newId.trim().toLowerCase() === sId
      );

      // 2. Email prefix == Schoology username
      if (!match && sUser) {
        match = pool.find((m) => {
          const emailPrefix = m.email.trim().toLowerCase().split('@')[0];
          return emailPrefix && emailPrefix === sUser;
        });
      }

      // 3. Name matching (Full Name, CalledName + Last Name, First + Last)
      if (!match) {
        let bestScore = 0;
        let bestMaster: MasterStudent | undefined;

        for (const m of pool) {
          const mFull = normalizeText(m.fullName);
          const mCalled = normalizeText(m.calledName);
          const mTokens = new Set([...mFull.split(' '), ...mCalled.split(' ')].filter(Boolean));
          const sTokens = [sFirst, sLast].filter(Boolean);

          let score = 0;
          if (mFull === sFull) {
            score = 1.0;
          } else if (mCalled && sFirst && mCalled === sFirst && mFull.includes(sLast)) {
            score = 0.96;
          } else if (sTokens.length >= 2 && sTokens.every((t) => mTokens.has(t))) {
            score = 0.93;
          } else if (
            mCalled &&
            sLast &&
            (normalizeText(`${mCalled} ${sLast}`) === sFull ||
              (sFirst === mCalled && similarity(mFull, sFull) > 0.6))
          ) {
            score = 0.88;
          } else {
            const sim = Math.max(
              similarity(sFull, mFull),
              mCalled ? similarity(sFirst, mCalled) * (mFull.includes(sLast) ? 0.95 : 0.6) : 0
            );
            score = sim;
          }

          if (score > bestScore) {
            bestScore = score;
            bestMaster = m;
          }
        }

        if (bestMaster && bestScore >= 0.78) {
          match = bestMaster;
        }
      }

      if (match) {
        matchedCount++;
        return {
          ...student,
          newId: match.newId || student.newId,
          calledName: match.calledName || student.calledName,
          email: match.email || student.email,
          masterFullName: match.fullName || student.masterFullName,
        };
      }
      return student;
    });
  }

  return { rosters: updatedRosters, matchedCount };
}

/**
 * Multi-tier Auto-Mapping Engine for matching a raw upload student string to a roster student.
 * Priority:
 *  1. Structured Lab Website Tag: "Student_ID - CalledName (Grade)" -> 100% instant match
 *  2. Future-Proof Raw ID Match: contains Unique User ID or New ID -> 100% instant match
 *  3. Confirmed Alias Memory: saved in localStorage / OneDrive -> 100% confirmed match
 *  4. Exact Name / Username Match -> 98% match
 *  5. Fuzzy Token + Swapped Name + Levenshtein Match -> suggested match with confidence
 */
export function matchRawStudentName(
  rawName: string,
  allStudents: SchoologyStudent[],
  aliases: Record<string, string>,
  preferredGrade?: Grade | null
): MatchResult {
  const trimmed = rawName.trim();
  const aliasKey = normalizeAliasKey(trimmed);

  // Narrow pool when grade is known, but keep full list for ID/alias fallback
  const gradePool = preferredGrade
    ? allStudents.filter((s) => s.grade === preferredGrade)
    : allStudents;
  const searchPool = gradePool.length > 0 ? gradePool : allStudents;

  // Helper to find student by ID across all students (preferring gradePool)
  const findById = (idCandidate: string): SchoologyStudent | undefined => {
    const target = idCandidate.trim().toLowerCase();
    if (!target) return undefined;
    return (
      searchPool.find(
        (s) =>
          (s.uniqueUserId && s.uniqueUserId.trim().toLowerCase() === target) ||
          (s.newId && s.newId.trim().toLowerCase() === target)
      ) ||
      allStudents.find(
        (s) =>
          (s.uniqueUserId && s.uniqueUserId.trim().toLowerCase() === target) ||
          (s.newId && s.newId.trim().toLowerCase() === target)
      )
    );
  };

  // Tier 1: Structured Lab Website Tag "Student_ID - CalledName (Grade)"
  const structured = parseStructuredLabTag(trimmed);
  if (structured) {
    const byId = findById(structured.studentId);
    if (byId) {
      return {
        studentKey: byId.key,
        student: byId,
        confidence: 100,
        method: 'structured_tag',
        parsedTagId: structured.studentId,
        parsedTagCalledName: structured.calledName,
        parsedTagGrade: structured.grade,
        needsConfirmation: false,
      };
    }
    // Even if ID was blank in Schoology, check CalledName in that grade
    const tagGradePool = structured.grade
      ? allStudents.filter((s) => s.grade === structured.grade)
      : searchPool;
    const calledNorm = normalizeText(structured.calledName);
    const byCalled = tagGradePool.find(
      (s) =>
        normalizeText(s.calledName || '') === calledNorm ||
        normalizeText(s.firstName) === calledNorm ||
        normalizeText(s.fullName) === calledNorm
    );
    if (byCalled) {
      return {
        studentKey: byCalled.key,
        student: byCalled,
        confidence: 99,
        method: 'structured_tag',
        parsedTagId: structured.studentId,
        parsedTagCalledName: structured.calledName,
        parsedTagGrade: structured.grade,
        needsConfirmation: false,
      };
    }
  }

  // Tier 2: Future-proof Direct ID rule (Unique User ID or New ID appears anywhere in rawName)
  const rawLower = trimmed.toLowerCase();
  const idMatch =
    searchPool.find(
      (s) =>
        (s.uniqueUserId &&
          s.uniqueUserId.trim().length >= 4 &&
          rawLower.includes(s.uniqueUserId.trim().toLowerCase())) ||
        (s.newId &&
          s.newId.trim().length >= 4 &&
          rawLower.includes(s.newId.trim().toLowerCase()))
    ) ||
    allStudents.find(
      (s) =>
        (s.uniqueUserId &&
          s.uniqueUserId.trim().length >= 4 &&
          rawLower.includes(s.uniqueUserId.trim().toLowerCase())) ||
        (s.newId &&
          s.newId.trim().length >= 4 &&
          rawLower.includes(s.newId.trim().toLowerCase()))
    );

  if (idMatch) {
    return {
      studentKey: idMatch.key,
      student: idMatch,
      confidence: 100,
      method: 'direct_id',
      needsConfirmation: false,
    };
  }

  // Tier 3: Confirmed Alias Memory
  const aliasedKey = aliases[aliasKey];
  if (aliasedKey) {
    const aliasedStudent = allStudents.find((s) => s.key === aliasedKey);
    if (aliasedStudent) {
      return {
        studentKey: aliasedStudent.key,
        student: aliasedStudent,
        confidence: 100,
        method: 'alias',
        needsConfirmation: false,
      };
    }
  }

  // Tier 4 & 5: Exact Name & Fuzzy Matching
  const cleanedRaw = stripGradeTokens(trimmed);
  const rawTokens = cleanedRaw.split(' ').filter((t) => t.length >= 2);
  const inlineGrade = detectGradeFromString(trimmed);
  const effectivePool =
    inlineGrade && allStudents.some((s) => s.grade === inlineGrade)
      ? allStudents.filter((s) => s.grade === inlineGrade)
      : searchPool;

  let bestStudent: SchoologyStudent | null = null;
  let bestScore = 0;
  let isExact = false;

  for (const student of effectivePool) {
    const variants = getStudentNameVariants(student);
    // Exact match against any normalized variant (e.g. "Stephanie Petrariu", "Jung Diane", "dianej")
    if (variants.includes(cleanedRaw)) {
      bestStudent = student;
      bestScore = 0.98;
      isExact = true;
      break;
    }

    // Token-based and fuzzy similarity
    const studentTokens = new Set(
      variants.flatMap((v) => v.split(' ')).filter((t) => t.length >= 2)
    );

    let studentBest = 0;

    // Overlap score for multi-word raw names (e.g. "Zhiyuan Gemma" matching "Gemma Lee")
    if (rawTokens.length > 0) {
      let matchedTokens = 0;
      for (const rt of rawTokens) {
        if (studentTokens.has(rt)) {
          matchedTokens += 1;
        } else {
          // Partial / fuzzy token hit
          for (const st of studentTokens) {
            if (similarity(rt, st) >= 0.82) {
              matchedTokens += 0.85;
              break;
            }
          }
        }
      }
      const tokenRatio = matchedTokens / Math.max(rawTokens.length, 2);
      if (matchedTokens >= 2) {
        studentBest = Math.max(studentBest, 0.91);
      } else if (matchedTokens >= 1) {
        // Check if matched token is a distinctive first/called name
        const firstOrCalledHit = rawTokens.some(
          (rt) =>
            rt === normalizeText(student.firstName) ||
            (student.calledName && rt === normalizeText(student.calledName))
        );
        studentBest = Math.max(studentBest, firstOrCalledHit ? 0.76 : 0.62 * tokenRatio + 0.2);
      }
    }

    // Whole-string Levenshtein against each variant
    for (const v of variants) {
      const sim = similarity(cleanedRaw, v);
      if (sim > studentBest) {
        studentBest = sim;
      }
    }

    if (studentBest > bestScore) {
      bestScore = studentBest;
      bestStudent = student;
    }
  }

  if (bestStudent && isExact) {
    return {
      studentKey: bestStudent.key,
      student: bestStudent,
      confidence: 98,
      method: 'exact_name',
      needsConfirmation: false,
    };
  }

  if (bestStudent && bestScore >= 0.64) {
    const conf = Math.min(95, Math.round(bestScore * 100));
    return {
      studentKey: bestStudent.key,
      student: bestStudent,
      confidence: conf,
      method: 'fuzzy',
      needsConfirmation: conf < 92,
    };
  }

  return {
    studentKey: null,
    student: null,
    confidence: 0,
    method: 'unmatched',
    parsedTagId: structured?.studentId,
    parsedTagCalledName: structured?.calledName,
    parsedTagGrade: structured?.grade,
    needsConfirmation: true,
  };
}

/**
 * Display label for a student (prefers CalledName + Last Name or Schoology Full Name).
 */
export function getStudentDisplayName(student: SchoologyStudent): string {
  if (student.calledName && student.calledName.toLowerCase() !== student.firstName.toLowerCase()) {
    return `${student.firstName} ${student.lastName} (${student.calledName})`;
  }
  return `${student.firstName} ${student.lastName}`.trim() || student.fullName;
}
