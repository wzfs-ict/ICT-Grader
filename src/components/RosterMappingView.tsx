import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { Grade, GRADES, GraderState, SchoologyStudent } from '../types/grader';
import {
  crossMapMasterList,
  getStudentDisplayName,
  normalizeAliasKey,
} from '../utils/matching';
import {
  parseMasterStudentListFile,
  parseSchoologyCsv,
  triggerTextDownload,
} from '../utils/parsers';

interface RosterMappingViewProps {
  state: GraderState;
  onUpdateState: (updater: (prev: GraderState) => GraderState) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

export const RosterMappingView: React.FC<RosterMappingViewProps> = ({
  state,
  onUpdateState,
  onNotify,
}) => {
  const [selectedGrade, setSelectedGrade] = useState<Grade>('G10');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMissingId, setOnlyMissingId] = useState(false);

  // Manual alias creator state
  const [newAliasRaw, setNewAliasRaw] = useState('');
  const [newAliasStudentKey, setNewAliasStudentKey] = useState('');

  const masterInputRef = useRef<HTMLInputElement>(null);
  const aliasRestoreRef = useRef<HTMLInputElement>(null);

  const allStudents = useMemo(
    () => [...state.rosters.G8, ...state.rosters.G9, ...state.rosters.G10],
    [state.rosters]
  );

  const studentByKey = useMemo(() => {
    const map = new Map<string, SchoologyStudent>();
    for (const s of allStudents) map.set(s.key, s);
    return map;
  }, [allStudents]);

  const missingIdCounts = useMemo(() => {
    return {
      G8: state.rosters.G8.filter((s) => s.missingUniqueId).length,
      G9: state.rosters.G9.filter((s) => s.missingUniqueId).length,
      G10: state.rosters.G10.filter((s) => s.missingUniqueId).length,
    };
  }, [state.rosters]);

  const totalMissingIds = missingIdCounts.G8 + missingIdCounts.G9 + missingIdCounts.G10;

  const handleSchoologyUpload = async (grade: Grade, file: File) => {
    try {
      const text = await file.text();
      const { students, assignmentColumns } = parseSchoologyCsv(text, grade);
      if (students.length === 0) {
        onNotify(`No student rows found in ${file.name}. Verify Schoology CSV columns.`, 'warning');
        return;
      }

      onUpdateState((prev) => {
        const nextRosters = { ...prev.rosters, [grade]: students };
        const crossMapped = prev.masterList.length
          ? crossMapMasterList(nextRosters, prev.masterList).rosters
          : nextRosters;

        return {
          ...prev,
          rosters: crossMapped,
          rosterMeta: {
            ...prev.rosterMeta,
            [grade]: {
              filename: file.name,
              importedAt: new Date().toISOString(),
              assignmentColumns,
            },
          },
        };
      });

      const missing = students.filter((s) => s.missingUniqueId).length;
      setSelectedGrade(grade);
      onNotify(
        `Imported ${students.length} ${grade} students from ${file.name}${
          missing > 0 ? ` (${missing} missing Unique User ID)` : ''
        }.`,
        missing > 0 ? 'warning' : 'success'
      );
    } catch {
      onNotify(`Could not parse ${file.name}. Ensure it is a valid Schoology CSV.`, 'warning');
    }
  };

  const handleMasterListUpload = async (file: File) => {
    try {
      const masterRows = await parseMasterStudentListFile(file);
      if (masterRows.length === 0) {
        onNotify(`No student rows detected in ${file.name}.`, 'warning');
        return;
      }
      let matchedTotal = 0;
      onUpdateState((prev) => {
        const { rosters, matchedCount } = crossMapMasterList(prev.rosters, masterRows);
        matchedTotal = matchedCount;
        return {
          ...prev,
          rosters,
          masterList: masterRows,
          masterListFilename: file.name,
        };
      });
      onNotify(
        `Loaded ${masterRows.length} Master Student rows and cross-mapped ${matchedTotal} Schoology records.`,
        'success'
      );
    } catch {
      onNotify(`Failed to parse Master Student List (${file.name}).`, 'warning');
    }
  };

