import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FileText,
  FolderOpen,
  FolderUp,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  AssessmentCategory,
  CoreValueIndicatorScores,
  Grade,
  GRADES,
  GraderState,
  MatchResult,
  PreviewableFile,
  RubricScores,
  SchoologyStudent,
  UploadLogEntry,
} from '../types/grader';
import { DEMO_VIRTUAL_FILES } from '../data/demoData';
import { makeFileLookupKey } from '../utils/fileSystem';
import {
  detectGradeFromString,
  getStudentDisplayName,
  matchRawStudentName,
  normalizeAliasKey,
} from '../utils/matching';
import { ASSESSMENT_CATEGORIES, sumRubric } from '../utils/rubric';
import { FilePreviewPanel } from './FilePreviewPanel';
import { RubricGrader } from './RubricGrader';

interface LabSubmissionsViewProps {
  state: GraderState;
  isDemoMode: boolean;
  connectedFolderName: string | null;
  fileIndex: Map<string, File>;
  onConnectOneDrive: () => void;
  onRefreshOneDrive: () => void;
  onFallbackFilesSelected: (files: FileList) => void;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

interface RosterSubmissionRow {
  student: SchoologyStudent;
  submitted: boolean;
  files: UploadLogEntry[];
  latestTimestamp: string | null;
  matchInfo: MatchResult | null;
}

interface UnmatchedGroup {
  rawName: string;
  entries: UploadLogEntry[];
  suggestion: MatchResult;
}

export const LabSubmissionsView: React.FC<LabSubmissionsViewProps> = ({
  state,
  isDemoMode,
  connectedFolderName,
  fileIndex,
  onConnectOneDrive,
  onRefreshOneDrive,
  onFallbackFilesSelected,
  onUpdateState,
  onNotify,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<Grade>('G10');
  const [selectedTaskFolder, setSelectedTaskFolder] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'submitted' | 'missing'>('all');
  const [gradingMode, setGradingMode] = useState<'quick' | 'rubric'>('quick');
  const [expandedStudentKey, setExpandedStudentKey] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<PreviewableFile | null>(null);
  const [manualAliasSelection, setManualAliasSelection] = useState<Record<string, string>>({});
  const [moveTargetByStudent, setMoveTargetByStudent] = useState<Record<string, string>>({});
  const [bulkMoveTargetByGrade, setBulkMoveTargetByGrade] = useState<Record<string, string>>({});

  const fallbackFolderInputRef = useRef<HTMLInputElement>(null);
  const fallbackCsvInputRef = useRef<HTMLInputElement>(null);
  const scoreInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const allStudents = useMemo(
    () => [...state.rosters.G8, ...state.rosters.G9, ...state.rosters.G10],
    [state.rosters]
  );

  // Order grades in dropdowns so the active grade appears first, followed by the other classes
  const orderedGrades = useMemo<Grade[]>(
    () => [selectedGrade, ...GRADES.filter((g) => g !== selectedGrade)],
    [selectedGrade]
  );

  // Active upload logs excluding dismissed entries, with effectiveTaskFolder from overrides
  const activeUploadLogs = useMemo(() => {
    const overrides = state.entryTaskOverrides || {};
    const dismissed = state.dismissedUploadIds || {};
    return state.uploadLogs
      .filter((e) => !dismissed[e.id])
      .map((e) => ({
        entry: e,
        effectiveTaskFolder: overrides[e.id] || e.taskFolder,
      }));
  }, [state.uploadLogs, state.entryTaskOverrides, state.dismissedUploadIds]);

  // Group upload logs by effective task_folder and detect grade
  const taskFoldersByGrade = useMemo(() => {
    const map: Record<Grade, string[]> = { G8: [], G9: [], G10: [] };
    const seen = new Set<string>();

    for (const { entry, effectiveTaskFolder } of activeUploadLogs) {
      if (seen.has(effectiveTaskFolder)) continue;
      seen.add(effectiveTaskFolder);
      const g =
        state.taskMeta[effectiveTaskFolder]?.grade ||
        detectGradeFromString(effectiveTaskFolder) ||
        entry.detectedGrade ||
        'G10';
      map[g].push(effectiveTaskFolder);
    }
    return map;
  }, [activeUploadLogs, state.taskMeta]);

  const availableTasks = taskFoldersByGrade[selectedGrade];

  // Auto-select first task folder when switching grade or loading new logs
  useEffect(() => {
    if (availableTasks.length > 0 && !availableTasks.includes(selectedTaskFolder)) {
      const first = availableTasks[0];
      setSelectedTaskFolder(first);
      const savedMode = state.taskMeta[first]?.mode;
      if (savedMode) setGradingMode(savedMode);
      setPreviewFile(null);
      setExpandedStudentKey(null);
    } else if (availableTasks.length === 0) {
      setSelectedTaskFolder('');
      setPreviewFile(null);
    }
  }, [availableTasks, selectedTaskFolder, state.taskMeta]);

  const activeTaskMeta = useMemo(() => {
    if (!selectedTaskFolder) return null;
    const existing = state.taskMeta[selectedTaskFolder];
    return (
      existing || {
        taskFolder: selectedTaskFolder,
        grade: selectedGrade,
        displayName: selectedTaskFolder,
        category: 'Core Values' as AssessmentCategory,
        date: new Date().toISOString().slice(0, 10),
        mode: gradingMode,
      }
    );
  }, [selectedTaskFolder, state.taskMeta, selectedGrade, gradingMode]);

  // Match every upload log entry for the selected task folder to students across all grades
  const { submittedRows, missingRows, otherGradeRows, unmatchedGroups, needsConfirmRows } = useMemo(() => {
    const roster = state.rosters[selectedGrade];
    if (!selectedTaskFolder) {
      return {
        submittedRows: [] as RosterSubmissionRow[],
        missingRows: [] as RosterSubmissionRow[],
        otherGradeRows: [] as RosterSubmissionRow[],
        unmatchedGroups: [] as UnmatchedGroup[],
        needsConfirmRows: [] as { rawName: string; entries: UploadLogEntry[]; match: MatchResult }[],
      };
    }

    const taskEntries = activeUploadLogs
      .filter((item) => item.effectiveTaskFolder === selectedTaskFolder)
      .map((item) => item.entry);

    const filesBySameGradeStudent = new Map<string, { entries: UploadLogEntry[]; match: MatchResult }>();
    const filesByOtherGradeStudent = new Map<
      string,
      { student: SchoologyStudent; entries: UploadLogEntry[]; match: MatchResult }
    >();
    const unmatchedMap = new Map<string, UnmatchedGroup>();
    const needsConfirmMap = new Map<
      string,
      { rawName: string; entries: UploadLogEntry[]; match: MatchResult }
    >();

    for (const entry of taskEntries) {
      const match = matchRawStudentName(
        entry.studentRawName,
        allStudents,
        state.aliases,
        selectedGrade
      );

      if (match.student && match.studentKey) {
        if (match.needsConfirmation) {
          const existing = needsConfirmMap.get(entry.studentRawName);
          if (existing) {
            existing.entries.push(entry);
          } else {
            needsConfirmMap.set(entry.studentRawName, {
              rawName: entry.studentRawName,
              entries: [entry],
              match,
            });
          }
        }

        if (match.student.grade === selectedGrade) {
          const existing = filesBySameGradeStudent.get(match.studentKey);
          if (existing) {
            existing.entries.push(entry);
            if (match.confidence > existing.match.confidence) {
              existing.match = match;
            }
          } else {
            filesBySameGradeStudent.set(match.studentKey, { entries: [entry], match });
          }
        } else if (!match.needsConfirmation) {
          // Matched cleanly to a student in ANOTHER grade (wrong folder upload!)
          const existing = filesByOtherGradeStudent.get(match.studentKey);
          if (existing) {
            existing.entries.push(entry);
            if (match.confidence > existing.match.confidence) {
              existing.match = match;
            }
          } else {
            filesByOtherGradeStudent.set(match.studentKey, {
              student: match.student,
              entries: [entry],
              match,
            });
          }
        }
      } else {
        const existing = unmatchedMap.get(entry.studentRawName);
        if (existing) {
          existing.entries.push(entry);
        } else {
          unmatchedMap.set(entry.studentRawName, {
            rawName: entry.studentRawName,
            entries: [entry],
            suggestion: match,
          });
        }
      }
    }

    const submitted: RosterSubmissionRow[] = [];
    const missing: RosterSubmissionRow[] = [];

    for (const student of roster) {
      const bucket = filesBySameGradeStudent.get(student.key);
      if (bucket && bucket.entries.length > 0) {
        const sorted = [...bucket.entries].sort((a, b) =>
          b.timestamp.localeCompare(a.timestamp)
        );
        submitted.push({
          student,
          submitted: true,
          files: sorted,
          latestTimestamp: sorted[0]?.timestamp || null,
          matchInfo: bucket.match,
        });
      } else {
        missing.push({
          student,
          submitted: false,
          files: [],
          latestTimestamp: null,
          matchInfo: null,
        });
      }
    }

    const otherGrade: RosterSubmissionRow[] = Array.from(filesByOtherGradeStudent.values()).map(
      ({ student, entries, match }) => {
        const sorted = [...entries].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        return {
          student,
          submitted: true,
          files: sorted,
          latestTimestamp: sorted[0]?.timestamp || null,
          matchInfo: match,
        };
      }
    );

    return {
      submittedRows: submitted,
      missingRows: missing,
      otherGradeRows: otherGrade,
      unmatchedGroups: Array.from(unmatchedMap.values()),
      needsConfirmRows: Array.from(needsConfirmMap.values()),
    };
  }, [state.rosters, activeUploadLogs, state.aliases, allStudents, selectedGrade, selectedTaskFolder]);

  const displayedRows = useMemo(() => {
    if (statusFilter === 'submitted') return submittedRows;
    if (statusFilter === 'missing') return missingRows;
    return [...submittedRows, ...missingRows];
  }, [statusFilter, submittedRows, missingRows]);

  const currentTaskGrades = useMemo(
    () => (selectedTaskFolder ? state.labGrades[selectedTaskFolder] || {} : {}),
    [state.labGrades, selectedTaskFolder]
  );

  const ensureTaskMeta = (prev: GraderState, overrides?: Partial<{ displayName: string; category: AssessmentCategory; date: string; mode: 'quick' | 'rubric' }>) => {
    const existing = prev.taskMeta[selectedTaskFolder] || {
      taskFolder: selectedTaskFolder,
      grade: selectedGrade,
      displayName: selectedTaskFolder,
      category: 'Core Values' as AssessmentCategory,
      date: new Date().toISOString().slice(0, 10),
      mode: gradingMode,
    };
    return {
      ...prev.taskMeta,
      [selectedTaskFolder]: {
        ...existing,
        ...overrides,
      },
    };
  };

  const setStudentQuickScore = (studentKey: string, score100: number | null) => {
    if (!selectedTaskFolder) return;
    onUpdateState((prev) => {
      const taskGrades = { ...(prev.labGrades[selectedTaskFolder] || {}) };
      const existing = taskGrades[studentKey] || { score100: null };
      taskGrades[studentKey] = {
        ...existing,
        score100,
        gradedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        taskMeta: ensureTaskMeta(prev),
        labGrades: {
          ...prev.labGrades,
          [selectedTaskFolder]: taskGrades,
        },
      };
    });
  };

  const setStudentRubric = (studentKey: string, rubric: RubricScores, score100: number) => {
    if (!selectedTaskFolder) return;
    onUpdateState((prev) => {
      const taskGrades = { ...(prev.labGrades[selectedTaskFolder] || {}) };
      const existing = taskGrades[studentKey] || { score100: null };
      taskGrades[studentKey] = {
        ...existing,
        rubric,
        score100,
        gradedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        taskMeta: ensureTaskMeta(prev, { mode: 'rubric' }),
        labGrades: {
          ...prev.labGrades,
          [selectedTaskFolder]: taskGrades,
        },
      };
    });
  };

  const setStudentCvIndicators = (
    studentKey: string,
    cvIndicators: CoreValueIndicatorScores,
    score100: number
  ) => {
    if (!selectedTaskFolder) return;
    onUpdateState((prev) => {
      const taskGrades = { ...(prev.labGrades[selectedTaskFolder] || {}) };
      const existing = taskGrades[studentKey] || { score100: null };
      taskGrades[studentKey] = {
        ...existing,
        cvIndicators,
        score100: score100 > 0 ? score100 : null,
        gradedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        taskMeta: ensureTaskMeta(prev, { mode: 'rubric' }),
        labGrades: {
          ...prev.labGrades,
          [selectedTaskFolder]: taskGrades,
        },
      };
    });
  };

  const setStudentNotes = (studentKey: string, notes: string) => {
    if (!selectedTaskFolder) return;
    onUpdateState((prev) => {
      const taskGrades = { ...(prev.labGrades[selectedTaskFolder] || {}) };
      const existing = taskGrades[studentKey] || { score100: null };
      taskGrades[studentKey] = {
        ...existing,
        notes,
      };
      return {
        ...prev,
        taskMeta: ensureTaskMeta(prev),
        labGrades: {
          ...prev.labGrades,
          [selectedTaskFolder]: taskGrades,
        },
      };
    });
  };

  const handleBulkSet = (target: 'submitted' | 'missing', value: number) => {
    if (!selectedTaskFolder) return;
    const targetRows = target === 'submitted' ? submittedRows : missingRows;
    if (targetRows.length === 0) return;

    onUpdateState((prev) => {
      const taskGrades = { ...(prev.labGrades[selectedTaskFolder] || {}) };
      for (const row of targetRows) {
        const existing = taskGrades[row.student.key] || { score100: null };
        taskGrades[row.student.key] = {
          ...existing,
          score100: value,
          gradedAt: new Date().toISOString(),
        };
      }
      return {
        ...prev,
        taskMeta: ensureTaskMeta(prev),
        labGrades: {
          ...prev.labGrades,
          [selectedTaskFolder]: taskGrades,
        },
      };
    });

    onNotify(
      `Set ${targetRows.length} ${target} student${targetRows.length === 1 ? '' : 's'} to ${value}/100.`,
      'success'
    );
  };

  const handleConfirmAlias = (rawName: string, studentKey: string) => {
    const normKey = normalizeAliasKey(rawName);
    const student = allStudents.find((s) => s.key === studentKey);
    onUpdateState((prev) => ({
      ...prev,
      aliases: {
        ...prev.aliases,
        [normKey]: studentKey,
      },
    }));
    onNotify(
      `Saved alias "${rawName}" → ${student ? `${student.fullName} (${student.grade})` : studentKey}.`,
      'success'
    );
  };

  const handleMoveEntriesToTask = (
    entryIds: string[],
    targetTaskFolder: string,
    summaryLabel: string
  ) => {
    if (!targetTaskFolder || entryIds.length === 0) return;
    onUpdateState((prev) => {
      const nextOverrides = { ...(prev.entryTaskOverrides || {}) };
      for (const id of entryIds) {
        nextOverrides[id] = targetTaskFolder;
      }
      return {
        ...prev,
        entryTaskOverrides: nextOverrides,
      };
    });
    onNotify(`Moved ${summaryLabel} to "${targetTaskFolder}".`, 'success');
  };

  const handleDismissEntries = (entryIds: string[], summaryLabel: string) => {
    if (entryIds.length === 0) return;
    onUpdateState((prev) => {
      const nextDismissed = { ...(prev.dismissedUploadIds || {}) };
      for (const id of entryIds) {
        nextDismissed[id] = true;
      }
      return {
        ...prev,
        dismissedUploadIds: nextDismissed,
      };
    });
    onNotify(`Dismissed ${summaryLabel} from this task folder.`, 'info');
  };

  const handleOpenPreview = (entry: UploadLogEntry, studentDisplayName: string) => {
    const exactFile =
      fileIndex.get(makeFileLookupKey(entry.taskFolder, entry.filename)) ||
      fileIndex.get(entry.filename.toLowerCase());

    const demoContent =
      !exactFile && isDemoMode ? DEMO_VIRTUAL_FILES[entry.filename] : undefined;

    setPreviewFile({
      filename: entry.filename,
      taskFolder: entry.taskFolder,
      studentName: studentDisplayName,
      timestamp: entry.timestamp,
      sizeBytes: entry.fileSizeBytes,
      file: exactFile,
      demoContent,
    });
  };

  const handleScoreKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIndex: number) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextRow = displayedRows[rowIndex + 1];
      if (nextRow) {
        scoreInputRefs.current[nextRow.student.key]?.focus();
        scoreInputRefs.current[nextRow.student.key]?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevRow = displayedRows[rowIndex - 1];
      if (prevRow) {
        scoreInputRefs.current[prevRow.student.key]?.focus();
        scoreInputRefs.current[prevRow.student.key]?.select();
      }
    }
  };

