import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  FolderSync,
  Upload,
  X,
} from 'lucide-react';
import { Grade, GRADES, GraderState, MarksLogRow } from '../types/grader';
import { detectGradeFromString } from '../utils/matching';
import {
  buildSchoologyImportCsv,
  downloadMarksLogExcel,
  ManualEntryItem,
  mergeMarksLogRows,
  parseMarksLogExcel,
  triggerTextDownload,
} from '../utils/parsers';
import { scaleRawScoreTo100, sumRubric } from '../utils/rubric';

interface ExportSyncViewProps {
  state: GraderState;
  connectedFolderName: string | null;
  lastOneDriveSync: string | null;
  linkedMarksFilename: string | null;
  lastMarksFileSave: string | null;
  hasPreSyncBackup: boolean;
  onConnectOneDrive: () => void;
  onSaveToOneDrive: () => void;
  onLinkMarksFile: () => void;
  onSaveMarksNow: () => void;
  onRestorePreSyncBackup: () => void;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

interface ExportableTask {
  id: string;
  grade: Grade;
  assignmentName: string;
  category: string;
  date: string;
  source: 'lab' | 'notebook';
  gradedCount: number;
  scoresByStudent: Record<string, number | null>;
  marksLogRows: MarksLogRow[];
}

export const ExportSyncView: React.FC<ExportSyncViewProps> = ({
  state,
  connectedFolderName,
  lastOneDriveSync,
  linkedMarksFilename,
  lastMarksFileSave,
  hasPreSyncBackup,
  onConnectOneDrive,
  onSaveToOneDrive,
  onLinkMarksFile,
  onSaveMarksNow,
  onRestorePreSyncBackup,
  onUpdateState,
  onNotify,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<Grade>('G10');
  const [selectedTaskIds, setSelectedTaskIds] = useState<Record<string, boolean>>({});
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkedManual, setCheckedManual] = useState<Record<string, boolean>>({});

  const excelInputRef = useRef<HTMLInputElement>(null);
  const stateRestoreRef = useRef<HTMLInputElement>(null);

  // Build unified list of all exportable newly graded tasks (Lab Submissions + Notebook Assessments)
  const allExportableTasks = useMemo<ExportableTask[]>(() => {
    const tasks: ExportableTask[] = [];

    // 1. Lab submission tasks
    for (const [taskFolder, gradeMap] of Object.entries(state.labGrades)) {
      const meta = state.taskMeta[taskFolder];
      const grade: Grade = meta?.grade || detectGradeFromString(taskFolder) || 'G10';
      const roster = state.rosters[grade];
      const assignmentName = meta?.displayName || taskFolder;
      const category = meta?.category || 'Core Values';
      const date = meta?.date || new Date().toISOString().slice(0, 10);

      const scoresByStudent: Record<string, number | null> = {};
      const rows: MarksLogRow[] = [];
      let gradedCount = 0;

      for (const s of roster) {
        const g = gradeMap[s.key];
        if (g && g.score100 !== null && g.score100 !== undefined) {
          scoresByStudent[s.key] = g.score100;
          gradedCount++;
          const isRubric = Boolean(g.rubric && sumRubric(g.rubric) > 0);
          rows.push({
            Grade: grade,
            Student: s.fullName,
            Category: category,
            Task: assignmentName,
            Date: date,
            Score: isRubric && g.rubric ? sumRubric(g.rubric) : g.score100,
            Out_of: isRubric ? 16 : 100,
            Notes: g.notes || '',
          });
        }
      }

      if (gradedCount > 0) {
        tasks.push({
          id: `lab::${taskFolder}`,
          grade,
          assignmentName,
          category,
          date,
          source: 'lab',
          gradedCount,
          scoresByStudent,
          marksLogRows: rows,
        });
      }
    }

    // 2. Notebook & Exam assessments
    for (const assessment of state.notebookAssessments) {
      const roster = state.rosters[assessment.grade];
      const scoresByStudent: Record<string, number | null> = {};
      const rows: MarksLogRow[] = [];
      let gradedCount = 0;

      for (const s of roster) {
        const entry = assessment.entries[s.key];
        if (entry && entry.rawScore !== null && entry.rawScore !== undefined) {
          const pct = scaleRawScoreTo100(entry.rawScore, assessment.outOf);
          scoresByStudent[s.key] = pct;
          gradedCount++;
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

      if (gradedCount > 0) {
        tasks.push({
          id: `nb::${assessment.id}`,
          grade: assessment.grade,
          assignmentName: assessment.taskName,
          category: assessment.category,
          date: assessment.date,
          source: 'notebook',
          gradedCount,
          scoresByStudent,
          marksLogRows: rows,
        });
      }
    }

    return tasks;
  }, [state.labGrades, state.taskMeta, state.notebookAssessments, state.rosters]);

  const gradeTasks = useMemo(
    () => allExportableTasks.filter((t) => t.grade === selectedGrade),
    [allExportableTasks, selectedGrade]
  );

  // Default all tasks in selected grade to selected unless explicitly unchecked
  const chosenTasks = useMemo(
    () => gradeTasks.filter((t) => selectedTaskIds[t.id] !== false),
    [gradeTasks, selectedTaskIds]
  );

  // Live Schoology CSV preview & Manual Entry Checklist computation
  const schoologyPreview = useMemo(() => {
    return buildSchoologyImportCsv(
      selectedGrade,
      state.rosters[selectedGrade],
      chosenTasks.map((t) => ({
        id: t.id,
        assignmentName: t.assignmentName,
        scoresByStudent: t.scoresByStudent,
      }))
    );
  }, [selectedGrade, state.rosters, chosenTasks]);

  // Live AY2026-27_Marks_Log.xlsx merge preview (across all grades)
  const marksLogMergePreview = useMemo(() => {
    const newRows = allExportableTasks.flatMap((t) => t.marksLogRows);
    return mergeMarksLogRows(state.marksLogRows, newRows, {
      rosters: state.rosters,
      aliases: state.aliases,
    });
  }, [state.marksLogRows, state.rosters, state.aliases, allExportableTasks]);

  const handleExportSchoologyCsv = () => {
    if (chosenTasks.length === 0) {
      onNotify('Select at least one graded task to export.', 'warning');
      return;
    }

    triggerTextDownload(schoologyPreview.csvContent, schoologyPreview.filename);

    // Mark exported tasks in state so Marks History reflects Schoology sync status
    const now = new Date().toISOString();
    onUpdateState((prev) => {
      const nextExports = { ...prev.schoologyExports };
      for (const t of chosenTasks) {
        nextExports[`${selectedGrade}::${t.assignmentName}`] = {
          exportedAt: now,
          filename: schoologyPreview.filename,
        };
      }
      return {
        ...prev,
        schoologyExports: nextExports,
      };
    });

    if (schoologyPreview.manualEntries.length > 0) {
      setDrawerOpen(true);
      onNotify(
        `Downloaded ${schoologyPreview.filename} (${schoologyPreview.exportedRowCount} rows). ${schoologyPreview.manualEntries.length} student(s) require manual entry.`,
        'warning'
      );
    } else {
      onNotify(
        `Downloaded ${schoologyPreview.filename} with ${schoologyPreview.exportedRowCount} rows.`,
        'success'
      );
    }
  };

  const handleLoadExistingExcel = async (file: File) => {
    try {
      const rows = await parseMarksLogExcel(file);
      onUpdateState((prev) => ({
        ...prev,
        marksLogRows: rows,
        marksLogFilename: file.name,
      }));
      onNotify(`Loaded ${rows.length} existing rows from ${file.name}.`, 'success');
    } catch {
      onNotify(`Could not read ${file.name}. Ensure it is a valid Excel workbook.`, 'warning');
    }
  };

  const handleExportMarksLog = () => {
    const filename = state.marksLogFilename || 'AY2026-27_Marks_Log.xlsx';
    downloadMarksLogExcel(marksLogMergePreview.merged, filename);

    // Retain merged rows in state so Marks History stays up to date
    onUpdateState((prev) => ({
      ...prev,
      marksLogRows: marksLogMergePreview.merged,
      marksLogFilename: filename,
    }));

    onNotify(
      `Exported ${filename}: ${marksLogMergePreview.preservedCount} preserved, +${marksLogMergePreview.appendedCount} new, ${marksLogMergePreview.updatedCount} updated (${marksLogMergePreview.skippedDuplicates} unchanged).`,
      'success'
    );
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      onNotify('Clipboard copy blocked by browser.', 'warning');
    }
  };

  const formatManualLine = (item: ManualEntryItem) => {
    const scoreSummary = Object.entries(item.scores)
      .filter(([, v]) => v !== '')
      .map(([task, score]) => `${task}: ${score}/100`)
      .join(' | ');
    return `${item.studentName} (${item.username}) — ${scoreSummary}`;
  };

  const handleExportFullStateJson = () => {
    triggerTextDownload(
      JSON.stringify(state, null, 2),
      `grader_state_${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    onNotify('Downloaded full grader_state.json backup.', 'success');
  };

  const handleRestoreFullStateJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || !parsed.rosters) {
        onNotify('Invalid grader_state.json file.', 'warning');
        return;
      }
      onUpdateState((prev) => ({
        ...prev,
        ...parsed,
        lastUpdatedAt: new Date().toISOString(),
      }));
      onNotify(`Restored full workspace state from ${file.name}.`, 'success');
    } catch {
      onNotify('Could not parse JSON backup file.', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Export &amp; Sync
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Generate per-grade Schoology Import CSVs, check off students missing Unique User IDs, append safely to <code className="font-mono text-xs">AY2026-27_Marks_Log.xlsx</code>, and sync state via OneDrive.
        </p>
      </div>

      {/* Main Two-Column Export Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Panel 1: Per-Grade Schoology Import CSV */}
        <section className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                1. Schoology Import CSV
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Exports <code className="font-mono">Unique User ID</code> + selected assignments normalized to <code className="font-mono">/100</code>.
              </p>
            </div>
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {GRADES.map((g) => {
                const count = allExportableTasks.filter((t) => t.grade === g).length;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setSelectedGrade(g)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      selectedGrade === g
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {g} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 flex-1 space-y-4">
            {gradeTasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No graded tasks ready for {selectedGrade} yet. Grade a Lab Submission or Notebook Assessment first.
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Select {selectedGrade} assignment columns to include:
                </div>
                {gradeTasks.map((task) => {
                  const checked = selectedTaskIds[task.id] !== false;
                  const alreadyExported = Boolean(
                    state.schoologyExports[`${selectedGrade}::${task.assignmentName}`]
                  );
                  return (
                    <label
                      key={task.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedTaskIds((prev) => ({
                              ...prev,
                              [task.id]: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {task.assignmentName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {task.category} · {task.gradedCount} scores · {task.date}
                          </div>
                        </div>
                      </div>
                      {alreadyExported && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Exported
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {/* Manual Entry Warning Summary */}
            {schoologyPreview.manualEntries.length > 0 && (
              <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>{schoologyPreview.manualEntries.length}</strong> student
                    {schoologyPreview.manualEntries.length === 1 ? '' : 's'} with blank{' '}
                    <code className="font-mono">Unique User ID</code> excluded from CSV so Schoology Import will not error.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Checklist ({schoologyPreview.manualEntries.length})
                </button>
              </div>
            )}
          </div>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {schoologyPreview.filename} · {schoologyPreview.exportedRowCount} rows
            </div>
            <button
              type="button"
              disabled={chosenTasks.length === 0 || schoologyPreview.exportedRowCount === 0}
              onClick={handleExportSchoologyCsv}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Export {schoologyPreview.filename}
            </button>
          </div>
        </section>

        {/* Panel 2: Assessment Log Excel Export (AY2026-27_Marks_Log.xlsx) */}
        <section className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                2. Marks Log Workbook (.xlsx)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Preserves every existing row in <code className="font-mono">AY2026-27_Marks_Log.xlsx</code> and appends only new Grade + Student + Task rows.
              </p>
            </div>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleLoadExistingExcel(f);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onLinkMarksFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {linkedMarksFilename ? 'Switch Linked .xlsx' : 'Link .xlsx (Auto-Save)'}
              </button>
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import .xlsx
              </button>
            </div>
          </div>

          <div className="p-4 flex-1 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Preserved Rows</div>
                <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {marksLogMergePreview.preservedCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">New / Updated</div>
                <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  +{marksLogMergePreview.appendedCount}
                  {marksLogMergePreview.updatedCount > 0 ? ` / ${marksLogMergePreview.updatedCount}` : ''}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Unchanged</div>
                <div className="mt-0.5 text-xl font-semibold font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {marksLogMergePreview.skippedDuplicates}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <div className="font-medium text-slate-800 dark:text-slate-200">
                Exact 8-Column Workbook Schema
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Grade · Student · Category · Task · Date · Score · Out_of · Notes
              </div>
              <div className="pt-1 text-slate-500 dark:text-slate-400">
                Active base workbook:{' '}
                <span className="font-mono text-slate-700 dark:text-slate-300">
                  {linkedMarksFilename || state.marksLogFilename || 'AY2026-27_Marks_Log.xlsx (new)'}
                </span>
              </div>
              {linkedMarksFilename && (
                <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                  Live Auto-Save linked to {linkedMarksFilename}
                  {lastMarksFileSave
                    ? ` · Last written ${new Date(lastMarksFileSave).toLocaleTimeString()}`
                    : ''}
                </div>
              )}
            </div>
          </div>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Total after merge: {marksLogMergePreview.merged.length} rows
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {linkedMarksFilename && (
                <button
                  type="button"
                  disabled={marksLogMergePreview.merged.length === 0}
                  onClick={onSaveMarksNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  Save to {linkedMarksFilename} Now
                </button>
              )}
              <button
                type="button"
                disabled={marksLogMergePreview.merged.length === 0}
                onClick={handleExportMarksLog}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Download .xlsx Copy
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Section 3: OneDrive Two-PC Folder Persistence & Full State Snapshot */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <FolderSync className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              OneDrive Two-PC Sync (ICT-Teacher &amp; ICT Office)
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Connect your OneDrive <code className="font-mono">Lab-Website</code> folder to read{' '}
            <code className="font-mono">Submissions/uploads_log.csv</code> and auto-save all G8/G9/G10 rosters, aliases, rubric scores, and sync history to{' '}
            <code className="font-mono">GraderData/grader_state.json</code>.
          </p>
          {connectedFolderName && (
            <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              Connected to folder &ldquo;{connectedFolderName}&rdquo;
              {lastOneDriveSync
                ? ` · Last written ${new Date(lastOneDriveSync).toLocaleTimeString()}`
                : ''}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onConnectOneDrive}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            {connectedFolderName ? 'Switch OneDrive Folder' : 'Connect OneDrive Folder'}
          </button>

          {connectedFolderName && (
            <button
              type="button"
              onClick={onSaveToOneDrive}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Write State Now
            </button>
          )}

          <button
            type="button"
            onClick={handleExportFullStateJson}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Export grader_state.json
          </button>

          <input
            ref={stateRestoreRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleRestoreFullStateJson(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => stateRestoreRef.current?.click()}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Import grader_state.json
          </button>

          {hasPreSyncBackup && (
            <button
              type="button"
              onClick={onRestorePreSyncBackup}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer whitespace-nowrap"
              title="Merge back the automatic local snapshot saved right before your last OneDrive connect"
            >
              Restore Pre-Sync Backup
            </button>
          )}
        </div>
      </section>

      {/* Dedicated Manual Entry Checklist Slide-Over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Manual Entry Checklist ({selectedGrade})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Students with blank Unique User ID in Schoology. Copy and type directly into Schoology Gradebook.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {schoologyPreview.manualEntries.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  All graded students in {selectedGrade} have a valid Unique User ID.
                </div>
              ) : (
                schoologyPreview.manualEntries.map((item) => {
                  const isDone = Boolean(checkedManual[item.studentKey]);
                  const line = formatManualLine(item);
                  return (
                    <div
                      key={item.studentKey}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        isDone
                          ? 'bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 opacity-65'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isDone}
                            onChange={(e) =>
                              setCheckedManual((prev) => ({
                                ...prev,
                                [item.studentKey]: e.target.checked,
                              }))
                            }
                            className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <div>
                            <div
                              className={`text-sm font-semibold text-slate-900 dark:text-slate-100 ${
                                isDone ? 'line-through' : ''
                              }`}
                            >
                              {item.studentName}
                            </div>
                            <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                              Username: {item.username} · {item.grade}
                            </div>
                          </div>
                        </label>

                        <button
                          type="button"
                          onClick={() => copyText(item.studentKey, line)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                        >
                          {copiedKey === item.studentKey ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <ClipboardCopy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>

                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                        {Object.entries(item.scores).map(([taskName, score]) => {
                          if (score === '') return null;
                          const copyId = `${item.studentKey}::${taskName}`;
                          return (
                            <div
                              key={taskName}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="text-slate-600 dark:text-slate-400 truncate">
                                {taskName}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText(copyId, String(score))}
                                className="inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                                title="Click to copy score"
                              >
                                {score}/100
                                {copiedKey === copyId ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <ClipboardCopy className="w-3 h-3 text-slate-400" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {schoologyPreview.manualEntries.length > 0 && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const allText = schoologyPreview.manualEntries
                      .map(formatManualLine)
                      .join('\n');
                    copyText('all_manual', allText);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                >
                  {copiedKey === 'all_manual' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied All Rows
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      Copy All ({schoologyPreview.manualEntries.length})
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
