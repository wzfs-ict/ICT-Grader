import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import {
  Grade,
  GraderState,
  MarksLogRow,
  MasterStudent,
  SchoologyStudent,
  UploadLogEntry,
} from '../types/grader';
import {
  detectGradeFromString,
  normalizeText,
  resolveMarksLogStudent,
} from './matching';
import { sumRubric } from './rubric';

/**
 * Parse headerless 6-column uploads_log.csv:
 * 1. timestamp
 * 2. ip
 * 3. student_raw_name
 * 4. filename
 * 5. file_size_bytes
 * 6. task_folder
 */
export function parseUploadsLogCsv(csvText: string): UploadLogEntry[] {
  const parsed = Papa.parse<string[]>(csvText.trim(), {
    header: false,
    skipEmptyLines: true,
  });

  const entries: UploadLogEntry[] = [];
  let idx = 0;

  for (const row of parsed.data) {
    if (!row || row.length < 6) continue;
    const timestamp = (row[0] ?? '').trim();
    const ip = (row[1] ?? '').trim();
    const studentRawName = (row[2] ?? '').trim();
    const filename = (row[3] ?? '').trim();
    const fileSizeRaw = (row[4] ?? '').trim();
    const taskFolder = (row[5] ?? '').trim();

    // Skip accidental header row if someone manually added one
    if (
      idx === 0 &&
      timestamp.toLowerCase() === 'timestamp' &&
      filename.toLowerCase() === 'filename'
    ) {
      idx++;
      continue;
    }

    if (!studentRawName || !taskFolder) continue;

    entries.push({
      id: `log_${idx}_${timestamp}_${filename}`,
      timestamp,
      ip,
      studentRawName,
      filename,
      fileSizeBytes: Number(fileSizeRaw) || 0,
      taskFolder,
      detectedGrade: detectGradeFromString(taskFolder) || detectGradeFromString(studentRawName),
    });
    idx++;
  }

  return entries;
}

/**
 * Parse a Schoology Gradebook Export CSV for a specific grade slot (G8 / G9 / G10).
 * Standard columns: First Name, Last Name, Unique User ID, Username, plus assignment columns.
 */
export function parseSchoologyCsv(
  csvText: string,
  grade: Grade
): {
  students: SchoologyStudent[];
  assignmentColumns: string[];
} {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
  });

  const headers = parsed.meta.fields || [];
  const coreCols = new Set([
    'first name',
    'last name',
    'unique user id',
    'username',
    'email',
    'overall',
    'grading period',
  ]);

  const findHeader = (candidates: string[]): string | undefined =>
    headers.find((h) => candidates.includes(h.trim().toLowerCase()));

  const firstCol = findHeader(['first name', 'firstname', 'first']);
  const lastCol = findHeader(['last name', 'lastname', 'last']);
  const uidCol = findHeader(['unique user id', 'unique userid', 'unique id', 'student id']);
  const userCol = findHeader(['username', 'user name', 'login']);

  const assignmentColumns = headers.filter((h) => {
    const low = h.trim().toLowerCase();
    return low.length > 0 && !coreCols.has(low) && !low.startsWith('unnamed');
  });

  const students: SchoologyStudent[] = [];

  for (const row of parsed.data) {
    const firstName = (firstCol ? row[firstCol] : '').trim();
    const lastName = (lastCol ? row[lastCol] : '').trim();
    const uniqueUserId = (uidCol ? row[uidCol] : '').trim();
    const username = (userCol ? row[userCol] : '').trim();

    if (!firstName && !lastName && !username) continue;

    // Skip Schoology's "Max Points" or metadata summary rows if present
    const combinedLower = `${firstName} ${lastName}`.toLowerCase();
    if (
      combinedLower.includes('max points') ||
      combinedLower.includes('grading category') ||
      combinedLower.includes('due date')
    ) {
      continue;
    }

    const fullName = `${firstName} ${lastName}`.trim();
    const missingUniqueId = uniqueUserId.length === 0;
    const key = uniqueUserId
      ? `${grade}::${uniqueUserId}`
      : username
      ? `${grade}::user_${username.toLowerCase()}`
      : `${grade}::name_${normalizeText(fullName)}`;

    const existingAssignments: Record<string, string> = {};
    for (const col of assignmentColumns) {
      const val = (row[col] ?? '').trim();
      if (val !== '') existingAssignments[col] = val;
    }

    students.push({
      key,
      grade,
      firstName,
      lastName,
      fullName,
      uniqueUserId,
      username,
      missingUniqueId,
      existingAssignments,
    });
  }

  return { students, assignmentColumns };
}

