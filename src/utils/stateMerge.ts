import {
  Grade,
  GRADES,
  GraderState,
  NotebookAssessment,
  StudentTaskGrade,
} from '../types/grader';
import { createEmptyState } from '../data/demoData';
import { normalizeText } from './matching';
import { mergeMarksLogRows } from './parsers';

function toTimestamp(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export function hasMeaningfulState(state: Partial<GraderState> | null | undefined): boolean {
  if (!state) return false;
  const rosterCount =
    (state.rosters?.G8?.length || 0) +
    (state.rosters?.G9?.length || 0) +
    (state.rosters?.G10?.length || 0);
  const labGradeCount = Object.values(state.labGrades || {}).reduce(
    (sum, taskMap) => sum + Object.keys(taskMap || {}).length,
    0
  );
  const nbCount = state.notebookAssessments?.length || 0;
  const marksCount = state.marksLogRows?.length || 0;
  const aliasCount = Object.keys(state.aliases || {}).length;
  return rosterCount + labGradeCount + nbCount + marksCount + aliasCount > 0;
}

/**
 * Non-destructive deep merge of two GraderState objects (local browser state + OneDrive file state).
 * Guarantees that connecting OneDrive NEVER wipes out newly entered local grades, notebook checks,
 * lab rubric scores, aliases, or marks history—even if the OneDrive file is older.
 */
export function mergeGraderStates(
  localRaw: Partial<GraderState> | null | undefined,
  cloudRaw: Partial<GraderState> | null | undefined
): GraderState {
  const empty = createEmptyState();
  const local: GraderState = { ...empty, ...(localRaw || {}) };
  const cloud: GraderState = { ...empty, ...(cloudRaw || {}) };

  const localHasData = hasMeaningfulState(localRaw);
  const cloudHasData = hasMeaningfulState(cloudRaw);

  if (!localHasData && cloudHasData) return cloud;
  if (localHasData && !cloudHasData) return local;
  if (!localHasData && !cloudHasData) return empty;

  const localTs = toTimestamp(local.lastUpdatedAt);
  const cloudTs = toTimestamp(cloud.lastUpdatedAt);
  const localIsNewer = localTs >= cloudTs;

  const older = localIsNewer ? cloud : local;
  const newer = localIsNewer ? local : cloud;

  // 1. Per-grade rosters: keep non-empty roster per grade, prefer newer if both exist
  const mergedRosters: GraderState['rosters'] = { G8: [], G9: [], G10: [] };
  const mergedRosterMeta: GraderState['rosterMeta'] = { G8: null, G9: null, G10: null };
  for (const g of GRADES as Grade[]) {
    if (newer.rosters[g]?.length > 0) {
      mergedRosters[g] = newer.rosters[g];
      mergedRosterMeta[g] = newer.rosterMeta[g] || older.rosterMeta[g];
    } else {
      mergedRosters[g] = older.rosters[g] || [];
      mergedRosterMeta[g] = older.rosterMeta[g] || newer.rosterMeta[g];
    }
  }

  // 2. Master Student List
  const masterList = newer.masterList.length > 0 ? newer.masterList : older.masterList;
  const masterListFilename =
    newer.masterList.length > 0
      ? newer.masterListFilename || older.masterListFilename
      : older.masterListFilename || newer.masterListFilename;

  // 3. Aliases (union — newer wins on key collision)
  const aliases = {
    ...(older.aliases || {}),
    ...(newer.aliases || {}),
  };

  // 4. Lab Grades (deep merge per taskFolder and per studentKey — never overwrite a filled score with null!)
  const mergedLabGrades: Record<string, Record<string, StudentTaskGrade>> = {};
  const allTaskFolders = new Set([
    ...Object.keys(older.labGrades || {}),
    ...Object.keys(newer.labGrades || {}),
  ]);

  for (const folder of allTaskFolders) {
    const olderTask = older.labGrades?.[folder] || {};
    const newerTask = newer.labGrades?.[folder] || {};
    const studentKeys = new Set([...Object.keys(olderTask), ...Object.keys(newerTask)]);
    const mergedTask: Record<string, StudentTaskGrade> = {};

    for (const sk of studentKeys) {
      const a = olderTask[sk];
      const b = newerTask[sk];
      if (!a && b) {
        mergedTask[sk] = b;
      } else if (a && !b) {
        mergedTask[sk] = a;
      } else if (a && b) {
        const aHasScore = a.score100 !== null && a.score100 !== undefined;
        const bHasScore = b.score100 !== null && b.score100 !== undefined;
        if (aHasScore && !bHasScore) {
          mergedTask[sk] = {
            ...b,
            score100: a.score100,
            rubric: a.rubric || b.rubric,
            notes: b.notes || a.notes,
            gradedAt: a.gradedAt || b.gradedAt,
          };
        } else if (!aHasScore && bHasScore) {
          mergedTask[sk] = {
            ...a,
            score100: b.score100,
            rubric: b.rubric || a.rubric,
            notes: b.notes || a.notes,
            gradedAt: b.gradedAt || a.gradedAt,
          };
        } else {
          // Both have scores (or both empty): pick whichever grade was edited more recently
          const aTime = toTimestamp(a.gradedAt);
          const bTime = toTimestamp(b.gradedAt);
          if (aTime > bTime) {
            mergedTask[sk] = {
              ...b,
              ...a,
              notes: a.notes || b.notes,
            };
          } else {
            mergedTask[sk] = {
              ...a,
              ...b,
              notes: b.notes || a.notes,
            };
          }
        }
      }
    }

    if (Object.keys(mergedTask).length > 0) {
      mergedLabGrades[folder] = mergedTask;
    }
  }

  // 5. Task Meta (union)
  const taskMeta = {
    ...(older.taskMeta || {}),
    ...(newer.taskMeta || {}),
  };

  // 6. Notebook & Exam Assessments (deep merge by id or grade+taskName — NEVER lose scores!)
  const mergedAssessmentsMap = new Map<string, NotebookAssessment>();
  const signatureToId = new Map<string, string>();

  const makeSig = (a: NotebookAssessment) =>
    `${a.grade}::${normalizeText(a.taskName)}`;

  const ingestAssessment = (item: NotebookAssessment, preferIncoming: boolean) => {
    const sig = makeSig(item);
    const existingId = mergedAssessmentsMap.has(item.id)
      ? item.id
      : signatureToId.get(sig);

    if (!existingId) {
      mergedAssessmentsMap.set(item.id, {
        ...item,
        entries: { ...(item.entries || {}) },
      });
      signatureToId.set(sig, item.id);
      return;
    }

    const existing = mergedAssessmentsMap.get(existingId)!;
    const mergedEntries: NotebookAssessment['entries'] = { ...existing.entries };
    const incomingEntries = item.entries || {};

    for (const [sk, inc] of Object.entries(incomingEntries)) {
      const cur = mergedEntries[sk];
      if (!cur) {
        mergedEntries[sk] = { ...inc };
        continue;
      }
      const curHas = cur.rawScore !== null && cur.rawScore !== undefined;
      const incHas = inc.rawScore !== null && inc.rawScore !== undefined;

      if (incHas && !curHas) {
        mergedEntries[sk] = {
          rawScore: inc.rawScore,
          notes: inc.notes || cur.notes || '',
        };
      } else if (curHas && !incHas) {
        mergedEntries[sk] = {
          rawScore: cur.rawScore,
          notes: cur.notes || inc.notes || '',
        };
      } else if (preferIncoming) {
        mergedEntries[sk] = {
          rawScore: inc.rawScore,
          notes: inc.notes || cur.notes || '',
        };
      }
    }

    mergedAssessmentsMap.set(existingId, {
      ...(preferIncoming ? { ...existing, ...item, id: existingId } : existing),
      entries: mergedEntries,
    });
  };

  for (const a of older.notebookAssessments || []) ingestAssessment(a, false);
  for (const a of newer.notebookAssessments || []) ingestAssessment(a, true);

  // 7. Marks Log Rows (deduplicated union preserving all existing rows, roster-aware)
  const mergedMarks = mergeMarksLogRows(
    newer.marksLogRows || [],
    older.marksLogRows || [],
    {
      updateExisting: false,
      rosters: mergedRosters,
      aliases,
    }
  ).merged;

  // 8. Schoology Exports, Task Overrides, Dismissals (union)
  const schoologyExports = {
    ...(older.schoologyExports || {}),
    ...(newer.schoologyExports || {}),
  };

  const entryTaskOverrides = {
    ...(older.entryTaskOverrides || {}),
    ...(newer.entryTaskOverrides || {}),
  };

  const dismissedUploadIds = {
    ...(older.dismissedUploadIds || {}),
    ...(newer.dismissedUploadIds || {}),
  };

  // 9. Upload Logs (prefer whichever has logs, preferring newer)
  const uploadLogs =
    newer.uploadLogs.length > 0 ? newer.uploadLogs : older.uploadLogs;

  // 10. Optional Junior School rosters (G2–G5) & Core Values 5x4 score sheets (non-destructive merge)
  const juniorRosters: GraderState['juniorRosters'] = {
    ...(older.juniorRosters || {}),
    ...(newer.juniorRosters || {}),
  };

  const cvSheetMap = new Map<string, NonNullable<GraderState['coreValuesSheets']>[number]>();
  for (const s of older.coreValuesSheets || []) {
    cvSheetMap.set(s.id, { ...s, entries: { ...(s.entries || {}) } });
  }
  for (const s of newer.coreValuesSheets || []) {
    const existing = cvSheetMap.get(s.id);
    if (!existing) {
      cvSheetMap.set(s.id, { ...s, entries: { ...(s.entries || {}) } });
    } else {
      const mergedEntries = { ...(existing.entries || {}) };
      for (const [sk, entry] of Object.entries(s.entries || {})) {
        const prev = mergedEntries[sk];
        if (!prev || toTimestamp(entry.updatedAt) >= toTimestamp(prev.updatedAt)) {
          mergedEntries[sk] = entry;
        }
      }
      cvSheetMap.set(s.id, {
        ...existing,
        ...s,
        entries: mergedEntries,
      });
    }
  }

  return {
    version: Math.max(local.version || 1, cloud.version || 1),
    rosters: mergedRosters,
    rosterMeta: mergedRosterMeta,
    masterList,
    masterListFilename,
    aliases,
    uploadLogs,
    labGrades: mergedLabGrades,
    taskMeta,
    notebookAssessments: Array.from(mergedAssessmentsMap.values()),
    marksLogRows: mergedMarks,
    marksLogFilename: newer.marksLogFilename || older.marksLogFilename,
    schoologyExports,
    entryTaskOverrides,
    dismissedUploadIds,
    juniorRosters,
    coreValuesSheets: Array.from(cvSheetMap.values()),
    lastUpdatedAt: new Date().toISOString(),
  };
}
