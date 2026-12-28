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
    .replace(/[_\-()[\].,/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalize a raw alias key (preserves exact lowercased/trimmed string for alias memory).
 */
export function normalizeAliasKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Parse Grade (G8 / G9 / G10) from strings like:
 * "Grade 8 - CSS Work", "Grade 10- Unit 5 Tasks", "G9", "NoahG9", "10", "Grade 9"
 */
export function detectGradeFromString(input: string): Grade | null {
  if (!input) return null;
  const s = input.trim();
  if (
    /\b(grade\s*10|g\s*10|^10$)\b/i.test(s) ||
    /grade\s*10/i.test(s) ||
    /\(g?10\)/i.test(s) ||
    /[a-z_]g10(?:\b|$|_)/i.test(s)
  ) {
    return 'G10';
  }
  if (
    /\b(grade\s*9|g\s*9|^9$|^09$)\b/i.test(s) ||
    /grade\s*9/i.test(s) ||
    /\(g?9\)/i.test(s) ||
    /[a-z_]g9(?:\b|$|_)/i.test(s)
  ) {
    return 'G9';
  }
  if (
    /\b(grade\s*8|g\s*8|^8$|^08$)\b/i.test(s) ||
    /grade\s*8/i.test(s) ||
    /\(g?8\)/i.test(s) ||
    /[a-z_]g8(?:\b|$|_)/i.test(s)
  ) {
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
 * Remove trailing/embedded grade indicators like "G10", "NoahG9", "Grade 9", "10" from free-text names.
 */
function stripGradeTokens(raw: string): string {
  return normalizeText(
    raw
      .replace(/\(g?\s*(8|9|10)\)/gi, ' ')
      .replace(/\bgrade\s*(8|9|10)\b/gi, ' ')
      .replace(/([a-z])g(8|9|10)(?=\b|_|$)/gi, '$1 ')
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
 * Canonicalize school IDs so formatting variants match cleanly:
 *   "WZFS310199"  -> "wzfs:31:199"
 *   "WZFS31199S1" -> "wzfs:31:199"
 *   "WZFS310096"  -> "wzfs:31:96"
 *   "WZFS31096"   -> "wzfs:31:96"
 */
export function canonicalStudentId(id?: string): string {
  if (!id) return '';
  const cleaned = id.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned || cleaned.includes('@')) return '';
  // Match prefix letters + 2-digit cohort + optional leading zeros + sequence digits + optional S1/S2 suffix
  const wzfsMatch = cleaned.match(/^([a-z]+)(\d{2})0*(\d+)(?:s\d+)?$/i);
  if (wzfsMatch) {
    const [, prefix, cohort, seq] = wzfsMatch;
    return `${prefix}:${cohort}:${seq}`;
  }
  return cleaned;
}

/**
 * Extract any nicknames inside parentheses, e.g.:
 *   "YouAi (Annie) Feng" -> ["annie"]
 *   "Jeongyeon (Chris) Lee" -> ["chris"]
 */
function extractParenthesizedNames(value?: string): string[] {
  if (!value) return [];
  const results: string[] = [];
  const regex = /\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(value)) !== null) {
    const inner = normalizeText(m[1]);
    if (inner.length >= 2 && !/^g?\d+$/.test(inner)) {
      results.push(inner);
    }
  }
  return results;
}

/**
 * Extract clean tokens from email/username/uniqueUserId-as-email (e.g. "eunbichoi.silvia2031@zhongshischool.org" -> ["eunbichoi", "silvia"])
 */
function extractHandleTokens(value?: string): string[] {
  if (!value) return [];
  const localPart = value.trim().toLowerCase().split('@')[0];
  return localPart
    .split(/[._\-\s]+/)
    .map((t) => t.replace(/\d+$/g, '').replace(/^\d+/g, ''))
    .filter((t) => t.length >= 3);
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
  add(`${student.firstName}${student.lastName}`);
  add(student.firstName);
  add(student.calledName);

  // Extract parenthesized nicknames like "YouAi (Annie) Feng" -> "annie", "annie feng"
  const nickNames = [
    ...extractParenthesizedNames(student.firstName),
    ...extractParenthesizedNames(student.fullName),
    ...extractParenthesizedNames(student.masterFullName),
  ];
  for (const nick of nickNames) {
    add(nick);
    if (student.lastName) {
      add(`${nick} ${student.lastName}`);
      add(`${student.lastName} ${nick}`);
    }
  }

  if (student.calledName && student.lastName) {
    add(`${student.calledName} ${student.lastName}`);
    add(`${student.lastName} ${student.calledName}`);
    add(`${student.calledName}${student.lastName}`);
  }
  add(student.masterFullName);
  add(student.username);
  if (student.email) {
    add(student.email.split('@')[0]);
    for (const tok of extractHandleTokens(student.email)) add(tok);
  }
  if (student.uniqueUserId && student.uniqueUserId.includes('@')) {
    for (const tok of extractHandleTokens(student.uniqueUserId)) add(tok);
  }
  if (student.username) {
    for (const tok of extractHandleTokens(student.username)) add(tok);
  }
  return Array.from(variants);
}

/**
 * Cross-map a Master Student List onto per-grade Schoology rosters.
 * Matches by Unique User ID == New ID (including canonical WZFS variants), username == email prefix, or name overlap.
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
      const sCanonId = canonicalStudentId(student.uniqueUserId);
      const sUser = student.username.trim().toLowerCase();
      const sFull = normalizeText(student.fullName);
      const sFirst = normalizeText(student.firstName);
      const sLast = normalizeText(student.lastName);
      const sNicks = extractParenthesizedNames(student.fullName);

      // 1. Direct or canonical ID match (e.g. WZFS31199S1 == WZFS310199)
      let match = pool.find((m) => {
        const mId = m.newId.trim().toLowerCase();
        if (sId && mId && mId === sId) return true;
        const mCanon = canonicalStudentId(m.newId);
        return Boolean(sCanonId && mCanon && sCanonId === mCanon);
      });

      // 2. Email prefix == Schoology username or Unique User ID email
      if (!match) {
        match = pool.find((m) => {
          const mEmail = m.email.trim().toLowerCase();
          if (!mEmail) return false;
          if (sId && sId === mEmail) return true;
          const emailPrefix = mEmail.split('@')[0];
          return Boolean(emailPrefix && (emailPrefix === sUser || emailPrefix === sId));
        });
      }

      // 3. Name matching (Full Name, parenthesized nickname, CalledName + Last Name, First + Last)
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
          } else if (mCalled && sNicks.includes(mCalled) && mFull.includes(sLast)) {
            score = 0.97;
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

function scorePool(
  cleanedRaw: string,
  rawTokens: string[],
  pool: SchoologyStudent[]
): { student: SchoologyStudent | null; score: number; isExact: boolean } {
  let bestStudent: SchoologyStudent | null = null;
  let bestScore = 0;
  let isExact = false;

  for (const student of pool) {
    const variants = getStudentNameVariants(student);
    if (variants.includes(cleanedRaw)) {
      return { student, score: 0.98, isExact: true };
    }

    const studentTokens = new Set(
      variants.flatMap((v) => v.split(' ')).filter((t) => t.length >= 2)
    );

    let studentBest = 0;

    if (rawTokens.length > 0) {
      let matchedTokens = 0;
      for (const rt of rawTokens) {
        if (studentTokens.has(rt)) {
          matchedTokens += 1;
        } else {
          for (const st of studentTokens) {
            if (similarity(rt, st) >= 0.84) {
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
        const nickNames = extractParenthesizedNames(student.fullName);
        const firstOrCalledHit = rawTokens.some(
          (rt) =>
            rt === normalizeText(student.firstName) ||
            nickNames.includes(rt) ||
            (student.calledName && rt === normalizeText(student.calledName))
        );
        studentBest = Math.max(
          studentBest,
          firstOrCalledHit ? 0.84 : 0.62 * tokenRatio + 0.2
        );
      }
    }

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

  return { student: bestStudent, score: bestScore, isExact };
}

/**
 * Multi-tier Auto-Mapping Engine for matching a raw upload student string to a roster student.
 * Priority:
 *  1. Structured Lab Website Tag: "Student_ID - CalledName (Grade)" -> 100% instant match
 *  2. Future-Proof Raw ID Match: contains Unique User ID or New ID -> 100% instant match
 *  3. Confirmed Alias Memory: saved in localStorage / OneDrive -> 100% confirmed match
 *  4. Exact Name / Username Match (respecting inline grade or cross-grade lookup) -> 98% match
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

  // Narrow pool when grade is known, but keep full list for ID/alias/cross-grade fallback
  const gradePool = preferredGrade
    ? allStudents.filter((s) => s.grade === preferredGrade)
    : allStudents;
  const searchPool = gradePool.length > 0 ? gradePool : allStudents;

  const matchesStudentId = (s: SchoologyStudent, rawId: string, canonId: string): boolean => {
    const sUid = s.uniqueUserId.trim().toLowerCase();
    const sNew = (s.newId || '').trim().toLowerCase();
    if (sUid === rawId || (sNew && sNew === rawId)) return true;
    if (canonId) {
      if (canonicalStudentId(s.uniqueUserId) === canonId) return true;
      if (s.newId && canonicalStudentId(s.newId) === canonId) return true;
    }
    return false;
  };

  const findById = (idCandidate: string): SchoologyStudent | undefined => {
    const target = idCandidate.trim().toLowerCase();
    if (!target) return undefined;
    const canonTarget = canonicalStudentId(target);
    return (
      searchPool.find((s) => matchesStudentId(s, target, canonTarget)) ||
      allStudents.find((s) => matchesStudentId(s, target, canonTarget))
    );
  };

  // Tier 1: Structured Lab Website Tag "Student_ID - CalledName (Grade)"
  const structured = parseStructuredLabTag(trimmed);
  if (structured) {
    // 1a. Exact or canonical ID match (e.g. WZFS310199 <-> WZFS31199S1)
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

    // 1b. Check Confirmed Alias Memory before fuzzy fallback
    const aliasedFromTag = aliases[aliasKey];
    if (aliasedFromTag) {
      const aliasedStudent = allStudents.find((s) => s.key === aliasedFromTag);
      if (aliasedStudent) {
        return {
          studentKey: aliasedStudent.key,
          student: aliasedStudent,
          confidence: 100,
          method: 'alias',
          parsedTagId: structured.studentId,
          parsedTagCalledName: structured.calledName,
          parsedTagGrade: structured.grade,
          needsConfirmation: false,
        };
      }
    }

    // 1c. Match CalledName against firstName, calledName, parenthesized nickname "(Annie)"/"(Chris)", or email/username token ("silvia")
    const tagGradePool = structured.grade
      ? allStudents.filter((s) => s.grade === structured.grade)
      : searchPool;
    const calledNorm = normalizeText(structured.calledName);

    const exactCalledMatches = tagGradePool.filter((s) => {
      const nicks = extractParenthesizedNames(s.fullName);
      const handleTokens = [
        ...extractHandleTokens(s.email),
        ...extractHandleTokens(s.username),
        ...extractHandleTokens(s.uniqueUserId),
      ];
      return (
        normalizeText(s.calledName || '') === calledNorm ||
        normalizeText(s.firstName) === calledNorm ||
        normalizeText(s.fullName) === calledNorm ||
        nicks.includes(calledNorm) ||
        handleTokens.includes(calledNorm)
      );
    });

    if (exactCalledMatches.length === 1) {
      const matched = exactCalledMatches[0];
      return {
        studentKey: matched.key,
        student: matched,
        confidence: 99,
        method: 'structured_tag',
        parsedTagId: structured.studentId,
        parsedTagCalledName: structured.calledName,
        parsedTagGrade: structured.grade,
        needsConfirmation: false,
      };
    }

    // 1d. Close spelling match on CalledName inside that grade (e.g., "Silvia" <-> "Shilvia", "Siah" <-> "Sia")
    let bestCalledStudent: SchoologyStudent | null = null;
    let bestCalledSim = 0;
    let secondBestCalledSim = 0;
    if (calledNorm.length >= 3) {
      for (const s of tagGradePool) {
        const candidates = [
          normalizeText(s.firstName),
          normalizeText(s.calledName || ''),
          ...extractParenthesizedNames(s.fullName),
          ...extractHandleTokens(s.email),
          ...extractHandleTokens(s.uniqueUserId),
        ].filter((c) => c.length >= 3);
        let studentBest = 0;
        for (const c of candidates) {
          const sim = similarity(calledNorm, c);
          if (sim > studentBest) studentBest = sim;
        }
        if (studentBest > bestCalledSim) {
          secondBestCalledSim = bestCalledSim;
          bestCalledSim = studentBest;
          bestCalledStudent = s;
        } else if (studentBest > secondBestCalledSim) {
          secondBestCalledSim = studentBest;
        }
      }
    }

    const isClearUniqueSpelling =
      bestCalledSim >= 0.82 ||
      (bestCalledSim >= 0.75 && bestCalledSim - secondBestCalledSim >= 0.25);

    if (bestCalledStudent && isClearUniqueSpelling) {
      return {
        studentKey: bestCalledStudent.key,
        student: bestCalledStudent,
        confidence: Math.round(bestCalledSim * 100),
        method: 'structured_tag',
        parsedTagId: structured.studentId,
        parsedTagCalledName: structured.calledName,
        parsedTagGrade: structured.grade,
        needsConfirmation: false,
      };
    }
  }

  // Tier 2: Future-proof Direct ID rule (Unique User ID, New ID, or canonical WZFS ID appears in rawName)
  const rawLower = trimmed.toLowerCase();
  const rawIdTokens = (trimmed.match(/[A-Za-z]{2,}\d{4,}[A-Za-z0-9]*/g) || [])
    .map((tok) => canonicalStudentId(tok))
    .filter(Boolean);

  const matchesRawId = (s: SchoologyStudent): boolean => {
    if (
      (s.uniqueUserId &&
        s.uniqueUserId.trim().length >= 4 &&
        rawLower.includes(s.uniqueUserId.trim().toLowerCase())) ||
      (s.newId &&
        s.newId.trim().length >= 4 &&
        rawLower.includes(s.newId.trim().toLowerCase()))
    ) {
      return true;
    }
    if (rawIdTokens.length > 0) {
      const sUidCanon = canonicalStudentId(s.uniqueUserId);
      const sNewCanon = canonicalStudentId(s.newId);
      return rawIdTokens.some(
        (tok) => (sUidCanon && sUidCanon === tok) || (sNewCanon && sNewCanon === tok)
      );
    }
    return false;
  };

  const idMatch = searchPool.find(matchesRawId) || allStudents.find(matchesRawId);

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

  // Tier 4 & 5: Exact Name & Fuzzy Matching (with smart cross-grade check!)
  const cleanedRaw = structured ? normalizeText(structured.calledName) : stripGradeTokens(trimmed);
  const rawTokens = cleanedRaw.split(' ').filter((t) => t.length >= 2);
  const inlineGrade = structured?.grade || detectGradeFromString(trimmed);

  // If the student explicitly wrote "G9" / "G10" / "G8" in their name, search that grade first
  const primaryPool =
    inlineGrade && allStudents.some((s) => s.grade === inlineGrade)
      ? allStudents.filter((s) => s.grade === inlineGrade)
      : searchPool;

  let best = scorePool(cleanedRaw, rawTokens, primaryPool);

  // If primary pool didn't produce a strong match (>= 0.90), also check ALL grades
  // so e.g. a Grade 9 student ("Marcus Park") who uploaded into a Grade 8 folder isn't wrongly matched to "Mary Park" in G8!
  if (!best.isExact && best.score < 0.9 && primaryPool.length < allStudents.length) {
    const globalBest = scorePool(cleanedRaw, rawTokens, allStudents);
    if (globalBest.isExact || globalBest.score > best.score + 0.06) {
      best = globalBest;
    }
  }

  if (best.student && best.isExact) {
    return {
      studentKey: best.student.key,
      student: best.student,
      confidence: 98,
      method: 'exact_name',
      needsConfirmation: false,
    };
  }

  if (best.student && best.score >= 0.64) {
    const conf = Math.min(95, Math.round(best.score * 100));
    return {
      studentKey: best.student.key,
      student: best.student,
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

/**
 * Resolve a student name from AY2026-27_Marks_Log.xlsx (often a short first/called name
 * like "Roy", "Noah", "Diane", or "Stephanie") to its canonical student record in the
 * matching grade's Schoology roster so Marks History and Excel deduplication merge them
 * into a single row instead of showing duplicates.
 *
 * Designed conservatively so genuinely unmatched students (or ambiguous same-first-name
 * pairs) are left unmerged rather than attached to the wrong person.
 */
export function resolveMarksLogStudent(
  rawName: string,
  gradeRoster: SchoologyStudent[],
  aliases: Record<string, string>,
  grade?: Grade | null
): SchoologyStudent | null {
  const trimmed = rawName.trim();
  if (!trimmed || gradeRoster.length === 0) return null;

  const normRaw = normalizeText(trimmed);
  if (!normRaw) return null;

  // 1. Exact fullName match
  const exactFull = gradeRoster.find((s) => normalizeText(s.fullName) === normRaw);
  if (exactFull) return exactFull;

  // 2. Direct / canonical ID match
  const canonRaw = canonicalStudentId(trimmed);
  const byId = gradeRoster.find((s) => {
    const uid = s.uniqueUserId.trim().toLowerCase();
    const nid = (s.newId || '').trim().toLowerCase();
    const rawLow = trimmed.toLowerCase();
    if ((uid && uid === rawLow) || (nid && nid === rawLow)) return true;
    if (canonRaw && canonRaw.includes(':')) {
      return (
        canonicalStudentId(s.uniqueUserId) === canonRaw ||
        (s.newId ? canonicalStudentId(s.newId) === canonRaw : false)
      );
    }
    return false;
  });
  if (byId) return byId;

  // 3. Confirmed Alias Memory (check exact raw string, normalized raw, and raw + grade)
  const aliasCandidates = [
    normalizeAliasKey(trimmed),
    normRaw,
    grade ? normalizeAliasKey(`${trimmed} ${grade}`) : '',
  ].filter(Boolean);
  for (const key of aliasCandidates) {
    const mappedKey = aliases[key];
    if (mappedKey) {
      const found = gradeRoster.find((s) => s.key === mappedKey);
      if (found) return found;
    }
  }

  // Also check if any existing alias entry whose cleaned name matches normRaw points to a student in this grade
  const aliasHits = new Set<string>();
  for (const [aKey, studentKey] of Object.entries(aliases)) {
    if (!gradeRoster.some((s) => s.key === studentKey)) continue;
    const cleanedAlias = stripGradeTokens(aKey);
    if (cleanedAlias === normRaw) {
      aliasHits.add(studentKey);
    } else {
      const parsed = parseStructuredLabTag(aKey);
      if (parsed && normalizeText(parsed.calledName) === normRaw) {
        aliasHits.add(studentKey);
      }
    }
  }
  if (aliasHits.size === 1) {
    const onlyKey = Array.from(aliasHits)[0];
    const found = gradeRoster.find((s) => s.key === onlyKey);
    if (found) return found;
  }

  // 4. Unique match on firstName, calledName, masterFullName, parenthesized nickname, or full-name variant
  const directShortMatches = gradeRoster.filter((s) => {
    const nicks = [
      ...extractParenthesizedNames(s.firstName),
      ...extractParenthesizedNames(s.lastName),
      ...extractParenthesizedNames(s.fullName),
      ...extractParenthesizedNames(s.masterFullName),
    ];
    const firstNoParens = normalizeText(s.firstName.replace(/\([^)]*\)/g, ' '));
    const lastNoParens = normalizeText(s.lastName.replace(/\([^)]*\)/g, ' '));
    const fullNoParens = normalizeText(s.fullName.replace(/\([^)]*\)/g, ' '));
    const calledLast =
      s.calledName && lastNoParens ? normalizeText(`${s.calledName} ${lastNoParens}`) : '';
    const lastFirst = normalizeText(`${s.lastName} ${s.firstName}`);
    const firstWords = firstNoParens.split(' ').filter((w) => w.length >= 2);
    const emailTokens = [
      ...extractHandleTokens(s.email),
      ...(s.uniqueUserId.includes('@') ? extractHandleTokens(s.uniqueUserId) : []),
    ];

    return (
      normalizeText(s.firstName) === normRaw ||
      firstNoParens === normRaw ||
      fullNoParens === normRaw ||
      lastFirst === normRaw ||
      normalizeText(s.calledName || '') === normRaw ||
      normalizeText(s.masterFullName || '') === normRaw ||
      (calledLast !== '' && calledLast === normRaw) ||
      nicks.includes(normRaw) ||
      (normRaw.length >= 3 && firstWords.includes(normRaw)) ||
      (normRaw.length >= 3 && emailTokens.includes(normRaw))
    );
  });
  if (directShortMatches.length === 1) {
    return directShortMatches[0];
  }

  // 5. Distinct multi-token exact subset & given+surname matching
  // Handles:
  //   "Enzo Carussi"          -> "Enzo ENZO HERVE CARUSSI" (100% token subset)
  //   "Leo Song"              -> "Leo RIHI SONG"           (100% token subset)
  //   "Jihu (Kim Jihu)"       -> "Jihu Kim"                (100% token subset; avoids "Marcus Jihu Park")
  //   "Ben (Gyuwon Ko)"       -> "Ben Ko"                  (given "ben" + surname "ko")
  //   "Oscar (Kim Beomgeun)"  -> "Oscar Kim"               (given "oscar" + surname "kim")
  //   "Lucas (Lee Yejun)"     -> "Lucas Lee"               (given "lucas" + surname "lee")
  //   "Sehyun Park (Kai)"     -> "Kai Park"                (given "kai" + surname "park")
  const rawTokens = normRaw.split(' ').filter((t) => t.length >= 2);
  const distinctRawTokens = Array.from(new Set(rawTokens));

  if (distinctRawTokens.length >= 2) {
    const rawInsideParens = extractParenthesizedNames(trimmed).flatMap((p) =>
      p.split(' ').filter((t) => t.length >= 2)
    );
    const rawOutsideParens = normalizeText(trimmed.replace(/\([^)]*\)/g, ' '))
      .split(' ')
      .filter((t) => t.length >= 2);

    const buildStudentTokenSets = (s: SchoologyStudent) => {
      const fullTokens = new Set<string>();
      const givenTokens = new Set<string>();
      const lastTokens = new Set<string>();

      const addTo = (set: Set<string>, val?: string) => {
        if (!val) return;
        for (const t of normalizeText(val).split(' ')) {
          if (t.length >= 2) set.add(t);
        }
      };

      addTo(fullTokens, s.fullName);
      addTo(fullTokens, s.firstName);
      addTo(fullTokens, s.lastName);
      addTo(fullTokens, s.calledName);
      addTo(fullTokens, s.masterFullName);
      for (const tok of extractHandleTokens(s.email)) fullTokens.add(tok);
      if (s.uniqueUserId.includes('@')) {
        for (const tok of extractHandleTokens(s.uniqueUserId)) fullTokens.add(tok);
      }

      addTo(givenTokens, s.firstName);
      addTo(givenTokens, s.calledName);
      for (const n of [
        ...extractParenthesizedNames(s.firstName),
        ...extractParenthesizedNames(s.lastName),
        ...extractParenthesizedNames(s.fullName),
        ...extractParenthesizedNames(s.masterFullName),
      ]) {
        addTo(givenTokens, n);
        addTo(fullTokens, n);
      }

      const lastClean = normalizeText(s.lastName.replace(/\([^)]*\)/g, ' '));
      if (lastClean) {
        for (const t of lastClean.split(' ')) {
          if (t.length >= 2) lastTokens.add(t);
        }
      } else {
        const fullCleanToks = normalizeText(s.fullName.replace(/\([^)]*\)/g, ' '))
          .split(' ')
          .filter((t) => t.length >= 2);
        if (fullCleanToks.length >= 2) {
          lastTokens.add(fullCleanToks[fullCleanToks.length - 1]);
        }
      }

      // If fullName has >= 2 words and givenTokens has no overlap with outside/inside, keep first word of fullName too
      const fullWords = normalizeText(s.fullName.replace(/\([^)]*\)/g, ' '))
        .split(' ')
        .filter((t) => t.length >= 2);
      if (fullWords.length >= 1) givenTokens.add(fullWords[0]);

      return { fullTokens, givenTokens, lastTokens };
    };

    const scored = gradeRoster.map((s) => {
      const { fullTokens, givenTokens, lastTokens } = buildStudentTokenSets(s);
      const matchedDistinct = distinctRawTokens.filter((t) => fullTokens.has(t));
      const allRawMatched = matchedDistinct.length === distinctRawTokens.length;
      const hasGivenMatch = distinctRawTokens.some((t) => givenTokens.has(t));
      const hasLastMatch = distinctRawTokens.some((t) => lastTokens.has(t));
      // Extra tie-break signal: does the raw outside/inside text hit a given token directly?
      const outsideOrInsideGivenHit =
        rawOutsideParens.some((t) => givenTokens.has(t)) ||
        rawInsideParens.some((t) => givenTokens.has(t));

      return {
        student: s,
        matchedCount: matchedDistinct.length,
        allRawMatched,
        hasGivenMatch,
        hasLastMatch,
        outsideOrInsideGivenHit,
      };
    });

    // 5a. Every distinct token from rawName appears in this student's record
    const fullSubsetMatches = scored.filter((c) => c.allRawMatched);
    if (fullSubsetMatches.length === 1) {
      return fullSubsetMatches[0].student;
    }

    // 5b. Both a given-name/nickname token AND a surname token match (e.g. "Oscar (Kim Beomgeun)" -> "Oscar Kim")
    const givenAndLastMatches = scored.filter(
      (c) => c.hasGivenMatch && c.hasLastMatch && c.matchedCount >= 2
    );
    if (givenAndLastMatches.length === 1) {
      return givenAndLastMatches[0].student;
    }
    if (givenAndLastMatches.length > 1) {
      givenAndLastMatches.sort((a, b) => {
        if (b.matchedCount !== a.matchedCount) return b.matchedCount - a.matchedCount;
        return Number(b.outsideOrInsideGivenHit) - Number(a.outsideOrInsideGivenHit);
      });
      if (givenAndLastMatches[0].matchedCount > givenAndLastMatches[1].matchedCount) {
        return givenAndLastMatches[0].student;
      }
    }
  }

  // 6. Close single-name spelling match (e.g. "Stephanie" <-> "Stephie STEFANIA PETRIARIU", "Silvia" <-> "Shilvia Choi")
  if (rawTokens.length === 1 && normRaw.length >= 4) {
    let bestStudent: SchoologyStudent | null = null;
    let bestSim = 0;
    let secondBestSim = 0;

    for (const s of gradeRoster) {
      const candidateTokens = new Set<string>();
      const addTok = (val?: string) => {
        if (!val) return;
        for (const t of normalizeText(val).split(' ')) {
          if (t.length >= 4) candidateTokens.add(t);
        }
      };
      addTok(s.firstName);
      addTok(s.calledName);
      for (const n of extractParenthesizedNames(s.firstName)) addTok(n);
      for (const n of extractParenthesizedNames(s.lastName)) addTok(n);
      for (const n of extractParenthesizedNames(s.fullName)) addTok(n);
      for (const n of extractParenthesizedNames(s.masterFullName)) addTok(n);
      // Include middle names (all tokens of fullName except last token when multiple)
      const fullToks = normalizeText(s.fullName).split(' ').filter((t) => t.length >= 4);
      if (fullToks.length >= 3) {
        for (let i = 0; i < fullToks.length - 1; i++) {
          candidateTokens.add(fullToks[i]);
        }
      }

      let studentBest = 0;
      for (const tok of candidateTokens) {
        const sim = similarity(normRaw, tok);
        if (sim > studentBest) studentBest = sim;
      }

      if (studentBest > bestSim) {
        secondBestSim = bestSim;
        bestSim = studentBest;
        bestStudent = s;
      } else if (studentBest > secondBestSim) {
        secondBestSim = studentBest;
      }
    }

    if (bestStudent && bestSim >= 0.75 && bestSim - secondBestSim >= 0.15) {
      return bestStudent;
    }
  }

  // 7. Multi-word fuzzy match fallback (e.g. slight spelling difference in first or last name)
  if (rawTokens.length >= 2) {
    const res = matchRawStudentName(trimmed, gradeRoster, aliases, grade);
    if (res.student && res.confidence >= 91) {
      return res.student;
    }
  }

  return null;
}