/**
 * Parse an optional Master Student List (CSV or XLSX).
 * Expected columns: Grade, New ID, Full Name, CalledName, email id
 */
export async function parseMasterStudentListFile(file: File): Promise<MasterStudent[]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  let rows: Record<string, unknown>[] = [];

  if (ext === 'csv') {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text.trim(), {
      header: true,
      skipEmptyLines: true,
    });
    rows = parsed.data;
  } else {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const firstSheet = wb.SheetNames[0];
    if (firstSheet) {
      rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
        defval: '',
      });
    }
  }

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const entry = Object.entries(row).find(([k]) =>
      keys.includes(k.trim().toLowerCase().replace(/\s+/g, ' '))
    );
    return entry ? String(entry[1] ?? '').trim() : '';
  };

  const result: MasterStudent[] = [];

  for (const row of rows) {
    const gradeRaw = pick(row, ['grade', 'class', 'year']);
    const grade = detectGradeFromString(gradeRaw);
    const newId = pick(row, ['new id', 'student id', 'unique user id', 'id', 'student_id']);
    const fullName = pick(row, ['full name', 'fullname', 'name', 'student name']);
    const calledName = pick(row, ['calledname', 'called name', 'preferred name', 'english name', 'nickname']);
    const email = pick(row, ['email id', 'email', 'e-mail', 'school email']);

    if (!fullName && !calledName && !newId) continue;

    result.push({
      grade: grade || 'G10',
      newId,
      fullName: fullName || calledName,
      calledName: calledName || fullName.split(' ')[0] || '',
      email,
    });
  }

  return result;
}

/**
 * Parse existing AY2026-27_Marks_Log.xlsx (exact 8-column schema):
 * Grade, Student, Category, Task, Date, Score, Out_of, Notes
 */
export async function parseMarksLogExcel(file: File): Promise<MarksLogRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
    defval: '',
  });

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const entry = Object.entries(row).find(([k]) =>
      keys.includes(k.trim().toLowerCase())
    );
    return entry ? String(entry[1] ?? '').trim() : '';
  };

  const rows: MarksLogRow[] = [];

  for (const r of rawRows) {
    const gradeRaw = pick(r, ['grade']);
    const student = pick(r, ['student', 'student name', 'name']);
    const category = pick(r, ['category']);
    const task = pick(r, ['task', 'assignment']);
    const date = pick(r, ['date']);
    const scoreRaw = pick(r, ['score', 'mark', 'marks']);
    const outOfRaw = pick(r, ['out_of', 'out of', 'max', 'total']);
    const notes = pick(r, ['notes', 'note', 'comment', 'comments']);

    if (!student && !task) continue;

    const normalizedGrade = detectGradeFromString(gradeRaw) || gradeRaw;
    const scoreNum = scoreRaw !== '' && !Number.isNaN(Number(scoreRaw)) ? Number(scoreRaw) : scoreRaw;
    const outOfNum = outOfRaw !== '' && !Number.isNaN(Number(outOfRaw)) ? Number(outOfRaw) : outOfRaw;

    rows.push({
      Grade: normalizedGrade,
      Student: student,
      Category: category || 'Core Values',
      Task: task,
      Date: date,
      Score: scoreNum,
      Out_of: outOfNum,
      Notes: notes,
    });
  }

  return rows;
}

/**
 * Collect all newly graded MarksLogRows from Lab Submissions and Notebook & Exams.
 */
