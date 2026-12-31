import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  AssessmentCategory,
  Grade,
  GRADES,
  GraderState,
  NotebookAssessment,
} from '../types/grader';
import { buildSchoologyImportCsv, triggerTextDownload } from '../utils/parsers';
import {
  ASSESSMENT_CATEGORIES,
  OUT_OF_PRESETS,
  scaleRawScoreTo100,
} from '../utils/rubric';

interface NotebookExamsViewProps {
  state: GraderState;
  linkedMarksFilename: string | null;
  connectedFolderName: string | null;
  lastMarksFileSave: string | null;
  isSavingMarksFile: boolean;
  onLinkMarksFile: () => void;
  onSaveMarksNow: () => void;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
  onOpenClassNotes?: () => void;
}

export const NotebookExamsView: React.FC<NotebookExamsViewProps> = ({
  state,
  linkedMarksFilename,
  connectedFolderName,
  lastMarksFileSave,
  isSavingMarksFile,
  onLinkMarksFile,
  onSaveMarksNow,
  onUpdateState,
  onNotify,
  onOpenClassNotes,
}) => {
  const [selectedId, setSelectedId] = useState<string>(
    state.notebookAssessments[0]?.id || ''
  );

  // New assessment creation form
  const [newGrade, setNewGrade] = useState<Grade>('G10');
  const [newCategory, setNewCategory] = useState<AssessmentCategory>('Unit tests');
  const [newTaskName, setNewTaskName] = useState('');
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newOutOf, setNewOutOf] = useState<number>(30);
  const [showCreateForm, setShowCreateForm] = useState(
    state.notebookAssessments.length === 0
  );

  const rawInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const activeAssessment = useMemo(() => {
    return (
      state.notebookAssessments.find((a) => a.id === selectedId) ||
      state.notebookAssessments[0] ||
      null
    );
  }, [state.notebookAssessments, selectedId]);

  const activeRoster = useMemo(
    () => (activeAssessment ? state.rosters[activeAssessment.grade] : []),
    [state.rosters, activeAssessment]
  );

  const handleCreateAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskName.trim();
    if (!trimmed || newOutOf <= 0) return;

    const created: NotebookAssessment = {
      id: `nb_${Date.now()}`,
      grade: newGrade,
      category: newCategory,
      taskName: trimmed,
      date: newDate,
      outOf: newOutOf,
      entries: {},
      createdAt: new Date().toISOString(),
    };

    onUpdateState((prev) => ({
      ...prev,
      notebookAssessments: [created, ...prev.notebookAssessments],
    }));

    setSelectedId(created.id);
    setNewTaskName('');
    setShowCreateForm(false);
    onNotify(`Created ${newGrade} assessment "${trimmed}" (/${newOutOf}).`, 'success');
  };

  const handleDeleteAssessment = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      notebookAssessments: prev.notebookAssessments.filter((a) => a.id !== id),
    }));
    if (selectedId === id) {
      const remaining = state.notebookAssessments.filter((a) => a.id !== id);
      setSelectedId(remaining[0]?.id || '');
    }
    onNotify('Removed assessment from Notebook & Exams log.', 'info');
  };

  const updateAssessmentField = (patch: Partial<NotebookAssessment>) => {
    if (!activeAssessment) return;
    onUpdateState((prev) => ({
      ...prev,
      notebookAssessments: prev.notebookAssessments.map((a) =>
        a.id === activeAssessment.id ? { ...a, ...patch } : a
      ),
    }));
  };

  const updateStudentEntry = (
    studentKey: string,
    patch: { rawScore?: number | null; notes?: string }
  ) => {
    if (!activeAssessment) return;
    onUpdateState((prev) => ({
      ...prev,
      notebookAssessments: prev.notebookAssessments.map((a) => {
        if (a.id !== activeAssessment.id) return a;
        const current = a.entries[studentKey] || { rawScore: null, notes: '' };
        return {
          ...a,
          entries: {
            ...a.entries,
            [studentKey]: {
              ...current,
              ...patch,
            },
          },
        };
      }),
    }));
  };

  const handleBulkRawFill = (rawVal: number) => {
    if (!activeAssessment) return;
    onUpdateState((prev) => ({
      ...prev,
      notebookAssessments: prev.notebookAssessments.map((a) => {
        if (a.id !== activeAssessment.id) return a;
        const nextEntries = { ...a.entries };
        for (const s of activeRoster) {
          nextEntries[s.key] = {
            ...(nextEntries[s.key] || { notes: '' }),
            rawScore: rawVal,
          };
        }
        return { ...a, entries: nextEntries };
      }),
    }));
    onNotify(`Set all ${activeAssessment.grade} students to ${rawVal}/${activeAssessment.outOf}.`, 'success');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = activeRoster[idx + 1];
      if (next) {
        rawInputRefs.current[next.key]?.focus();
        rawInputRefs.current[next.key]?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = activeRoster[idx - 1];
      if (prev) {
        rawInputRefs.current[prev.key]?.focus();
        rawInputRefs.current[prev.key]?.select();
      }
    }
  };

  const stats = useMemo(() => {
    if (!activeAssessment) return { graded: 0, total: 0, avg100: null as number | null };
    const scores100: number[] = [];
    for (const s of activeRoster) {
      const entry = activeAssessment.entries[s.key];
      if (entry && entry.rawScore !== null && entry.rawScore !== undefined) {
        const pct = scaleRawScoreTo100(entry.rawScore, activeAssessment.outOf);
        if (pct !== null) scores100.push(pct);
      }
    }
    return {
      graded: scores100.length,
      total: activeRoster.length,
      avg100:
        scores100.length > 0
          ? Math.round(scores100.reduce((a, b) => a + b, 0) / scores100.length)
          : null,
    };
  }, [activeAssessment, activeRoster]);

  const handleQuickExportAssessmentCsv = () => {
    if (!activeAssessment) return;
    const scoresByStudent: Record<string, number | null> = {};
    for (const s of activeRoster) {
      const entry = activeAssessment.entries[s.key];
      scoresByStudent[s.key] =
        entry && entry.rawScore !== null && entry.rawScore !== undefined
          ? scaleRawScoreTo100(entry.rawScore, activeAssessment.outOf)
          : null;
    }

    const csv = buildSchoologyImportCsv(activeAssessment.grade, activeRoster, [
      {
        id: `nb::${activeAssessment.id}`,
        assignmentName: activeAssessment.taskName,
        scoresByStudent,
      },
    ]);

    if (csv.exportedRowCount === 0) {
      onNotify('Enter at least one student mark before exporting CSV.', 'warning');
      return;
    }

    const safeTask = activeAssessment.taskName.replace(/[^\w\-]+/g, '_').slice(0, 32);
    const filename = `Schoology_${activeAssessment.grade}_${safeTask}.csv`;
    triggerTextDownload(csv.csvContent, filename);

    onUpdateState((prev) => ({
      ...prev,
      schoologyExports: {
        ...prev.schoologyExports,
        [`${activeAssessment.grade}::${activeAssessment.taskName}`]: {
          exportedAt: new Date().toISOString(),
          filename,
        },
      },
    }));

    if (csv.manualEntries.length > 0) {
      onNotify(
        `Downloaded ${filename} (${csv.exportedRowCount} rows). ${csv.manualEntries.length} student(s) have blank Unique User ID — view them in Export & Sync.`,
        'warning'
      );
    } else {
      onNotify(`Downloaded ${filename} (${csv.exportedRowCount} rows ready for Schoology).`, 'success');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Notebook &amp; Assessment Log — Raw Score Scaler
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Fast keyboard entry for physical notebooks, quizzes, unit tests, and exams. Automatically scales raw marks to <code className="font-mono text-xs">/100</code> for Schoology while preserving raw <code className="font-mono text-xs">Score / Out_of</code> for <code className="font-mono text-xs">AY2026-27_Marks_Log.xlsx</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onLinkMarksFile}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            {linkedMarksFilename ? `Linked: ${linkedMarksFilename}` : 'Link .xlsx for Auto-Save'}
          </button>

          <button
            type="button"
            onClick={onSaveMarksNow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {isSavingMarksFile
              ? 'Saving…'
              : linkedMarksFilename || connectedFolderName
              ? 'Save to File Now'
              : 'Save to .xlsx Now'}
          </button>

          {onOpenClassNotes && (
            <button
              type="button"
              onClick={onOpenClassNotes}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ClipboardList className="w-4 h-4" />
              Paste Class Notes
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Assessment
          </button>
        </div>
      </div>

      {/* Direct File Auto-Save Status Strip */}
      <div className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          {linkedMarksFilename ? (
            <span>
              <strong className="text-slate-900 dark:text-slate-100">Live Excel Auto-Save On:</strong>{' '}
              Every score writes straight to <code className="font-mono">{linkedMarksFilename}</code>
              {lastMarksFileSave
                ? ` · Last saved ${new Date(lastMarksFileSave).toLocaleTimeString()}`
                : ''}
            </span>
          ) : connectedFolderName ? (
            <span>
              <strong className="text-slate-900 dark:text-slate-100">OneDrive Auto-Save On:</strong>{' '}
              Saving to <code className="font-mono">{connectedFolderName}/GraderData</code>
              {lastMarksFileSave
                ? ` · Last saved ${new Date(lastMarksFileSave).toLocaleTimeString()}`
                : ''}
            </span>
          ) : (
            <span>
              Marks auto-save in your browser immediately. Click{' '}
              <strong className="text-slate-800 dark:text-slate-200">Link .xlsx for Auto-Save</strong>{' '}
              to pick your <code className="font-mono">AY2026-27_Marks_Log.xlsx</code> once and write every mark directly to disk.
            </span>
          )}
        </div>
      </div>

      {/* Create Assessment Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateAssessment}
          className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Create Notebook Check, Unit Test, or Exam
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Grade
              </label>
              <select
                value={newGrade}
                onChange={(e) => setNewGrade(e.target.value as Grade)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {GRADES.map((g) => (
                  <option key={g} value={g}>
                    Grade {g.slice(1)} ({state.rosters[g].length} students)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Category &amp; Weight
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as AssessmentCategory)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {ASSESSMENT_CATEGORIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Task / Assessment Name
              </label>
              <input
                type="text"
                required
                value={newTaskName}
                onChange={(e) => setNewTaskName(e.target.value)}
                placeholder="e.g. Unit 6 Practical Test or Notebook Check #2"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Date
              </label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Out_of:
              </span>
              <input
                type="number"
                min={1}
                step="any"
                value={newOutOf}
                onChange={(e) => setNewOutOf(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 px-2.5 py-1.5 text-sm font-mono font-semibold tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <div className="flex flex-wrap items-center gap-1">
                {OUT_OF_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNewOutOf(preset)}
                    className={`px-2 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                      newOutOf === preset
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-blue-400'
                    }`}
                  >
                    /{preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
              >
                Create &amp; Start Grading
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Saved Assessment Selector Strip */}
      {state.notebookAssessments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {state.notebookAssessments.map((item) => {
            const isActive = activeAssessment?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`px-3.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-500 text-slate-900 dark:text-slate-100'
                    : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold">{item.taskName}</div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {item.grade} · {item.category} · /{item.outOf} · {item.date}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Assessment Entry Table */}
      {!activeAssessment ? (
        <div className="py-16 px-6 text-center border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
          <BookOpenCheck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No Notebook or Exam assessments created yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Click &ldquo;New Assessment&rdquo; above to log physical notebook checks, quizzes, unit tests, or exams.
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          {/* Active Assessment Header & Quick Actions */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {activeAssessment.taskName}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  Grade {activeAssessment.grade.slice(1)} · {activeAssessment.category} ·{' '}
                  {activeAssessment.date} · Graded {stats.graded}/{stats.total}
                  {stats.avg100 !== null ? ` · Class Avg ${stats.avg100}%` : ''}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 mr-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">Out_of:</span>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={activeAssessment.outOf}
                  onChange={(e) =>
                    updateAssessmentField({
                      outOf: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-16 px-2 py-1 text-xs font-mono font-semibold tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="button"
                onClick={handleQuickExportAssessmentCsv}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer whitespace-nowrap"
                title="Download Schoology Import CSV for this assessment right away"
              >
                <Download className="w-3.5 h-3.5" />
                Schoology CSV
              </button>
              <button
                type="button"
                onClick={() => handleBulkRawFill(activeAssessment.outOf)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer whitespace-nowrap"
              >
                All Full Marks ({activeAssessment.outOf}/{activeAssessment.outOf})
              </button>
              <button
                type="button"
                onClick={() => handleBulkRawFill(0)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-red-400 cursor-pointer whitespace-nowrap"
              >
                Set All 0
              </button>
              <button
                type="button"
                onClick={() => handleDeleteAssessment(activeAssessment.id)}
                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                title="Delete assessment"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeRoster.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No students loaded in Grade {activeAssessment.grade.slice(1)} roster. Import a CSV in Roster &amp; Mapping.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Unique User ID</th>
                    <th className="py-2.5 px-4 text-right">
                      Raw Mark (/{activeAssessment.outOf})
                    </th>
                    <th className="py-2.5 px-4 text-right">Schoology (/100)</th>
                    <th className="py-2.5 px-4">Notes (for Marks Log)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {activeRoster.map((student, idx) => {
                    const entry = activeAssessment.entries[student.key];
                    const rawVal = entry?.rawScore ?? null;
                    const pct100 = scaleRawScoreTo100(rawVal, activeAssessment.outOf);

                    return (
                      <tr
                        key={student.key}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {student.fullName}
                        </td>
                        <td className="py-2 px-4 font-mono text-xs tabular-nums">
                          {student.missingUniqueId ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Blank ({student.username})
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              {student.uniqueUserId}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              ref={(el) => {
                                rawInputRefs.current[student.key] = el;
                              }}
                              type="number"
                              min={0}
                              max={activeAssessment.outOf * 1.2}
                              step="any"
                              value={rawVal === null ? '' : rawVal}
                              onChange={(e) => {
                                const v = e.target.value;
                                updateStudentEntry(student.key, {
                                  rawScore: v === '' ? null : Number(v),
                                });
                              }}
                              onKeyDown={(e) => handleKeyDown(e, idx)}
                              placeholder="—"
                              className="w-20 px-2.5 py-1 text-sm font-mono font-semibold text-right tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                            />
                            <span className="text-xs font-mono text-slate-400 tabular-nums">
                              /{activeAssessment.outOf}
                            </span>
                          </div>
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                          {pct100 !== null ? (
                            <span
                              className={
                                pct100 < 70
                                  ? 'text-red-600 dark:text-red-400'
                                  : pct100 >= 90
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }
                            >
                              {pct100}%
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2 px-4">
                          <input
                            type="text"
                            value={entry?.notes || ''}
                            onChange={(e) =>
                              updateStudentEntry(student.key, { notes: e.target.value })
                            }
                            placeholder="Optional note..."
                            className="w-full min-w-[160px] px-2.5 py-1 text-xs rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent focus:bg-white dark:focus:bg-slate-950 text-slate-700 dark:text-slate-300 focus:outline-none"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
