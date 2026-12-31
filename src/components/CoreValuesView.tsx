import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  ClipboardList,
  Download,
  FileSpreadsheet,
  HeartHandshake,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ALL_CV_GRADES,
  CoreValueBand,
  CoreValueIndicatorScores,
  CoreValuePillarId,
  CoreValuesGrade,
  CoreValuesSheet,
  Grade,
  GraderState,
  JuniorGrade,
  NotebookAssessment,
  SchoologyStudent,
} from '../types/grader';
import { ClassNotesPanel } from './ClassNotesPanel';
import {
  buildCoreValuesScoreSheetCsv,
  buildSummitTrailCoreValuesPrompt,
  computeCvWeighted20,
  computePillarTotal,
  computePillarTotals,
  computeTotalCv100,
  CV_LEVEL_SCALE,
  getAllIndicatorIds,
  getBandForGrade,
  hasAnyCvScore,
  ICT_CORE_VALUES_FRAMEWORKS,
  parseCoreValuesScoreSheetCsv,
} from '../utils/coreValuesRubric';
import { detectGradeFromString, normalizeText, resolveMarksLogStudent } from '../utils/matching';
import {
  buildSchoologyImportCsv,
  parseSchoologyCsv,
  triggerTextDownload,
} from '../utils/parsers';

interface CoreValuesViewProps {
  state: GraderState;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
  openNotesNonce?: number;
}

type CvSubTab = 'score' | 'notes' | 'profile' | 'rubric';

function isJuniorGrade(g: CoreValuesGrade): g is JuniorGrade {
  return g === 'G2' || g === 'G3' || g === 'G4' || g === 'G5';
}

