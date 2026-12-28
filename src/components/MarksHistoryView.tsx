import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  GitMerge,
  Search,
  Table2,
  Upload,
} from 'lucide-react';
import {
  Grade,
  GRADES,
  GraderState,
  MarksLogRow,
} from '../types/grader';
import {
  detectGradeFromString,
  normalizeAliasKey,
  normalizeText,
  resolveMarksLogStudent,
} from '../utils/matching';
import { parseMarksLogExcel } from '../utils/parsers';
import { ASSESSMENT_CATEGORIES, scaleRawScoreTo100, sumRubric } from '../utils/rubric';

interface MarksHistoryViewProps {
  state: GraderState;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

interface MatrixTaskColumn {
  taskKey: string;
  taskName: string;
  category: string;
  date: string;
  outOf: number | string;
  source: 'excel' | 'lab' | 'notebook';
  exported: boolean;
  exportedAt?: string;
}

interface MatrixCell {
  score: number | string;
  outOf: number | string;
  pct100: number | null;
  notes: string;
  source: 'excel' | 'lab' | 'notebook';
}

export const MarksHistoryView: React.FC<MarksHistoryViewProps> = ({
  state,
  onUpdateState,
  onNotify,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<Grade>('G10');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'matrix' | 'rows'>('matrix');
  const [showMergedPairs, setShowMergedPairs] = useState(false);

  const excelInputRef = useRef<HTMLInputElement>(null);

  const handleLoadExcel = async (file: File) => {
    try {
      const rows = await parseMarksLogExcel(file);
      if (rows.length === 0) {
        onNotify(`No marks rows found in ${file.name}.`, 'warning');
        return;
      }
      onUpdateState((prev) => ({
        ...prev,
        marksLogRows: rows,
        marksLogFilename: file.name,
      }));
      onNotify(`Loaded and retained ${rows.length} rows from ${file.name}.`, 'success');
    } catch {
      onNotify(`Failed to parse ${file.name}. Ensure it is a valid .xlsx workbook.`, 'warning');
    }
  };

  const toggleExportedMark = (grade: Grade, taskName: string) => {
    const key = `${grade}::${taskName}`;
    onUpdateState((prev) => {
      const next = { ...prev.schoologyExports };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = {
          exportedAt: new Date().toISOString(),
          filename: `Schoology_Import_${grade}.csv`,
        };
      }
      return { ...prev, schoologyExports: next };
    });
  };

  // Combine retained AY2026-27_Marks_Log.xlsx rows + newly graded Lab Tasks + Notebook Assessments for selectedGrade
  const {
    studentsList,
    taskColumns,
    cellLookup,
    combinedRows,
    mergedNamePairs,
    unmatchedExcelNames,
  } = useMemo(() => {
    const roster = state.rosters[selectedGrade];
    const studentNameSet = new Map<string, string>(); // normCanonicalName -> displayName

    for (const s of roster) {
      studentNameSet.set(normalizeText(s.fullName), s.fullName);
    }

    const tasksMap = new Map<string, MatrixTaskColumn>();
    const cells = new Map<string, MatrixCell>(); // `${normStudent}::${normTask}` -> cell
    const rowsForList: (MarksLogRow & {
      source: 'excel' | 'lab' | 'notebook';
      originalStudentName?: string;
    })[] = [];

    const mergedPairsMap = new Map<string, string>(); // rawExcelName -> canonicalFullName
    const unmatchedNamesSet = new Set<string>();

    const checkExported = (taskName: string) => {
      const exact = state.schoologyExports[`${selectedGrade}::${taskName}`];
      return { exported: Boolean(exact), exportedAt: exact?.exportedAt };
    };

    // 1. Retained AY2026-27_Marks_Log.xlsx rows (resolved onto canonical Schoology roster names!)
    for (const row of state.marksLogRows) {
      const rowGrade = detectGradeFromString(row.Grade);
      if (rowGrade !== selectedGrade) continue;

      const resolved = resolveMarksLogStudent(
        row.Student,
        roster,
        state.aliases,
        selectedGrade
      );
      const canonicalDisplay = resolved ? resolved.fullName : row.Student;
      const normStudent = normalizeText(canonicalDisplay);
      const normTask = normalizeText(row.Task);

      if (resolved) {
        if (normalizeText(row.Student) !== normalizeText(resolved.fullName)) {
          mergedPairsMap.set(row.Student, resolved.fullName);
        }
      } else if (roster.length > 0) {
        unmatchedNamesSet.add(row.Student);
      }

      if (!studentNameSet.has(normStudent)) {
        studentNameSet.set(normStudent, canonicalDisplay);
      }

      if (!tasksMap.has(normTask)) {
        const exp = checkExported(row.Task);
        tasksMap.set(normTask, {
          taskKey: normTask,
          taskName: row.Task,
          category: row.Category,
          date: row.Date,
          outOf: row.Out_of,
          source: 'excel',
          exported: exp.exported,
          exportedAt: exp.exportedAt,
        });
      }

      const rawScoreStr = String(row.Score ?? '').trim();
      const numScore = Number(rawScoreStr);
      const numOut = Number(row.Out_of);
      const pct100 =
        rawScoreStr !== '' && !Number.isNaN(numScore) && !Number.isNaN(numOut) && numOut > 0
          ? Math.round((numScore / numOut) * 100)
          : null;

      const cellKey = `${normStudent}::${normTask}`;
      const existingCell = cells.get(cellKey);
      if (!existingCell || (existingCell.pct100 === null && pct100 !== null)) {
        cells.set(cellKey, {
          score: row.Score,
          outOf: row.Out_of,
          pct100,
          notes: row.Notes,
          source: 'excel',
        });
      }
      rowsForList.push({
        ...row,
        Student: canonicalDisplay,
        originalStudentName:
          resolved && row.Student !== resolved.fullName ? row.Student : undefined,
        source: 'excel',
      });
    }

    // 2. Newly graded Lab Submission tasks for selectedGrade
    for (const [taskFolder, studentGrades] of Object.entries(state.labGrades)) {
      const meta = state.taskMeta[taskFolder];
      const taskGrade = meta?.grade || detectGradeFromString(taskFolder);
      if (taskGrade !== selectedGrade) continue;

      const taskName = meta?.displayName || taskFolder;
      const normTask = normalizeText(taskName);
      const hasAnyGraded = Object.values(studentGrades).some((g) => g.score100 !== null);
      if (!hasAnyGraded) continue;

      if (!tasksMap.has(normTask)) {
        const exp = checkExported(taskName);
        tasksMap.set(normTask, {
          taskKey: normTask,
          taskName,
          category: meta?.category || 'Core Values',
          date: meta?.date || new Date().toISOString().slice(0, 10),
          outOf: meta?.mode === 'rubric' ? 16 : 100,
          source: 'lab',
          exported: exp.exported,
          exportedAt: exp.exportedAt,
        });
      }

      for (const [studentKey, gradeObj] of Object.entries(studentGrades)) {
        if (gradeObj.score100 === null) continue;
        const student = roster.find((s) => s.key === studentKey);
        if (!student) continue;
        const normStudent = normalizeText(student.fullName);
        const cellKey = `${normStudent}::${normTask}`;
        if (!cells.has(cellKey)) {
          const isRubric = Boolean(gradeObj.rubric);
          const rawScore = isRubric && gradeObj.rubric ? sumRubric(gradeObj.rubric) : gradeObj.score100;
          const outOf = isRubric ? 16 : 100;

          cells.set(cellKey, {
            score: rawScore,
            outOf,
            pct100: gradeObj.score100,
            notes: gradeObj.notes || '',
            source: 'lab',
          });
          rowsForList.push({
            Grade: selectedGrade,
            Student: student.fullName,
            Category: meta?.category || 'Core Values',
            Task: taskName,
            Date: meta?.date || new Date().toISOString().slice(0, 10),
            Score: rawScore,
            Out_of: outOf,
            Notes: gradeObj.notes || '',
            source: 'lab',
          });
        }
      }
    }

    // 3. Notebook & Exam assessments for selectedGrade
    for (const assessment of state.notebookAssessments) {
      if (assessment.grade !== selectedGrade) continue;
      const normTask = normalizeText(assessment.taskName);
      if (!tasksMap.has(normTask)) {
        const exp = checkExported(assessment.taskName);
        tasksMap.set(normTask, {
          taskKey: normTask,
          taskName: assessment.taskName,
          category: assessment.category,
          date: assessment.date,
          outOf: assessment.outOf,
          source: 'notebook',
          exported: exp.exported,
          exportedAt: exp.exportedAt,
        });
      }

      for (const [studentKey, entry] of Object.entries(assessment.entries)) {
        if (entry.rawScore === null || entry.rawScore === undefined) continue;
        const student = roster.find((s) => s.key === studentKey);
        if (!student) continue;
        const normStudent = normalizeText(student.fullName);
        const cellKey = `${normStudent}::${normTask}`;
        if (!cells.has(cellKey)) {
          cells.set(cellKey, {
            score: entry.rawScore,
            outOf: assessment.outOf,
            pct100: scaleRawScoreTo100(entry.rawScore, assessment.outOf),
            notes: entry.notes || '',
            source: 'notebook',
          });
          rowsForList.push({
            Grade: selectedGrade,
            Student: student.fullName,
            Category: assessment.category,
            Task: assessment.taskName,
            Date: assessment.date,
            Score: entry.rawScore,
            Out_of: assessment.outOf,
            Notes: entry.notes || '',
            source: 'notebook',
          });
        }
      }
    }

    const filteredCols = Array.from(tasksMap.values())
      .filter((col) => categoryFilter === 'ALL' || col.category === categoryFilter)
      .sort((a, b) => a.date.localeCompare(b.date));

    const q = searchQuery.trim().toLowerCase();
    const studentsArr = Array.from(studentNameSet.entries())
      .map(([norm, display]) => ({ norm, display }))
      .filter((s) => !q || s.display.toLowerCase().includes(q));

    return {
      studentsList: studentsArr,
      taskColumns: filteredCols,
      cellLookup: cells,
      combinedRows: rowsForList.filter(
        (r) =>
          (categoryFilter === 'ALL' || r.Category === categoryFilter) &&
          (!q ||
            r.Student.toLowerCase().includes(q) ||
            (r.originalStudentName && r.originalStudentName.toLowerCase().includes(q)) ||
            r.Task.toLowerCase().includes(q))
      ),
      mergedNamePairs: Array.from(mergedPairsMap.entries()),
      unmatchedExcelNames: Array.from(unmatchedNamesSet.values()).sort(),
    };
  }, [state, selectedGrade, categoryFilter, searchQuery]);

  const handleLinkUnmatchedExcelName = (rawName: string, studentKey: string) => {
    if (!studentKey) return;
    const student = state.rosters[selectedGrade].find((s) => s.key === studentKey);
    if (!student) return;
    onUpdateState((prev) => ({
      ...prev,
      aliases: {
        ...prev.aliases,
        [normalizeAliasKey(`${rawName} ${selectedGrade}`)]: studentKey,
      },
    }));
    onNotify(`Merged "${rawName}" into "${student.fullName}" permanently.`, 'success');
  };

  const handleUnifyWorkbookNames = () => {
    let renamedCount = 0;
    onUpdateState((prev) => {
      const nextRows = prev.marksLogRows.map((row) => {
        const g = detectGradeFromString(row.Grade);
        if (!g) return row;
        const resolved = resolveMarksLogStudent(row.Student, prev.rosters[g] || [], prev.aliases, g);
        if (resolved && row.Student !== resolved.fullName) {
          renamedCount++;
          return { ...row, Student: resolved.fullName };
        }
        return row;
      });
      return { ...prev, marksLogRows: nextRows };
    });
    if (renamedCount > 0) {
      onNotify(
        `Standardized ${renamedCount} Marks Log row(s) to match your Schoology roster full names (no marks deleted).`,
        'success'
      );
    } else {
      onNotify('All matched Marks Log rows already use Schoology full names.', 'info');
    }
  };

  // Compute summary stats
  const summaryStats = useMemo(() => {
    const totalPossible = studentsList.length * taskColumns.length;
    let filled = 0;
    for (const s of studentsList) {
      for (const t of taskColumns) {
        if (cellLookup.has(`${s.norm}::${t.taskKey}`)) filled++;
      }
    }
    const missing = totalPossible - filled;
    const exportedCount = taskColumns.filter((t) => t.exported).length;
    return {
      totalTasks: taskColumns.length,
      filled,
      missing,
      completionPct: totalPossible > 0 ? Math.round((filled / totalPossible) * 100) : 0,
      exportedCount,
      pendingExportCount: taskColumns.length - exportedCount,
    };
  }, [studentsList, taskColumns, cellLookup]);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Marks History — What I Have So Far
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Retains every row from <code className="font-mono text-xs">AY2026-27_Marks_Log.xlsx</code> alongside newly graded tasks. Click a task&apos;s export status to toggle Schoology sync state.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleLoadExcel(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 text-slate-500" />
            Load Marks_Log.xlsx
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tasks Tracked ({selectedGrade})</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summaryStats.totalTasks}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {state.marksLogFilename || 'No workbook loaded'}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Matrix Coverage</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summaryStats.completionPct}%
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {summaryStats.filled} recorded marks
          </div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Missing Student Marks</div>
          <div
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
              summaryStats.missing > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {summaryStats.missing}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cells awaiting scores
          </div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Schoology Export Status</div>
          <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {summaryStats.exportedCount}/{summaryStats.totalTasks}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {summaryStats.pendingExportCount > 0
              ? `${summaryStats.pendingExportCount} pending CSV export`
              : 'All tasks exported'}
          </div>
        </div>
      </div>

