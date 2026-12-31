import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ALL_CV_GRADES,
  AssessmentCategory,
  CoreValueIndicatorScores,
  CoreValuesGrade,
  CoreValuesSheet,
  Grade,
  GraderState,
  JuniorGrade,
  NotebookAssessment,
  SchoologyStudent,
} from '../types/grader';
import {
  buildIndicatorsForStatus,
  NOTE_STATUS_LABELS,
  parseClassNotes,
  ParsedNoteStatus,
  ParsedStudentNoteRow,
  SAMPLE_CLASS_NOTE,
} from '../utils/classNotesParser';
import {
  computeCvWeighted20,
  computePillarTotal,
  computeTotalCv100,
  CV_LEVEL_SCALE,
  getBandForGrade,
  hasAnyCvScore,
  ICT_CORE_VALUES_FRAMEWORKS,
} from '../utils/coreValuesRubric';
import { ASSESSMENT_CATEGORIES } from '../utils/rubric';

interface ClassNotesPanelProps {
  state: GraderState;
  selectedGrade: CoreValuesGrade;
  onChangeGrade: (grade: CoreValuesGrade) => void;
  onSaveToRubrics: (payload: {
    sheet: CoreValuesSheet;
    notebookAssessment?: NotebookAssessment;
  }) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

function isJuniorGrade(g: CoreValuesGrade): g is JuniorGrade {
  return g === 'G2' || g === 'G3' || g === 'G4' || g === 'G5';
}

const STATUS_OPTIONS: ParsedNoteStatus[] = [
  'exemplary',
  'good',
  'almost_done',
  'half_done',
  'needs_work',
  'not_submitted',
  'absent',
];

export const ClassNotesPanel: React.FC<ClassNotesPanelProps> = ({
  state,
  selectedGrade,
  onChangeGrade,
  onSaveToRubrics,
  onNotify,
}) => {
  const [rawText, setRawText] = useState('');
  const [taskName, setTaskName] = useState('');
  const [category, setCategory] = useState<AssessmentCategory>('Core Values');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [unsubmittedAsZero, setUnsubmittedAsZero] = useState(true);
  const [syncToNotebookLog, setSyncToNotebookLog] = useState(true);
  const [rows, setRows] = useState<ParsedStudentNoteRow[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  const [restDetected, setRestDetected] = useState(false);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const roster: SchoologyStudent[] = useMemo(() => {
    if (isJuniorGrade(selectedGrade)) {
      return state.juniorRosters?.[selectedGrade] || [];
    }
    return state.rosters[selectedGrade as Grade] || [];
  }, [selectedGrade, state.juniorRosters, state.rosters]);

  const band = getBandForGrade(selectedGrade);
  const framework = ICT_CORE_VALUES_FRAMEWORKS[band];

  // Auto-parse helper
  const runParse = (
    textToParse: string,
    overrideGrade?: CoreValuesGrade,
    zeroMode?: boolean
  ) => {
    const trimmed = textToParse.trim();
    if (!trimmed) {
      setRows([]);
      setHasParsed(false);
      setRestDetected(false);
      return;
    }

    // First detect grade directly from text so we pick the right roster immediately
    const gradeMatch = trimmed.match(/\b(?:grade|g)\s*(10|9|8|5|4|3|2)\b/i);
    const targetGrade = (
      overrideGrade ||
      (gradeMatch ? (`G${gradeMatch[1]}` as CoreValuesGrade) : selectedGrade)
    );
    if (!overrideGrade && gradeMatch && targetGrade !== selectedGrade) {
      onChangeGrade(targetGrade);
    }

    const targetRoster = isJuniorGrade(targetGrade)
      ? state.juniorRosters?.[targetGrade] || []
      : state.rosters[targetGrade as Grade] || [];

    const parsed = parseClassNotes(trimmed, {
      fallbackGrade: targetGrade,
      roster: targetRoster,
      aliases: state.aliases,
      defaultUnsubmittedToZero: zeroMode ?? unsubmittedAsZero,
    });

    setTaskName(parsed.detectedTaskName);
    setCategory(parsed.detectedCategory);
    setDate(parsed.detectedDate);
    setRestDetected(parsed.restNotSubmittedDetected);
    setRows(parsed.rows);
    setHasParsed(true);
    setExpandedRowId(null);

    const matchedCount = parsed.rows.filter(
      (r) => r.studentKey && !r.isFromOtherNotSubmitted
    ).length;
    if (parsed.unmatchedTokens.length > 0) {
      onNotify(
        `Parsed ${matchedCount} student(s). ${parsed.unmatchedTokens.length} name(s) need quick selection.`,
        'warning'
      );
    } else if (matchedCount > 0) {
      onNotify(
        `Parsed ${matchedCount} student note(s) for ${targetGrade}${
          parsed.restNotSubmittedDetected ? ' + marked remaining students as not submitted' : ''
        }.`,
        'success'
      );
    }
  };

  // Update remaining unsubmitted rows if toggle changes after parsing
  useEffect(() => {
    if (!hasParsed) return;
    setRows((prev) =>
      prev.map((r) => {
        if (!r.isFromOtherNotSubmitted) return r;
        return {
          ...r,
          includeInSave: unsubmittedAsZero,
          score100: unsubmittedAsZero ? 0 : null,
        };
      })
    );
  }, [unsubmittedAsZero, hasParsed]);

  const updateRow = (rowId: string, patch: Partial<ParsedStudentNoteRow>) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const handleStatusChange = (rowId: string, nextStatus: ParsedNoteStatus) => {
    const built = buildIndicatorsForStatus(nextStatus, band);
    updateRow(rowId, {
      status: nextStatus,
      indicators: built.indicators,
      score100: built.score100,
      includeInSave: nextStatus !== 'absent',
      reasons: [`Set to ${NOTE_STATUS_LABELS[nextStatus]}`],
    });
  };

  const handleStudentSelect = (rowId: string, studentKey: string) => {
    const found = roster.find((s) => s.key === studentKey);
    if (!found) {
      updateRow(rowId, { studentKey: null, matchedName: null, includeInSave: false });
      return;
    }
    updateRow(rowId, {
      studentKey: found.key,
      matchedName: found.fullName,
      includeInSave: true,
    });
  };

  const handleIndicatorClick = (rowId: string, indicatorId: string, val: number) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const nextInd: CoreValueIndicatorScores = { ...r.indicators, [indicatorId]: val };
        const nextTotal = computeTotalCv100(nextInd, band);
        return {
          ...r,
          indicators: nextInd,
          score100: nextTotal,
          status: 'custom',
          includeInSave: true,
        };
      })
    );
  };

  const handleTryExample = () => {
    setRawText(SAMPLE_CLASS_NOTE);
    runParse(SAMPLE_CLASS_NOTE);
  };

  const handleClear = () => {
    setRawText('');
    setTaskName('');
    setRows([]);
    setHasParsed(false);
    setRestDetected(false);
    setExpandedRowId(null);
  };

  const summary = useMemo(() => {
    const mentioned = rows.filter((r) => !r.isFromOtherNotSubmitted);
    const others = rows.filter((r) => r.isFromOtherNotSubmitted);
    const unmatched = mentioned.filter((r) => !r.studentKey);
    const readyToSave = rows.filter((r) => r.studentKey && r.includeInSave);
    return { mentioned, others, unmatched, readyToSave };
  }, [rows]);

  const handleCommit = () => {
    const finalTask = taskName.trim();
    if (!finalTask) {
      onNotify('Enter a task name before saving.', 'warning');
      return;
    }
    if (summary.readyToSave.length === 0) {
      onNotify('No matched students selected to save.', 'warning');
      return;
    }

    const now = new Date().toISOString();
    const shouldLinkNotebook =
      syncToNotebookLog && !isJuniorGrade(selectedGrade);
    const notebookId = shouldLinkNotebook ? `nb_cv_${Date.now()}` : undefined;

    const sheetEntries: CoreValuesSheet['entries'] = {};
    const notebookEntries: NotebookAssessment['entries'] = {};

    for (const r of summary.readyToSave) {
      if (!r.studentKey) continue;
      sheetEntries[r.studentKey] = {
        indicators: { ...r.indicators },
        notes: r.note.trim(),
        updatedAt: now,
      };
      if (shouldLinkNotebook) {
        notebookEntries[r.studentKey] = {
          rawScore: hasAnyCvScore(r.indicators)
            ? computeTotalCv100(r.indicators, band)
            : r.score100,
          notes: r.note.trim(),
        };
      }
    }

    const sheet: CoreValuesSheet = {
      id: `cv_${selectedGrade}_${Date.now()}`,
      grade: selectedGrade,
      band,
      taskName: finalTask,
      date,
      linkedNotebookAssessmentId: notebookId,
      entries: sheetEntries,
      createdAt: now,
      updatedAt: now,
    };

    const notebookAssessment: NotebookAssessment | undefined =
      shouldLinkNotebook && notebookId
        ? {
            id: notebookId,
            grade: selectedGrade as Grade,
            category,
            taskName: finalTask,
            date,
            outOf: 100,
            entries: notebookEntries,
            createdAt: now,
          }
        : undefined;

    onSaveToRubrics({ sheet, notebookAssessment });
  };

  return (
    <div className="space-y-5">
      {/* Top Input Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Paste Class Notes → ICT Core Values Marks
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Drop rough lesson or notebook-check notes below. Students are auto-matched, notes map straight onto the 5×4 ICT Core Values rubric, and you can sharpen every indicator before or after saving.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTryExample}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer whitespace-nowrap"
            >
              Load Example Note
            </button>
            {rawText && (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="p-4 space-y-3">
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={7}
            placeholder={`Paste your notes directly, e.g.:\nNotebook - checks - Grade 10 - Core Value tasks\nUnit 6 ( Questions and Answers - Task )\n\nRoy , Diane , Gemma , Lexi , Stephy - Well done - keeping consistent with their work\nOther students have not submitted except these names\nBlair - almost done , clean work\nJude - half done - no notebook just paper`}
            className="w-full px-3.5 py-3 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>Works 100% offline in your browser — recognizes names, typos, commas, &ldquo;other students not submitted&rdquo;, &amp; ICT rubric keywords.</span>
            </div>

            <button
              type="button"
              onClick={() => runParse(rawText)}
              disabled={!rawText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Convert Notes to Marks
            </button>
          </div>
        </div>
      </div>

      {/* Parsed Task Metadata & Preview Table */}
      {hasParsed && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {/* Editable Task Bar */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Grade
                </label>
                <select
                  value={selectedGrade}
                  onChange={(e) => {
                    const nextG = e.target.value as CoreValuesGrade;
                    onChangeGrade(nextG);
                    runParse(rawText, nextG);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {ALL_CV_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssessmentCategory)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                >
                  {ASSESSMENT_CATEGORIES.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Task / Check Name
                </label>
                <input
                  type="text"
                  value={taskName}
                  onChange={(e) => setTaskName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Date
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                {restDetected && (
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={unsubmittedAsZero}
                      onChange={(e) => setUnsubmittedAsZero(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Record &ldquo;other students not submitted&rdquo; ({summary.others.length}) as{' '}
                      <strong>0/100</strong>
                    </span>
                  </label>
                )}

                {!isJuniorGrade(selectedGrade) && (
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncToNotebookLog}
                      onChange={(e) => setSyncToNotebookLog(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>
                      Sync to <strong>Marks Log &amp; Schoology</strong> (updates live as you sharpen)
                    </span>
                  </label>
                )}
              </div>

              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {summary.readyToSave.length}
                  </strong>{' '}
                  ready
                </span>
                {summary.unmatched.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {summary.unmatched.length} unmatched
                  </span>
                )}
              </div>
            </div>
          </div>

          {roster.length === 0 ? (
            <div className="p-8 text-center text-sm text-amber-800 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-950/20">
              No {selectedGrade} student roster loaded yet. Import a Schoology CSV in{' '}
              <strong>Roster &amp; Mapping</strong> (or Core Values for G2–G5) so names can be matched automatically.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 w-8">Save</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Student (Matched)</th>
                    <th className="py-2.5 px-3 min-w-[140px]">Status Preset</th>
                    <th className="py-2.5 px-3 min-w-[230px]">Class Note &amp; Rubric Reason</th>
                    <th className="py-2.5 px-3 text-right min-w-[115px]">CV Score</th>
                    <th className="py-2.5 px-3 text-right min-w-[120px]">Rubric</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {rows.map((row) => {
                    const isExpanded = expandedRowId === row.id;
                    const displayScore = hasAnyCvScore(row.indicators)
                      ? computeTotalCv100(row.indicators, band)
                      : row.score100;
                    const weighted20 =
                      displayScore !== null ? computeCvWeighted20(displayScore) : null;

                    return (
                      <React.Fragment key={row.id}>
                        <tr
                          className={`${
                            row.isFromOtherNotSubmitted
                              ? 'bg-slate-50/40 dark:bg-slate-950/25'
                              : !row.studentKey
                              ? 'bg-amber-50/50 dark:bg-amber-950/15'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          <td className="py-2.5 px-3 align-top">
                            <input
                              type="checkbox"
                              checked={row.includeInSave && Boolean(row.studentKey)}
                              disabled={!row.studentKey}
                              onChange={(e) =>
                                updateRow(row.id, { includeInSave: e.target.checked })
                              }
                              className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer disabled:opacity-40"
                            />
                          </td>

                          <td className="py-2.5 px-3 align-top">
                            {row.studentKey ? (
                              <div>
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {row.matchedName}
                                </div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {row.isFromOtherNotSubmitted
                                    ? 'Auto-added (not listed)'
                                    : `From "${row.rawToken}"`}
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                  &ldquo;{row.rawToken}&rdquo; — select student:
                                </div>
                                <select
                                  value=""
                                  onChange={(e) => handleStudentSelect(row.id, e.target.value)}
                                  className="w-full px-2 py-1 text-xs rounded border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                >
                                  <option value="">Choose {selectedGrade} student…</option>
                                  {roster.map((s) => (
                                    <option key={s.key} value={s.key}>
                                      {s.fullName}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 align-top">
                            <select
                              value={row.status === 'custom' ? 'good' : row.status}
                              onChange={(e) =>
                                handleStatusChange(row.id, e.target.value as ParsedNoteStatus)
                              }
                              className="w-full px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                            >
                              {row.status === 'custom' && (
                                <option value="custom">Custom (Sharpened)</option>
                              )}
                              {STATUS_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {NOTE_STATUS_LABELS[opt]}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-2.5 px-3 align-top">
                            <input
                              type="text"
                              value={row.note}
                              onChange={(e) => updateRow(row.id, { note: e.target.value })}
                              className="w-full px-2 py-1 text-xs rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 bg-transparent focus:bg-white dark:focus:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none"
                            />
                            {row.reasons.length > 0 && (
                              <div className="px-2 mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                                {row.reasons.join(' · ')}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 align-top text-right font-mono tabular-nums">
                            {displayScore !== null ? (
                              <div>
                                <div
                                  className={`text-sm font-bold ${
                                    displayScore >= 90
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : displayScore >= 70
                                      ? 'text-blue-600 dark:text-blue-400'
                                      : displayScore > 0
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }`}
                                >
                                  {displayScore}
                                  <span className="text-[11px] font-normal text-slate-400">/100</span>
                                </div>
                                {weighted20 !== null && (
                                  <div className="text-[10px] text-slate-500">
                                    {weighted20.toFixed(1)} / 20%
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 align-top text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedRowId(isExpanded ? null : row.id)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                  isExpanded
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                                }`}
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                Sharpen
                                {isExpanded ? (
                                  <ChevronUp className="w-3 h-3" />
                                ) : (
                                  <ChevronDown className="w-3 h-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setRows((prev) => prev.filter((r) => r.id !== row.id))
                                }
                                className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Inline 5x4 ICT Core Values Rubric Sharpener */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90 dark:bg-slate-950/70">
                            <td colSpan={6} className="p-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
                                {framework.map((pillar) => {
                                  const pTotal = computePillarTotal(row.indicators, pillar);
                                  return (
                                    <div
                                      key={pillar.id}
                                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                                    >
                                      <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                                        <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                          {pillar.name}
                                        </span>
                                        <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                          {pTotal}/20
                                        </span>
                                      </div>
                                      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                                        {pillar.indicators.map((ind) => {
                                          const cur = row.indicators[ind.id] || 0;
                                          return (
                                            <div key={ind.id} className="px-2.5 py-2 space-y-1.5">
                                              <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 leading-tight">
                                                {ind.ictLabel}
                                              </div>
                                              <div className="flex items-center gap-1">
                                                {CV_LEVEL_SCALE.slice()
                                                  .reverse()
                                                  .map((lvl) => (
                                                    <button
                                                      key={lvl.score}
                                                      type="button"
                                                      onClick={() =>
                                                        handleIndicatorClick(
                                                          row.id,
                                                          ind.id,
                                                          lvl.score
                                                        )
                                                      }
                                                      title={`${lvl.score} — ${lvl.label}: ${lvl.shortDesc}`}
                                                      className={`flex-1 py-1 text-[11px] font-mono font-bold rounded border transition-colors cursor-pointer ${
                                                        cur === lvl.score
                                                          ? 'bg-blue-600 border-blue-600 text-white'
                                                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-blue-400'
                                                      }`}
                                                    >
                                                      {lvl.score}
                                                    </button>
                                                  ))}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Save Footer */}
          {roster.length > 0 && (
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                Saves all {summary.readyToSave.length} student score(s) + teacher notes into your{' '}
                <strong>Core Values Rubric Dashboard</strong>
                {syncToNotebookLog && !isJuniorGrade(selectedGrade)
                  ? ' and keeps Marks History, Excel auto-save, and Schoology CSV in sync.'
                  : '.'}
              </div>

              <button
                type="button"
                onClick={handleCommit}
                disabled={summary.readyToSave.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                Save &amp; Open Rubrics Dashboard
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