export function collectAllLiveMarksLogRows(
  state: Pick<GraderState, 'rosters' | 'labGrades' | 'taskMeta' | 'notebookAssessments'>
): MarksLogRow[] {
  const rows: MarksLogRow[] = [];

  for (const [taskFolder, gradeMap] of Object.entries(state.labGrades)) {
    const meta = state.taskMeta[taskFolder];
    const grade: Grade = meta?.grade || detectGradeFromString(taskFolder) || 'G10';
    const roster = state.rosters[grade] || [];
    const assignmentName = meta?.displayName || taskFolder;
    const category = meta?.category || 'Core Values';
    const date = meta?.date || new Date().toISOString().slice(0, 10);

    for (const s of roster) {
      const g = gradeMap[s.key];
      if (g && g.score100 !== null && g.score100 !== undefined) {
        const rubricSum = g.rubric ? sumRubric(g.rubric) : 0;
        const isRubric = rubricSum > 0;
        rows.push({
          Grade: grade,
          Student: s.fullName,
          Category: category,
          Task: assignmentName,
          Date: date,
          Score: isRubric ? rubricSum : g.score100,
          Out_of: isRubric ? 16 : 100,
          Notes: g.notes || '',
        });
      }
    }
  }

  for (const assessment of state.notebookAssessments) {
    const roster = state.rosters[assessment.grade] || [];
    for (const s of roster) {
      const entry = assessment.entries[s.key];
      if (entry && entry.rawScore !== null && entry.rawScore !== undefined) {
        rows.push({
          Grade: assessment.grade,
          Student: s.fullName,
          Category: assessment.category,
          Task: assessment.taskName,
          Date: assessment.date,
          Score: entry.rawScore,
          Out_of: assessment.outOf,
          Notes: entry.notes || '',
        });
      }
    }
  }

  return rows;
}

/**
 * Deduplicate & merge existing AY2026-27_Marks_Log.xlsx rows with newly graded rows.
 * Preserves ALL historical rows intact; prevents duplicates on Grade + Student + Task.
 * When updateExisting is true, edits to an existing Grade + Student + Task row update that row in place.
 */
export function mergeMarksLogRows(
  existingRows: MarksLogRow[],
  newRows: MarksLogRow[],
  options?: {
    updateExisting?: boolean;
    rosters?: Record<Grade, SchoologyStudent[]>;
    aliases?: Record<string, string>;
  }
): {
  merged: MarksLogRow[];
  preservedCount: number;
  appendedCount: number;
  updatedCount: number;
  skippedDuplicates: number;
} {
  const updateExisting = options?.updateExisting ?? true;
  const rosters = options?.rosters;
  const aliases = options?.aliases || {};

  const resolveCanonicalName = (row: MarksLogRow, normalizedGrade: string): string => {
    if (!rosters) return normalizeText(row.Student);
    const g = detectGradeFromString(normalizedGrade);
    if (!g) return normalizeText(row.Student);
    const matched = resolveMarksLogStudent(row.Student, rosters[g] || [], aliases, g);
    return matched ? normalizeText(matched.fullName) : normalizeText(row.Student);
  };

  const makeKey = (row: MarksLogRow) => {
    const gradeKey = (detectGradeFromString(row.Grade) || row.Grade).trim().toLowerCase();
    return `${gradeKey}::${resolveCanonicalName(row, gradeKey)}::${normalizeText(row.Task)}`;
  };

  const keyToIndex = new Map<string, number>();
  const merged: MarksLogRow[] = [];

  for (const row of existingRows) {
    const k = makeKey(row);
    if (!keyToIndex.has(k)) {
      keyToIndex.set(k, merged.length);
      merged.push({ ...row });
    }
  }

  let appendedCount = 0;
  let updatedCount = 0;
  let skippedDuplicates = 0;

  for (const row of newRows) {
    const k = makeKey(row);
    const existingIdx = keyToIndex.get(k);
    if (existingIdx !== undefined) {
      const prev = merged[existingIdx];
      const changed =
        String(prev.Score) !== String(row.Score) ||
        String(prev.Out_of) !== String(row.Out_of) ||
        (prev.Notes || '') !== (row.Notes || '') ||
        prev.Category !== row.Category ||
        prev.Date !== row.Date;

      if (updateExisting && changed) {
        merged[existingIdx] = { ...row };
        updatedCount++;
      } else {
        skippedDuplicates++;
      }
      continue;
    }
    keyToIndex.set(k, merged.length);
    merged.push({ ...row });
    appendedCount++;
  }

  return {
    merged,
    preservedCount: existingRows.length,
    appendedCount,
    updatedCount,
    skippedDuplicates,
  };
}