  const handleAddAlias = (e: React.FormEvent) => {
    e.preventDefault();
    const key = normalizeAliasKey(newAliasRaw);
    if (!key || !newAliasStudentKey) return;
    onUpdateState((prev) => ({
      ...prev,
      aliases: {
        ...prev.aliases,
        [key]: newAliasStudentKey,
      },
    }));
    setNewAliasRaw('');
    onNotify(`Saved alias "${newAliasRaw.trim()}" to Alias Memory.`, 'success');
  };

  const handleDeleteAlias = (aliasKey: string) => {
    onUpdateState((prev) => {
      const next = { ...prev.aliases };
      delete next[aliasKey];
      return { ...prev, aliases: next };
    });
  };

  const handleBackupAliases = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      aliases: state.aliases,
    };
    triggerTextDownload(
      JSON.stringify(payload, null, 2),
      `WZFS_Alias_Memory_${new Date().toISOString().slice(0, 10)}.json`,
      'application/json'
    );
    onNotify('Downloaded Alias Memory JSON backup.', 'success');
  };

  const handleRestoreAliases = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      const incoming = parsed.aliases && typeof parsed.aliases === 'object' ? parsed.aliases : parsed;
      if (!incoming || typeof incoming !== 'object') {
        onNotify('Invalid JSON alias backup file.', 'warning');
        return;
      }
      const count = Object.keys(incoming).length;
      onUpdateState((prev) => ({
        ...prev,
        aliases: {
          ...prev.aliases,
          ...incoming,
        },
      }));
      onNotify(`Restored ${count} saved name aliases from ${file.name}.`, 'success');
    } catch {
      onNotify('Could not read alias backup JSON.', 'warning');
    }
  };

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.rosters[selectedGrade].filter((s) => {
      if (onlyMissingId && !s.missingUniqueId) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.uniqueUserId.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        (s.calledName || '').toLowerCase().includes(q) ||
        (s.newId || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
      );
    });
  }, [state.rosters, selectedGrade, searchQuery, onlyMissingId]);

  const aliasEntries = useMemo(() => Object.entries(state.aliases), [state.aliases]);

  return (
    <div className="space-y-8">
      {/* Section 1: Per-Grade Schoology Roster Slots (G8, G9, G10) */}
      <section>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Per-Grade Schoology Gradebook Rosters
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Import each grade&apos;s Schoology Gradebook Export CSV separately. Supports instant matching for{' '}
              <code className="text-xs font-mono text-slate-800 dark:text-slate-200">
                Student_ID - CalledName (Grade)
              </code>{' '}
              and raw Unique IDs for future students.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={masterInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleMasterListUpload(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => masterInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-slate-500" />
              {state.masterList.length > 0
                ? `Update Master List (${state.masterList.length})`
                : 'Import Master Student List'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {GRADES.map((grade) => {
            const roster = state.rosters[grade];
            const meta = state.rosterMeta[grade];
            const missingCount = missingIdCounts[grade];
            const isSelected = selectedGrade === grade;

            return (
              <div
                key={grade}
                onClick={() => setSelectedGrade(grade)}
                className={`p-4 rounded-xl border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-white dark:bg-slate-900 border-blue-600 dark:border-blue-500'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Grade {grade.slice(1)}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {roster.length} students
                  </span>
                </div>

                <div className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
                  {meta ? meta.filename : 'No Schoology CSV imported yet'}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {missingCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {missingCount} missing Unique ID
                    </span>
                  ) : roster.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      All Unique IDs present
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400 dark:text-slate-500">
                      Ready for CSV
                    </span>
                  )}

                  <label
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import CSV
                    <input
                      type="file"
                      accept=".csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleSchoologyUpload(grade, f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        {state.masterListFilename && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>Master Student List linked: {state.masterListFilename}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{state.masterList.length} records cross-mapped</span>
            {totalMissingIds > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {totalMissingIds} Schoology student{totalMissingIds === 1 ? '' : 's'} missing Unique User ID (flagged for Manual Entry Checklist)
                </span>
              </>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Grade Roster Table */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {GRADES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSelectedGrade(g)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedGrade === g
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {g} ({state.rosters[g].length})
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOnlyMissingId((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                onlyMissingId
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Missing Unique ID ({missingIdCounts[selectedGrade]})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter name, ID, username..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {state.rosters[selectedGrade].length === 0
                ? `No ${selectedGrade} students imported yet`
                : 'No students match the current filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Use &ldquo;Import CSV&rdquo; on the Grade {selectedGrade.slice(1)} slot above or toggle Demo Data.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                  <th className="py-2.5 px-4">Schoology Name</th>
                  <th className="py-2.5 px-4">CalledName</th>
                  <th className="py-2.5 px-4">Unique User ID</th>
                  <th className="py-2.5 px-4">Master New ID</th>
                  <th className="py-2.5 px-4">Username / Email</th>
                  <th className="py-2.5 px-4">Schoology Import Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filteredStudents.map((student) => (
                  <tr
                    key={student.key}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {student.fullName}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      {student.calledName || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                      {student.missingUniqueId ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Blank (Missing)
                        </span>
                      ) : (
                        <span className="text-slate-800 dark:text-slate-200">
                          {student.uniqueUserId}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                      {student.newId || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-mono">{student.username || '—'}</span>
                      {student.email && (
                        <>
                          <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>
                          <span>{student.email}</span>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      {student.missingUniqueId ? (
                        <span className="text-amber-700 dark:text-amber-400 font-medium">
                          Manual Entry Checklist
                        </span>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                          CSV Import Ready
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 3: Alias Memory & JSON Backup / Restore */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Confirmed Name Alias Memory
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Saved automatically to localStorage and OneDrive <code className="font-mono">GraderData/grader_state.json</code>. Resolve unusual student spellings once.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBackupAliases}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Backup JSON
            </button>
            <input
              ref={aliasRestoreRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRestoreAliases(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => aliasRestoreRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Restore JSON
            </button>
          </div>
        </div>

        {/* Add Alias Inline Form */}
        <form
          onSubmit={handleAddAlias}
          className="p-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3"
        >
          <input
            type="text"
            value={newAliasRaw}
            onChange={(e) => setNewAliasRaw(e.target.value)}
            placeholder='Raw upload name (e.g. "Zhiyuan Gemma 10")'
            className="flex-1 min-w-[220px] px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <select
            value={newAliasStudentKey}
            onChange={(e) => setNewAliasStudentKey(e.target.value)}
            className="flex-1 min-w-[220px] px-3 py-1.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="">Map to roster student...</option>
            {GRADES.map((g) => (
              <optgroup key={g} label={`Grade ${g.slice(1)}`}>
                {state.rosters[g].map((s) => (
                  <option key={s.key} value={s.key}>
                    {getStudentDisplayName(s)} ({s.uniqueUserId || s.username})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="submit"
            disabled={!newAliasRaw.trim() || !newAliasStudentKey}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Save Alias
          </button>
        </form>

        {aliasEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No custom aliases saved yet. Aliases confirmed in Lab Submissions will appear here automatically.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {aliasEntries.map(([rawKey, targetKey]) => {
              const student = studentByKey.get(targetKey);
              return (
                <div
                  key={rawKey}
                  className="px-4 py-2.5 flex items-center justify-between gap-4 text-sm hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      &ldquo;{rawKey}&rdquo;
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                      <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      {student
                        ? `${student.fullName} (${student.grade})`
                        : targetKey}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteAlias(rawKey)}
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md transition-colors cursor-pointer"
                    title="Remove alias"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