  const renderMatchLabel = (match: MatchResult | null) => {
    if (!match) return null;
    if (match.method === 'structured_tag') {
      return (
        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
          Lab Tag · 100%
        </span>
      );
    }
    if (match.method === 'direct_id') {
      return (
        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
          Direct ID · 100%
        </span>
      );
    }
    if (match.method === 'alias') {
      return (
        <span className="text-[11px] text-blue-700 dark:text-blue-400 font-medium">
          Alias Memory · 100%
        </span>
      );
    }
    if (match.method === 'exact_name') {
      return (
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Auto-matched · 98%
        </span>
      );
    }
    return (
      <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
        Fuzzy match · {match.confidence}%
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Folder Connection & Grade / Task Selection Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onConnectOneDrive}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-4 h-4" />
              {connectedFolderName
                ? `Connected: ${connectedFolderName}`
                : 'Connect Local / OneDrive Folder'}
            </button>

            {connectedFolderName && (
              <button
                type="button"
                onClick={onRefreshOneDrive}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Re-read Log
              </button>
            )}

            {/* Fallback folder picker for browsers/iframes blocking showDirectoryPicker */}
            <input
              ref={fallbackFolderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onFallbackFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fallbackFolderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Fallback folder upload if browser blocks File System Access API"
            >
              <FolderUp className="w-3.5 h-3.5" />
              Fallback Folder Upload
            </button>

            <input
              ref={fallbackCsvInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) onFallbackFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fallbackCsvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Load uploads_log.csv
            </button>
          </div>

          {/* Grading Mode Toggle */}
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setGradingMode('quick');
                setExpandedStudentKey(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                gradingMode === 'quick'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              Quick / Bulk Mode
            </button>
            <button
              type="button"
              onClick={() => setGradingMode('rubric')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                gradingMode === 'rubric'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              ICT Core Values Rubric
            </button>
          </div>
        </div>

        {/* Grade & Task Folder Row */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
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
                {g} ({taskFoldersByGrade[g].length})
              </button>
            ))}
          </div>

          <select
            value={selectedTaskFolder}
            onChange={(e) => {
              setSelectedTaskFolder(e.target.value);
              setPreviewFile(null);
              setExpandedStudentKey(null);
            }}
            className="flex-1 min-w-[220px] max-w-md px-3 py-1.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            {availableTasks.length === 0 ? (
              <option value="">No task folders found for {selectedGrade}</option>
            ) : (
              availableTasks.map((folder) => (
                <option key={folder} value={folder}>
                  {folder}
                </option>
              ))
            )}
          </select>