/**
 * Build an AY2026-27_Marks_Log.xlsx binary ArrayBuffer in the exact 8-column schema.
 */
export function buildMarksLogExcelBuffer(rows: MarksLogRow[]): ArrayBuffer {
  const ordered = rows.map((r) => ({
    Grade: r.Grade,
    Student: r.Student,
    Category: r.Category,
    Task: r.Task,
    Date: r.Date,
    Score: r.Score,
    Out_of: r.Out_of,
    Notes: r.Notes,
  }));

  const ws = XLSX.utils.json_to_sheet(ordered, {
    header: ['Grade', 'Student', 'Category', 'Task', 'Date', 'Score', 'Out_of', 'Notes'],
  });
  ws['!cols'] = [
    { wch: 8 },
    { wch: 24 },
    { wch: 20 },
    { wch: 30 },
    { wch: 12 },
    { wch: 8 },
    { wch: 8 },
    { wch: 32 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Marks_Log');
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}

/**
 * Export AY2026-27_Marks_Log.xlsx in the exact 8-column schema.
 */
export function downloadMarksLogExcel(rows: MarksLogRow[], filename = 'AY2026-27_Marks_Log.xlsx') {
  const buffer = buildMarksLogExcelBuffer(rows);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Build a clean Schoology Import CSV for a single grade.
 * Column 1: Unique User ID, Columns 2..N: Selected Assignment Names with /100 scores.
 * Excludes rows with blank Unique User ID and returns them separately for the Manual Entry Checklist.
 */
export interface ManualEntryItem {
  studentKey: string;
  studentName: string;
  username: string;
  grade: Grade;
  scores: Record<string, number | ''>;
}

export function buildSchoologyImportCsv(
  grade: Grade,
  students: SchoologyStudent[],
  selectedTasks: { id: string; assignmentName: string; scoresByStudent: Record<string, number | null> }[]
): {
  csvContent: string;
  filename: string;
  exportedRowCount: number;
  manualEntries: ManualEntryItem[];
} {
  const headers = ['Unique User ID', ...selectedTasks.map((t) => t.assignmentName)];
  const csvRows: (string | number)[][] = [headers];
  const manualEntries: ManualEntryItem[] = [];

  for (const student of students) {
    const rowScores: Record<string, number | ''> = {};
    let hasAnyScore = false;

    for (const task of selectedTasks) {
      const s = task.scoresByStudent[student.key];
      if (s !== null && s !== undefined && !Number.isNaN(s)) {
        rowScores[task.assignmentName] = Math.round(s);
        hasAnyScore = true;
      } else {
        rowScores[task.assignmentName] = '';
      }
    }

    if (student.missingUniqueId || !student.uniqueUserId.trim()) {
      if (hasAnyScore) {
        manualEntries.push({
          studentKey: student.key,
          studentName: student.fullName,
          username: student.username || '(no username)',
          grade,
          scores: rowScores,
        });
      }
      continue;
    }

    csvRows.push([
      student.uniqueUserId.trim(),
      ...selectedTasks.map((t) => rowScores[t.assignmentName]),
    ]);
  }

  const csvContent = Papa.unparse(csvRows);
  return {
    csvContent,
    filename: `Schoology_Import_${grade}.csv`,
    exportedRowCount: csvRows.length - 1,
    manualEntries,
  };
}

export function triggerTextDownload(content: string, filename: string, mimeType = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