export const CoreValuesView: React.FC<CoreValuesViewProps> = ({
  state,
  onUpdateState,
  onNotify,
  openNotesNonce,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<CoreValuesGrade>('G10');
  const [subTab, setSubTab] = useState<CvSubTab>(openNotesNonce ? 'notes' : 'score');
  const [selectedSheetId, setSelectedSheetId] = useState<string>('');
  const [activeStudentKey, setActiveStudentKey] = useState<string>('');
  const [newTaskName, setNewTaskName] = useState('');
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [rubricBandPreview, setRubricBandPreview] = useState<CoreValueBand>('igcse');

  useEffect(() => {
    if (openNotesNonce && openNotesNonce > 0) {
      setSubTab('notes');
    }
  }, [openNotesNonce]);

  const csvScoreSheetRef = useRef<HTMLInputElement>(null);
  const juniorRosterRef = useRef<HTMLInputElement>(null);

  const band = getBandForGrade(selectedGrade);
  const framework = ICT_CORE_VALUES_FRAMEWORKS[band];
  const allSheets = state.coreValuesSheets || [];

  const gradeRoster: SchoologyStudent[] = useMemo(() => {
    if (isJuniorGrade(selectedGrade)) {
      return state.juniorRosters?.[selectedGrade] || [];
    }
    return state.rosters[selectedGrade as Grade] || [];
  }, [selectedGrade, state.juniorRosters, state.rosters]);

  const gradeSheets = useMemo(
    () => allSheets.filter((s) => s.grade === selectedGrade),
    [allSheets, selectedGrade]
  );

  const activeSheet = useMemo(
    () =>
      gradeSheets.find((s) => s.id === selectedSheetId) ||
      gradeSheets[0] ||
      null,
    [gradeSheets, selectedSheetId]
  );

  const activeStudent = useMemo(() => {
    if (!gradeRoster.length) return null;
    return gradeRoster.find((s) => s.key === activeStudentKey) || gradeRoster[0];
  }, [gradeRoster, activeStudentKey]);

  const handleGradeChange = (g: CoreValuesGrade) => {
    setSelectedGrade(g);
    setSelectedSheetId('');
    setActiveStudentKey('');
    setRubricBandPreview(getBandForGrade(g));
  };

  const handleCreateSheet = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskName.trim();
    if (!trimmed) return;
    const now = new Date().toISOString();
    const created: CoreValuesSheet = {
      id: `cv_${selectedGrade}_${Date.now()}`,
      grade: selectedGrade,
      band,
      taskName: trimmed,
      date: newDate,
      entries: {},
      createdAt: now,
      updatedAt: now,
    };
    onUpdateState((prev) => ({
      ...prev,
      coreValuesSheets: [created, ...(prev.coreValuesSheets || [])],
    }));
    setSelectedSheetId(created.id);
    setNewTaskName('');
    setShowCreateForm(false);
    onNotify(`Created Core Values sheet "${trimmed}" for ${selectedGrade}.`, 'success');
  };

  const handleDeleteSheet = (sheetId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      coreValuesSheets: (prev.coreValuesSheets || []).filter((s) => s.id !== sheetId),
    }));
    if (selectedSheetId === sheetId) setSelectedSheetId('');
    onNotify('Removed Core Values sheet.', 'info');
  };

  const syncLinkedNotebookEntry = (
    prev: GraderState,
    sheet: CoreValuesSheet,
    studentKey: string,
    score100: number | null,
    notes?: string
  ): NotebookAssessment[] => {
    if (!sheet.linkedNotebookAssessmentId) return prev.notebookAssessments;
    return prev.notebookAssessments.map((a) => {
      if (a.id !== sheet.linkedNotebookAssessmentId) return a;
      const prevEntry = a.entries[studentKey] || { rawScore: null, notes: '' };
      return {
        ...a,
        entries: {
          ...a.entries,
          [studentKey]: {
            rawScore: score100,
            notes: notes !== undefined ? notes : prevEntry.notes,
          },
        },
      };
    });
  };

  const updateStudentIndicator = (
    sheetId: string,
    studentKey: string,
    indicatorId: string,
    val: number
  ) => {
    onUpdateState((prev) => {
      const targetSheet = (prev.coreValuesSheets || []).find((s) => s.id === sheetId);
      if (!targetSheet) return prev;
      const cur = targetSheet.entries[studentKey] || { indicators: {} };
      const nextIndicators: CoreValueIndicatorScores = {
        ...cur.indicators,
        [indicatorId]: val,
      };
      const nextTotal = computeTotalCv100(nextIndicators, targetSheet.band);

      return {
        ...prev,
        coreValuesSheets: (prev.coreValuesSheets || []).map((s) =>
          s.id !== sheetId
            ? s
            : {
                ...s,
                updatedAt: new Date().toISOString(),
                entries: {
                  ...s.entries,
                  [studentKey]: {
                    ...cur,
                    indicators: nextIndicators,
                    updatedAt: new Date().toISOString(),
                  },
                },
              }
        ),
        notebookAssessments: syncLinkedNotebookEntry(
          prev,
          targetSheet,
          studentKey,
          nextTotal,
          cur.notes
        ),
      };
    });
  };

  const updateStudentNote = (sheetId: string, studentKey: string, notes: string) => {
    onUpdateState((prev) => {
      const targetSheet = (prev.coreValuesSheets || []).find((s) => s.id === sheetId);
      if (!targetSheet) return prev;
      const cur = targetSheet.entries[studentKey] || { indicators: {} };
      const currentScore = hasAnyCvScore(cur.indicators)
        ? computeTotalCv100(cur.indicators, targetSheet.band)
        : targetSheet.entries[studentKey]
        ? 0
        : null;

      return {
        ...prev,
        coreValuesSheets: (prev.coreValuesSheets || []).map((s) =>
          s.id !== sheetId
            ? s
            : {
                ...s,
                updatedAt: new Date().toISOString(),
                entries: {
                  ...s.entries,
                  [studentKey]: {
                    ...cur,
                    notes,
                    updatedAt: new Date().toISOString(),
                  },
                },
              }
        ),
        notebookAssessments: syncLinkedNotebookEntry(
          prev,
          targetSheet,
          studentKey,
          currentScore,
          notes
        ),
      };
    });
  };

  const applyStudentPreset = (sheetId: string, studentKey: string, score: number) => {
    onUpdateState((prev) => {
      const targetSheet = (prev.coreValuesSheets || []).find((s) => s.id === sheetId);
      if (!targetSheet) return prev;
      const cur = targetSheet.entries[studentKey] || { indicators: {} };
      const nextIndicators: CoreValueIndicatorScores = {};
      if (score > 0) {
        for (const id of getAllIndicatorIds(targetSheet.band)) {
          nextIndicators[id] = score;
        }
      }
      const nextTotal = score > 0 ? computeTotalCv100(nextIndicators, targetSheet.band) : 0;

      return {
        ...prev,
        coreValuesSheets: (prev.coreValuesSheets || []).map((s) =>
          s.id !== sheetId
            ? s
            : {
                ...s,
                updatedAt: new Date().toISOString(),
                entries: {
                  ...s.entries,
                  [studentKey]: {
                    ...cur,
                    indicators: nextIndicators,
                    updatedAt: new Date().toISOString(),
                  },
                },
              }
        ),
        notebookAssessments: syncLinkedNotebookEntry(
          prev,
          targetSheet,
          studentKey,
          nextTotal,
          cur.notes
        ),
      };
    });
  };

  const handleSaveFromClassNotes = (payload: {
    sheet: CoreValuesSheet;
    notebookAssessment?: NotebookAssessment;
  }) => {
    onUpdateState((prev) => ({
      ...prev,
      coreValuesSheets: [payload.sheet, ...(prev.coreValuesSheets || [])],
      notebookAssessments: payload.notebookAssessment
        ? [payload.notebookAssessment, ...prev.notebookAssessments]
        : prev.notebookAssessments,
    }));
    setSelectedGrade(payload.sheet.grade);
    setSelectedSheetId(payload.sheet.id);
    const firstKey = Object.keys(payload.sheet.entries)[0] || '';
    if (firstKey) setActiveStudentKey(firstKey);
    setSubTab('score');
    onNotify(
      `Saved "${payload.sheet.taskName}" (${Object.keys(payload.sheet.entries).length} students)${
        payload.notebookAssessment ? ' and synced to Marks Log & Schoology.' : '.'
      } Sharpen any indicator below.`,
      'success'
    );
  };

  const handleImportJuniorRoster = async (file: File) => {
    if (!isJuniorGrade(selectedGrade)) return;
    try {
      const text = await file.text();
      const parsed = parseSchoologyCsv(text, 'G8');
      const mapped: SchoologyStudent[] = parsed.students.map((s) => ({
        ...s,
        key: s.key.replace(/^G8::/, `${selectedGrade}::`),
      }));
      if (mapped.length === 0) {
        onNotify(`No student rows found in ${file.name}.`, 'warning');
        return;
      }
      onUpdateState((prev) => ({
        ...prev,
        juniorRosters: {
          ...(prev.juniorRosters || {}),
          [selectedGrade]: mapped,
        },
      }));
      onNotify(`Imported ${mapped.length} ${selectedGrade} students from ${file.name}.`, 'success');
    } catch {
      onNotify(`Could not parse ${file.name}. Upload a Schoology CSV export.`, 'warning');
    }
  };

  const handleImportScoreSheetCsv = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCoreValuesScoreSheetCsv(text, band);
      if (parsed.studentColumns.length === 0) {
        onNotify(`No student columns recognized in ${file.name}.`, 'warning');
        return;
      }

      const now = new Date().toISOString();
      const baseName = file.name.replace(/\.csv$/i, '').replace(/_/g, ' ');
      const newEntries: CoreValuesSheet['entries'] = {};
      const nextJuniorAdditions: SchoologyStudent[] = [...gradeRoster];

      for (const col of parsed.studentColumns) {
        if (!hasAnyCvScore(col.scores)) continue;
        let matched = resolveMarksLogStudent(
          col.name,
          nextJuniorAdditions,
          state.aliases,
          isJuniorGrade(selectedGrade) ? null : (selectedGrade as Grade)
        );
        if (!matched) {
          // Create a lightweight student entry so imported CSV columns are never lost
          const synthKey = `${selectedGrade}::cv_${normalizeText(col.name).replace(/\s+/g, '_')}`;
          matched = {
            key: synthKey,
            grade: isJuniorGrade(selectedGrade) ? 'G8' : (selectedGrade as Grade),
            firstName: col.name,
            lastName: '',
            fullName: col.name,
            uniqueUserId: '',
            username: normalizeText(col.name).replace(/\s+/g, '.'),
            missingUniqueId: true,
          };
          nextJuniorAdditions.push(matched);
        }
        newEntries[matched.key] = {
          indicators: col.scores,
          updatedAt: now,
        };
      }

      const created: CoreValuesSheet = {
        id: `cv_${selectedGrade}_${Date.now()}`,
        grade: selectedGrade,
        band,
        taskName: baseName,
        date: new Date().toISOString().slice(0, 10),
        entries: newEntries,
        createdAt: now,
        updatedAt: now,
      };

      onUpdateState((prev) => ({
        ...prev,
        ...(isJuniorGrade(selectedGrade) && nextJuniorAdditions.length > gradeRoster.length
          ? {
              juniorRosters: {
                ...(prev.juniorRosters || {}),
                [selectedGrade]: nextJuniorAdditions,
              },
            }
          : {}),
        coreValuesSheets: [created, ...(prev.coreValuesSheets || [])],
      }));
      setSelectedSheetId(created.id);
      onNotify(
        `Imported ${Object.keys(newEntries).length} scored student(s) from ${file.name}.`,
        'success'
      );
    } catch {
      onNotify(`Could not import ${file.name}.`, 'warning');
    }
  };

  const handleExportScoreSheet = () => {
    if (!activeSheet) return;
    const csv = buildCoreValuesScoreSheetCsv(activeSheet, gradeRoster);
    const safeName = activeSheet.taskName.replace(/[^\w\-]+/g, '_').slice(0, 36);
    triggerTextDownload(csv, `Core_Values_${selectedGrade}_${safeName}.csv`);
    onNotify(`Downloaded Core_Values_${selectedGrade}_${safeName}.csv.`, 'success');
  };

  const handleExportSchoologyCsv = () => {
    if (!activeSheet) return;
    const scoresByStudent: Record<string, number | null> = {};
    for (const s of gradeRoster) {
      const entry = activeSheet.entries[s.key];
      scoresByStudent[s.key] = hasAnyCvScore(entry?.indicators)
        ? computeTotalCv100(entry?.indicators, activeSheet.band)
        : null;
    }
    const built = buildSchoologyImportCsv(
      isJuniorGrade(selectedGrade) ? 'G8' : (selectedGrade as Grade),
      gradeRoster,
      [
        {
          id: activeSheet.id,
          assignmentName: `${activeSheet.taskName} (Core Values)`,
          scoresByStudent,
        },
      ]
    );
    const filename = `Schoology_CoreValues_${selectedGrade}.csv`;
    triggerTextDownload(built.csvContent, filename);
    if (built.manualEntries.length > 0) {
      onNotify(
        `Downloaded ${filename} (${built.exportedRowCount} rows). ${built.manualEntries.length} student(s) had blank Unique User ID.`,
        'warning'
      );
    } else {
      onNotify(`Downloaded ${filename} (${built.exportedRowCount} rows ready for Schoology 20% CV category).`, 'success');
    }
  };

  const handleCopySummitPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildSummitTrailCoreValuesPrompt());
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
      onNotify('Copied G2–G5 Core Values prompt for Summit Trail.', 'success');
    } catch {
      onNotify('Clipboard copy blocked by browser.', 'warning');
    }
  };

  // Growth Profile: combine all CoreValuesSheets for selectedGrade PLUS any LabSubmissions using Full 5x4 cvIndicators
  const growthProfile = useMemo(() => {
    const pillarKeys: CoreValuePillarId[] = [
      'responsibility',
      'respect',
      'holistic',
      'wisdom',
      'selfExpression',
    ];
    const recordsByStudent = new Map<
      string,
      {
        student: SchoologyStudent;
        evalCount: number;
        pillarSums: Record<CoreValuePillarId, number>;
        total100Sum: number;
      }
    >();

    for (const s of gradeRoster) {
      recordsByStudent.set(s.key, {
        student: s,
        evalCount: 0,
        pillarSums: {
          responsibility: 0,
          respect: 0,
          holistic: 0,
          wisdom: 0,
          selfExpression: 0,
        },
        total100Sum: 0,
      });
    }

    const ingestIndicators = (
      studentKey: string,
      indicators: CoreValueIndicatorScores | undefined,
      evalBand: CoreValueBand
    ) => {
      if (!hasAnyCvScore(indicators)) return;
      const bucket = recordsByStudent.get(studentKey);
      if (!bucket) return;
      const totals = computePillarTotals(indicators, evalBand);
      const sum100 = computeTotalCv100(indicators, evalBand);
      bucket.evalCount += 1;
      for (const k of pillarKeys) bucket.pillarSums[k] += totals[k];
      bucket.total100Sum += sum100;
    };

    // 1. Standalone Core Values Sheets
    for (const sheet of gradeSheets) {
      for (const [sk, entry] of Object.entries(sheet.entries || {})) {
        ingestIndicators(sk, entry.indicators, sheet.band);
      }
    }

    // 2. Embedded Full 5x4 CV scores inside Lab Submissions (G8–G10)
    if (!isJuniorGrade(selectedGrade)) {
      for (const [taskFolder, taskGrades] of Object.entries(state.labGrades || {})) {
        const meta = state.taskMeta[taskFolder];
        const taskGrade = meta?.grade || detectGradeFromString(taskFolder);
        if (taskGrade !== selectedGrade) continue;
        for (const [sk, g] of Object.entries(taskGrades)) {
          if (g.cvIndicators && hasAnyCvScore(g.cvIndicators)) {
            ingestIndicators(sk, g.cvIndicators, 'igcse');
          }
        }
      }
    }

    return Array.from(recordsByStudent.values()).map((r) => ({
      student: r.student,
      evalCount: r.evalCount,
      avgPillars: {
        responsibility: r.evalCount ? Math.round((r.pillarSums.responsibility / r.evalCount) * 10) / 10 : null,
        respect: r.evalCount ? Math.round((r.pillarSums.respect / r.evalCount) * 10) / 10 : null,
        holistic: r.evalCount ? Math.round((r.pillarSums.holistic / r.evalCount) * 10) / 10 : null,
        wisdom: r.evalCount ? Math.round((r.pillarSums.wisdom / r.evalCount) * 10) / 10 : null,
        selfExpression: r.evalCount ? Math.round((r.pillarSums.selfExpression / r.evalCount) * 10) / 10 : null,
      },
      avg100: r.evalCount ? Math.round(r.total100Sum / r.evalCount) : null,
      avgWeighted20: r.evalCount ? computeCvWeighted20(r.total100Sum / r.evalCount) : null,
    }));
  }, [gradeRoster, gradeSheets, selectedGrade, state.labGrades, state.taskMeta]);

  const activeEntry = activeSheet && activeStudent ? activeSheet.entries[activeStudent.key] : undefined;
  const activeIndicators = activeEntry?.indicators || {};
  const activeTotal100 = computeTotalCv100(activeIndicators, band);
  const activeWeighted20 = computeCvWeighted20(activeTotal100);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            ICT Core Values Rubric &amp; Growth Tracker (20% Weight)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            5 official WZFS pillars × 4 ICT-adapted indicators (1–5 each = <strong>100 pts</strong> → <strong>20%</strong> Schoology Core Values weight), covering ICT lab care, computer handling, login &amp; setup.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvScoreSheetRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportScoreSheetCsv(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => csvScoreSheetRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Score Sheet CSV
          </button>

          <button
            type="button"
            onClick={() => setSubTab('notes')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70 cursor-pointer whitespace-nowrap"
          >
            <ClipboardList className="w-3.5 h-3.5" />
            Paste Notes → Marks
          </button>

          <button
            type="button"
            onClick={() => {
              setSubTab('score');
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New CV Check
          </button>
        </div>
      </div>

      {/* Grade Switcher + Sub-tab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {ALL_CV_GRADES.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => handleGradeChange(g)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                selectedGrade === g
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          {(
            [
              { id: 'score', label: 'Score a Task' },
              { id: 'notes', label: 'Paste Notes → Marks' },
              { id: 'profile', label: 'Growth Profile' },
              { id: 'rubric', label: 'ICT Rubric Guide' },
            ] as { id: CvSubTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1 font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Create New Core Values Sheet Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSheet}
          className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Task / Check Name ({selectedGrade} · {band === 'junior' ? 'Junior ICT' : 'IGCSE ICT'})
            </label>
            <input
              type="text"
              required
              value={newTaskName}
              onChange={(e) => setNewTaskName(e.target.value)}
              placeholder="e.g. Semester 1 Lab Check or HTML Portfolio"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
              className="px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
          >
            Create Sheet
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm(false)}
            className="px-3 py-2 text-xs text-slate-500 cursor-pointer"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Sub-tab 1: Score a Task */}
      {subTab === 'score' && (
        <div className="space-y-4">
          {/* Junior roster quick upload if empty */}
          {isJuniorGrade(selectedGrade) && gradeRoster.length === 0 && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="text-amber-900 dark:text-amber-200">
                No {selectedGrade} roster loaded yet. Import a Schoology CSV for {selectedGrade} — or click <strong>Import Score Sheet CSV</strong> above to load student columns straight from an existing Core Values sheet.
              </div>
              <input
                ref={juniorRosterRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportJuniorRoster(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => juniorRosterRef.current?.click()}
                className="px-3 py-1.5 font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 cursor-pointer whitespace-nowrap"
              >
                Import {selectedGrade} Roster CSV
              </button>
            </div>
          )}

          {/* Saved sheets selector strip */}
          {gradeSheets.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {gradeSheets.map((sheet) => (
                  <button
                    key={sheet.id}
                    type="button"
                    onClick={() => setSelectedSheetId(sheet.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      activeSheet?.id === sheet.id
                        ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-500 text-slate-900 dark:text-slate-100'
                        : 'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="text-xs font-semibold">{sheet.taskName}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {sheet.date} · {Object.keys(sheet.entries).length} scored
                    </div>
                  </button>
                ))}
              </div>

              {activeSheet && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportScoreSheet}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    Export Score Sheet CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportSchoologyCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Schoology CSV (/100)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSheet(activeSheet.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                    title="Delete Core Values sheet"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {!activeSheet ? (
            <div className="py-14 px-6 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <HeartHandshake className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No Core Values check created for {selectedGrade} yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Click <strong>New CV Check</strong> to start marking, or <strong>Import Score Sheet CSV</strong> to load your existing sheet.
              </p>
            </div>
          ) : gradeRoster.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              Add a roster CSV for {selectedGrade} to score students.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left student list */}
              <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {selectedGrade} Students ({gradeRoster.length})
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
                  {gradeRoster.map((s) => {
                    const stEntry = activeSheet.entries[s.key];
                    const stIndicators = stEntry?.indicators;
                    const scored = hasAnyCvScore(stIndicators);
                    const isExplicitZero = Boolean(stEntry && !scored);
                    const total = computeTotalCv100(stIndicators, band);
                    const isActive = activeStudent?.key === s.key;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setActiveStudentKey(s.key)}
                        className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">{s.fullName}</div>
                          {stEntry?.notes && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                              {stEntry.notes}
                            </div>
                          )}
                        </div>
                        <span
                          className={`text-xs font-mono tabular-nums shrink-0 ${
                            scored
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : isExplicitZero
                              ? 'font-semibold text-amber-600 dark:text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {scored ? `${total}` : isExplicitZero ? '0' : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right 5x4 Scoring Card */}
              {activeStudent && (
                <div className="lg:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {activeStudent.fullName}
                      </h3>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {activeSheet.taskName} · {band === 'junior' ? 'G2–G5 Junior ICT' : 'G8–G10 IGCSE ICT'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {[5, 4, 3].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyStudentPreset(activeSheet.id, activeStudent.key, preset)}
                          className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-500 cursor-pointer tabular-nums"
                        >
                          All {preset}s ({preset * 20})
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => applyStudentPreset(activeSheet.id, activeStudent.key, 0)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Clear
                      </button>

                      <div className="pl-3 ml-1 border-l border-slate-200 dark:border-slate-700 flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-xl font-bold text-blue-600 dark:text-blue-400">
                          {activeTotal100}
                        </span>
                        <span className="text-xs text-slate-400">/100</span>
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 ml-1">
                          {activeWeighted20.toFixed(1)} / 20%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Teacher Note / Synced Class Note bar */}
                  <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-slate-500 dark:text-slate-400 shrink-0">
                      Class / Marking Note:
                    </span>
                    <input
                      type="text"
                      value={activeEntry?.notes || ''}
                      onChange={(e) =>
                        updateStudentNote(activeSheet.id, activeStudent.key, e.target.value)
                      }
                      placeholder="Add observation (e.g. clean work, no notebook just paper)..."
                      className="flex-1 min-w-[200px] px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                    {activeSheet.linkedNotebookAssessmentId && (
                      <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                        Live-synced to Marks Log
                      </span>
                    )}
                  </div>

                  <div className="p-4 space-y-3">
                    {framework.map((pillar) => {
                      const pTotal = computePillarTotal(activeIndicators, pillar);
                      return (
                        <div
                          key={pillar.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden"
                        >
                          <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-xs border-b border-slate-100 dark:border-slate-800">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {pillar.name}
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              {pTotal} / 20
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                            {pillar.indicators.map((ind) => {
                              const current = activeIndicators[ind.id] || 0;
                              return (
                                <div
                                  key={ind.id}
                                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                      {ind.ictLabel}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      {ind.evidence}
                                    </div>
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                                      School indicator: {ind.schoolIndicator}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {CV_LEVEL_SCALE.slice()
                                      .reverse()
                                      .map((lvl) => {
                                        const isActive = current === lvl.score;
                                        return (
                                          <button
                                            key={lvl.score}
                                            type="button"
                                            onClick={() =>
                                              updateStudentIndicator(
                                                activeSheet.id,
                                                activeStudent.key,
                                                ind.id,
                                                lvl.score
                                              )
                                            }
                                            title={`${lvl.score} — ${lvl.label}: ${lvl.shortDesc}`}
                                            className={`w-8 h-8 rounded-md border text-xs font-mono font-bold tabular-nums transition-colors cursor-pointer ${
                                              isActive
                                                ? 'bg-blue-600 border-blue-600 text-white'
                                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                                            }`}
                                          >
                                            {lvl.score}
                                          </button>
                                        );
                                      })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sub-tab: Paste Class Notes -> Marks */}
      {subTab === 'notes' && (
        <ClassNotesPanel
          state={state}
          selectedGrade={selectedGrade}
          onChangeGrade={handleGradeChange}
          onSaveToRubrics={handleSaveFromClassNotes}
          onNotify={onNotify}
        />
      )}

      {/* Sub-tab 2: Student Growth Profile */}
      {subTab === 'profile' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {selectedGrade} Core Values Growth Profile
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Running averages across all Core Values sheets and Lab Submissions graded with the Full 5×4 ICT Core Values rubric.
            </p>
          </div>
          {growthProfile.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No students loaded for {selectedGrade}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4 font-semibold">Student</th>
                    <th className="py-2.5 px-3 text-right">Checks</th>
                    <th className="py-2.5 px-3 text-right">Responsibility (/20)</th>
                    <th className="py-2.5 px-3 text-right">Respect (/20)</th>
                    <th className="py-2.5 px-3 text-right">Holistic (/20)</th>
                    <th className="py-2.5 px-3 text-right">Wisdom (/20)</th>
                    <th className="py-2.5 px-3 text-right">Self-Expr. (/20)</th>
                    <th className="py-2.5 px-4 text-right">Avg /100</th>
                    <th className="py-2.5 px-4 text-right">CV 20%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {growthProfile.map((row) => (
                    <tr key={row.student.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.student.fullName}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                        {row.evalCount}
                      </td>
                      {(
                        ['responsibility', 'respect', 'holistic', 'wisdom', 'selfExpression'] as CoreValuePillarId[]
                      ).map((pk) => (
                        <td
                          key={pk}
                          className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                        >
                          {row.avgPillars[pk] !== null ? row.avgPillars[pk] : '—'}
                        </td>
                      ))}
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.avg100 !== null ? row.avg100 : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                        {row.avgWeighted20 !== null ? `${row.avgWeighted20.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab 3: Printable ICT Rubric Framework */}
      {subTab === 'rubric' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setRubricBandPreview('junior')}
                className={`px-3 py-1 font-medium rounded-md cursor-pointer ${
                  rubricBandPreview === 'junior'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                G2–G5 Junior ICT
              </button>
              <button
                type="button"
                onClick={() => setRubricBandPreview('igcse')}
                className={`px-3 py-1 font-medium rounded-md cursor-pointer ${
                  rubricBandPreview === 'igcse'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                G8–G10 IGCSE ICT
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySummitPrompt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied G2–G5 Prompt
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    Copy G2–G5 Prompt for Summit Trail
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Rubric
              </button>
            </div>
          </div>

          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center gap-4 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-300">1–5 Scale:</span>
            {CV_LEVEL_SCALE.map((l) => (
              <span key={l.score} className="text-slate-600 dark:text-slate-400">
                <strong className="font-mono text-slate-900 dark:text-slate-100">{l.score}</strong>{' '}
                {l.label} ({l.shortDesc})
              </span>
            ))}
          </div>

          <div className="space-y-3">
            {ICT_CORE_VALUES_FRAMEWORKS[rubricBandPreview].map((pillar) => (
              <div
                key={pillar.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {pillar.name}
                  </span>
                  <span className="text-xs font-mono text-slate-500">4 indicators × 5 = 20 pts</span>
                </div>
                <table className="w-full text-left text-xs border-collapse">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pillar.indicators.map((ind) => (
                      <tr key={ind.id}>
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 w-1/3">
                          {ind.ictLabel}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 w-1/3">
                          {ind.evidence}
                        </td>
                        <td className="py-2.5 px-4 text-slate-400 dark:text-slate-500 w-1/3">
                          Maps to: {ind.schoolIndicator}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