          {activeTaskMeta && (
            <>
              <select
                value={activeTaskMeta.category}
                onChange={(e) =>
                  onUpdateState((prev) => ({
                    ...prev,
                    taskMeta: ensureTaskMeta(prev, {
                      category: e.target.value as AssessmentCategory,
                    }),
                  }))
                }
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                title="Assessment category for Marks Log"
              >
                {ASSESSMENT_CATEGORIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={activeTaskMeta.date}
                onChange={(e) =>
                  onUpdateState((prev) => ({
                    ...prev,
                    taskMeta: ensureTaskMeta(prev, { date: e.target.value }),
                  }))
                }
                className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
              />
            </>
          )}
        </div>
      </div>

      {/* Fuzzy / Unmatched Alias Confirmation Banner (supports assigning across ALL grades G8/G9/G10) */}
      {(unmatchedGroups.length > 0 || needsConfirmRows.length > 0) && (
        <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Name Mapping Review ({unmatchedGroups.length + needsConfirmRows.length}) — Assign to any grade (G8 / G9 / G10) once to save permanently
            </span>
          </div>

          <div className="space-y-2">
            {needsConfirmRows.map(({ rawName, entries, match }) => {
              const pickedKey =
                manualAliasSelection[rawName] !== undefined
                  ? manualAliasSelection[rawName]
                  : match.studentKey || '';
              return (
                <div
                  key={rawName}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-900/60"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      &ldquo;{rawName}&rdquo;
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {entries.length} file{entries.length === 1 ? '' : 's'} ({entries[0]?.filename})
                    </span>
                    {match.student && (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        · Suggested: {match.student.fullName} ({match.student.grade}, {match.confidence}%)
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={pickedKey}
                      onChange={(e) =>
                        setManualAliasSelection((prev) => ({
                          ...prev,
                          [rawName]: e.target.value,
                        }))
                      }
                      className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[260px]"
                    >
                      <option value="">Assign to any student (G8 / G9 / G10)...</option>
                      {orderedGrades.map((g) => (
                        <optgroup key={g} label={`Grade ${g.slice(1)}${g === selectedGrade ? ' (Current)' : ''}`}>
                          {state.rosters[g].map((s) => (
                            <option key={s.key} value={s.key}>
                              [{g}] {getStudentDisplayName(s)} ({s.uniqueUserId || s.username})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!pickedKey}
                      onClick={() => handleConfirmAlias(rawName, pickedKey)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Check className="w-3 h-3" />
                      Confirm &amp; Save Alias
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDismissEntries(
                          entries.map((e) => e.id),
                          `"${rawName}"`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
                      title="Dismiss this entry from this folder"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {unmatchedGroups.map((group) => {
              const pickedKey =
                manualAliasSelection[group.rawName] !== undefined
                  ? manualAliasSelection[group.rawName]
                  : group.suggestion.studentKey || '';
              return (
                <div
                  key={group.rawName}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-900/60"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      &ldquo;{group.rawName}&rdquo;
                    </span>
                    <span className="ml-2 text-slate-500 dark:text-slate-400">
                      {group.entries.length} file{group.entries.length === 1 ? '' : 's'} ({group.entries[0]?.filename})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={pickedKey}
                      onChange={(e) =>
                        setManualAliasSelection((prev) => ({
                          ...prev,
                          [group.rawName]: e.target.value,
                        }))
                      }
                      className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[260px]"
                    >
                      <option value="">Assign to any student (G8 / G9 / G10)...</option>
                      {orderedGrades.map((g) => (
                        <optgroup key={g} label={`Grade ${g.slice(1)}${g === selectedGrade ? ' (Current)' : ''}`}>
                          {state.rosters[g].map((s) => (
                            <option key={s.key} value={s.key}>
                              [{g}] {getStudentDisplayName(s)} ({s.uniqueUserId || s.username})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!pickedKey}
                      onClick={() => handleConfirmAlias(group.rawName, pickedKey)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Save Alias
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDismissEntries(
                          group.entries.map((e) => e.id),
                          `"${group.rawName}"`
                        )
                      }
                      className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
                      title="Dismiss this entry from this folder"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Streamlined Cross-Grade / Wrong-Folder Submissions Panel */}
      {otherGradeRows.length > 0 && (
        <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-900 dark:text-blue-300">
              <ArrowRightLeft className="w-4 h-4 shrink-0" />
              <span>
                Other-Grade Submissions in This Folder ({otherGradeRows.length}) — Move to their real class task or dismiss
              </span>
            </div>

            {/* Bulk Move Controls grouped by the students' real grade */}
            <div className="flex flex-wrap items-center gap-2">
              {GRADES.filter((g) => g !== selectedGrade).map((otherGrade) => {
                const rowsForGrade = otherGradeRows.filter((r) => r.student.grade === otherGrade);
                if (rowsForGrade.length < 2) return null;
                const destTasks = taskFoldersByGrade[otherGrade];
                const chosenBulkTarget =
                  bulkMoveTargetByGrade[otherGrade] || destTasks[0] || '';
                const allEntryIds = rowsForGrade.flatMap((r) => r.files.map((f) => f.id));
                return (
                  <div key={otherGrade} className="flex items-center gap-1.5">
                    <select
                      value={chosenBulkTarget}
                      onChange={(e) =>
                        setBulkMoveTargetByGrade((prev) => ({
                          ...prev,
                          [otherGrade]: e.target.value,
                        }))
                      }
                      className="px-2 py-1 text-xs rounded-md border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 max-w-[210px]"
                    >
                      {destTasks.length === 0 ? (
                        <option value="">No {otherGrade} tasks yet</option>
                      ) : (
                        destTasks.map((tf) => (
                          <option key={tf} value={tf}>
                            {tf}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={!chosenBulkTarget}
                      onClick={() =>
                        handleMoveEntriesToTask(
                          allEntryIds,
                          chosenBulkTarget,
                          `all ${rowsForGrade.length} ${otherGrade} students`
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Move all {rowsForGrade.length} {otherGrade}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            {otherGradeRows.map((row) => {
              const destTasks = taskFoldersByGrade[row.student.grade];
              const targetTask =
                moveTargetByStudent[row.student.key] || destTasks[0] || '';
              return (
                <div
                  key={row.student.key}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-blue-200/80 dark:border-blue-900/60"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {row.student.fullName}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-blue-700 dark:text-blue-400">
                        Real class: {row.student.grade}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      {renderMatchLabel(row.matchInfo)}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {row.files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            handleOpenPreview(f, `${row.student.fullName} (${row.student.grade})`)
                          }
                          className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <FileText className="w-3 h-3 shrink-0" />
                          {f.filename}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      value={targetTask}
                      onChange={(e) =>
                        setMoveTargetByStudent((prev) => ({
                          ...prev,
                          [row.student.key]: e.target.value,
                        }))
                      }
                      className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[220px]"
                    >
                      {destTasks.length === 0 ? (
                        <option value="">No {row.student.grade} tasks found</option>
                      ) : (
                        destTasks.map((tf) => (
                          <option key={tf} value={tf}>
                            Move to: {tf}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={!targetTask}
                      onClick={() =>
                        handleMoveEntriesToTask(
                          row.files.map((f) => f.id),
                          targetTask,
                          row.student.fullName
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Move to {row.student.grade}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDismissEntries(
                          row.files.map((f) => f.id),
                          row.student.fullName
                        )
                      }
                      className="px-2 py-1 text-xs font-medium rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                      title="Dismiss accidental wrong-folder upload"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split Workspace: Roster Grading Table + Optional Inline Side-Panel File Preview */}
      <div
        className={`grid gap-5 items-start ${
          previewFile ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
        }`}
      >
        <div
          className={`border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden ${
            previewFile ? 'xl:col-span-7' : ''
          }`}
        >
          {/* Bulk Actions & Status Filter Bar */}
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-950/40">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All ({submittedRows.length + missingRows.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('submitted')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  statusFilter === 'submitted'
                    ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Submitted ({submittedRows.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('missing')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  statusFilter === 'missing'
                    ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Missing ({missingRows.length})
              </button>
            </div>

            {selectedTaskFolder && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleBulkSet('submitted', 100)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  All Submitted = 100
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkSet('submitted', 85)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  All Submitted = 85
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkSet('missing', 0)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 hover:border-red-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  All Missing = 0
                </button>
              </div>
            )}
          </div>

          {!selectedTaskFolder || state.rosters[selectedGrade].length === 0 ? (
            <div className="py-16 px-6 text-center">
              <Sparkles className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {state.rosters[selectedGrade].length === 0
                  ? `Import a Grade ${selectedGrade.slice(1)} Schoology Roster first`
                  : 'Connect your Submissions folder or load uploads_log.csv'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Once connected, tasks auto-group by folder and split cleanly into Submitted vs Missing.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {displayedRows.map((row, idx) => {
                const gradeObj = currentTaskGrades[row.student.key];
                const scoreVal = gradeObj?.score100;
                const rubricSum = gradeObj?.rubric ? sumRubric(gradeObj.rubric) : null;
                const isExpanded =
                  gradingMode === 'rubric' && expandedStudentKey === row.student.key;

                return (
                  <div
                    key={row.student.key}
                    className={`transition-colors ${
                      row.submitted
                        ? 'bg-white dark:bg-slate-900'
                        : 'bg-slate-50/50 dark:bg-slate-950/30'
                    }`}
                  >
                    <div className="px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      {/* Left: Student Info + Status + Uploaded Files */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {gradingMode === 'rubric' && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedStudentKey((prev) =>
                                  prev === row.student.key ? null : row.student.key
                                )
                              }
                              className="p-0.5 -ml-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              aria-label="Toggle rubric"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              if (gradingMode === 'rubric') {
                                setExpandedStudentKey((prev) =>
                                  prev === row.student.key ? null : row.student.key
                                );
                              }
                            }}
                            className={`text-sm font-semibold text-left ${
                              row.submitted
                                ? 'text-slate-900 dark:text-slate-100'
                                : 'text-slate-500 dark:text-slate-400'
                            } ${gradingMode === 'rubric' ? 'cursor-pointer hover:text-blue-600 dark:hover:text-blue-400' : ''}`}
                          >
                            {row.student.fullName}
                          </button>

                          {row.student.missingUniqueId && (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400"
                              title="Blank Unique User ID in Schoology — will appear in Manual Entry Checklist"
                            >
                              <AlertTriangle className="w-3 h-3" />
                              No Unique ID
                            </span>
                          )}

                          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                            ·
                          </span>

                          {row.submitted ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Submitted ({row.files.length})
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                              Missing
                            </span>
                          )}

                          {row.matchInfo && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                              {renderMatchLabel(row.matchInfo)}
                            </>
                          )}
                        </div>

                        {/* File click links & timestamp */}
                        {row.submitted && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {row.files.map((f) => {
                              const isPreviewing =
                                previewFile?.filename === f.filename &&
                                previewFile?.timestamp === f.timestamp;
                              return (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() =>
                                    handleOpenPreview(f, row.student.fullName)
                                  }
                                  className={`inline-flex items-center gap-1.5 text-xs font-mono transition-colors cursor-pointer ${
                                    isPreviewing
                                      ? 'text-blue-700 dark:text-blue-400 font-semibold underline'
                                      : 'text-blue-600 dark:text-blue-400 hover:underline'
                                  }`}
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  {f.filename}
                                </button>
                              );
                            })}
                            {row.latestTimestamp && (
                              <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                                {row.latestTimestamp}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right: Inline Score Input or Rubric Trigger */}
                      <div className="flex items-center gap-2 shrink-0">
                        {gradingMode === 'rubric' && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedStudentKey((prev) =>
                                prev === row.student.key ? null : row.student.key
                              )
                            }
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                              isExpanded
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                            }`}
                          >
                            {rubricSum !== null && rubricSum > 0
                              ? `Rubric ${rubricSum}/16`
                              : 'Grade Rubric'}
                          </button>
                        )}

                        <div className="flex items-center gap-1">
                          <input
                            ref={(el) => {
                              scoreInputRefs.current[row.student.key] = el;
                            }}
                            type="number"
                            min={0}
                            max={100}
                            value={scoreVal === null || scoreVal === undefined ? '' : scoreVal}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setStudentQuickScore(row.student.key, null);
                              } else {
                                const num = Math.max(0, Math.min(100, Number(raw)));
                                if (!Number.isNaN(num)) {
                                  setStudentQuickScore(row.student.key, num);
                                }
                              }
                            }}
                            onKeyDown={(e) => handleScoreKeyDown(e, idx)}
                            placeholder="—"
                            aria-label={`Score out of 100 for ${row.student.fullName}`}
                            className="w-16 px-2 py-1.5 text-sm font-mono font-semibold text-right tabular-nums rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                          />
                          <span className="text-xs font-mono text-slate-400">/100</span>
                        </div>
                      </div>
                    </div>

                    {/* Inline ICT Core Values Rubric Drawer (Quick /16 or Full 5x4 CV /100) */}
                    {isExpanded && (
                      <RubricGrader
                        studentName={row.student.fullName}
                        band="igcse"
                        rubric={gradeObj?.rubric}
                        cvIndicators={gradeObj?.cvIndicators}
                        notes={gradeObj?.notes}
                        onChangeRubric={(rubric, score100) =>
                          setStudentRubric(row.student.key, rubric, score100)
                        }
                        onChangeCvIndicators={(indicators, score100) =>
                          setStudentCvIndicators(row.student.key, indicators, score100)
                        }
                        onChangeNotes={(notes) => setStudentNotes(row.student.key, notes)}
                        onNextStudent={
                          idx + 1 < displayedRows.length
                            ? () => setExpandedStudentKey(displayedRows[idx + 1].student.key)
                            : undefined
                        }
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Side-Panel File Preview */}
        {previewFile && (
          <div className="xl:col-span-5 xl:sticky xl:top-4">
            <FilePreviewPanel
              file={previewFile}
              onClose={() => setPreviewFile(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
};