      {/* Filter Toolbar + Matrix */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Grade switcher */}
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSelectedGrade(g)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedGrade === g
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Grade {g.slice(1)}
                </button>
              ))}
            </div>

            {/* Category filter */}
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              <option value="ALL">All Categories</option>
              {ASSESSMENT_CATEGORIES.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.label}
                </option>
              ))}
            </select>

            {/* Matrix vs Raw Log Toggle */}
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('matrix')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'matrix'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                Matrix
              </button>
              <button
                type="button"
                onClick={() => setViewMode('rows')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'rows'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Log Rows ({combinedRows.length})
              </button>
            </div>
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student or task..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        </div>

        {(mergedNamePairs.length > 0 || unmatchedExcelNames.length > 0) && (
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-blue-50/50 dark:bg-blue-950/20 space-y-2.5 text-xs">
            {mergedNamePairs.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-blue-900 dark:text-blue-200">
                    <GitMerge className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span>
                      Auto-merged <strong>{mergedNamePairs.length}</strong> duplicate{' '}
                      {mergedNamePairs.length === 1 ? 'name' : 'names'} into your Grade{' '}
                      {selectedGrade.slice(1)} Schoology roster (no marks were deleted).
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMergedPairs((v) => !v)}
                      className="text-blue-700 dark:text-blue-300 underline hover:opacity-80 cursor-pointer"
                    >
                      {showMergedPairs ? 'Hide pairs' : 'Show pairs'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleUnifyWorkbookNames}
                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer whitespace-nowrap"
                  >
                    Save Unified Names to Marks Log
                  </button>
                </div>
                {showMergedPairs && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pl-6 text-[11px] text-blue-800 dark:text-blue-300">
                    {mergedNamePairs.map(([raw, canonical]) => (
                      <span key={raw}>
                        <span className="opacity-75">{raw}</span> →{' '}
                        <span className="font-medium">{canonical}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {unmatchedExcelNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-amber-800 dark:text-amber-300 font-medium">
                  Unmatched Excel {unmatchedExcelNames.length === 1 ? 'name' : 'names'} — link to Schoology student:
                </span>
                {unmatchedExcelNames.map((rawName) => (
                  <label
                    key={rawName}
                    className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-amber-300 dark:border-amber-800/70 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                  >
                    <span className="font-medium">&ldquo;{rawName}&rdquo;</span>
                    <span className="text-slate-400">→</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleLinkUnmatchedExcelName(rawName, e.target.value);
                      }}
                      className="text-xs bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      <option value="">Select…</option>
                      {state.rosters[selectedGrade].map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.fullName}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {taskColumns.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No graded tasks recorded for Grade {selectedGrade.slice(1)} yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Load an existing AY2026-27_Marks_Log.xlsx file or grade tasks in Lab Submissions / Notebook &amp; Exams.
            </p>
          </div>
        ) : viewMode === 'matrix' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
                  <th className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 sticky left-0 bg-slate-50 dark:bg-slate-950 z-10 min-w-[190px] border-r border-slate-200 dark:border-slate-800">
                    Student ({studentsList.length})
                  </th>
                  {taskColumns.map((col) => (
                    <th
                      key={col.taskKey}
                      className="py-3 px-4 align-top min-w-[175px] border-r border-slate-100 dark:border-slate-800/70 last:border-r-0"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {col.taskName}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                        {col.category} · /{col.outOf} · {col.date}
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleExportedMark(selectedGrade, col.taskName)}
                        className={`mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                          col.exported
                            ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                            : 'text-amber-700 dark:text-amber-400 hover:underline'
                        }`}
                        title="Click to toggle Schoology exported status"
                      >
                        {col.exported ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            Exported to Schoology
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" />
                            Pending Schoology
                          </>
                        )}
                      </button>
                    </th>
                  ))}
                  <th className="py-3 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 text-right min-w-[90px]">
                    Avg %
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {studentsList.map((student) => {
                  const pcts: number[] = [];
                  return (
                    <tr
                      key={student.norm}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 sticky left-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        {student.display}
                      </td>
                      {taskColumns.map((col) => {
                        const cell = cellLookup.get(`${student.norm}::${col.taskKey}`);
                        if (cell && cell.pct100 !== null) pcts.push(cell.pct100);
                        return (
                          <td
                            key={col.taskKey}
                            className="py-2.5 px-4 border-r border-slate-100 dark:border-slate-800/70 last:border-r-0"
                            title={cell?.notes || undefined}
                          >
                            {cell ? (
                              <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                                <span
                                  className={`text-sm font-semibold ${
                                    cell.pct100 !== null && cell.pct100 < 70
                                      ? 'text-red-600 dark:text-red-400'
                                      : cell.pct100 !== null && cell.pct100 >= 90
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  {cell.pct100 !== null ? `${cell.pct100}%` : cell.score}
                                </span>
                                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                  {cell.score}/{cell.outOf}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-amber-600/90 dark:text-amber-400/80">
                                Missing
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {pcts.length > 0
                          ? `${Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length)}%`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4">Grade</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Task</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4 text-right">Score</th>
                  <th className="py-2.5 px-4 text-right">Out_of</th>
                  <th className="py-2.5 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {combinedRows.map((row, idx) => (
                  <tr
                    key={`${row.Grade}_${row.Student}_${row.Task}_${idx}`}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30"
                  >
                    <td className="py-2 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {row.Grade}
                    </td>
                    <td
                      className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100"
                      title={
                        row.originalStudentName
                          ? `Merged from Excel name "${row.originalStudentName}"`
                          : undefined
                      }
                    >
                      {row.Student}
                      {row.originalStudentName && (
                        <span className="ml-1.5 text-[11px] font-normal text-slate-400 dark:text-slate-500">
                          ({row.originalStudentName})
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-4 text-slate-600 dark:text-slate-400">{row.Category}</td>
                    <td className="py-2 px-4 text-slate-800 dark:text-slate-200">{row.Task}</td>
                    <td className="py-2 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {row.Date}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {row.Score}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {row.Out_of}
                    </td>
                    <td className="py-2 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {row.Notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
