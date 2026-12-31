import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderCheck,
  FolderOpen,
  HeartHandshake,
  History,
  Inbox,
  LayoutGrid,
  Moon,
  Save,
  Sun,
  Users,
} from 'lucide-react';
import { CoreValuesView } from './components/CoreValuesView';
import { ExportSyncView } from './components/ExportSyncView';
import { DEFAULT_HUB_LINKS, IctHubView } from './components/IctHubView';
import { LabSubmissionsView } from './components/LabSubmissionsView';
import { MarksHistoryView } from './components/MarksHistoryView';
import { NotebookExamsView } from './components/NotebookExamsView';
import { RosterMappingView } from './components/RosterMappingView';
import { createDemoState, createEmptyState } from './data/demoData';
import { ActiveTab, GraderState, HubLink } from './types/grader';
import {
  connectOneDriveFolder,
  pickMarksLogExcelFile,
  readFallbackFileList,
  refreshOneDriveSubmissions,
  saveStateToOneDriveFolder,
  writeMarksLogExcelToHandle,
  writeMarksLogExcelToOneDriveFolder,
} from './utils/fileSystem';
import {
  collectAllLiveMarksLogRows,
  downloadMarksLogExcel,
  mergeMarksLogRows,
} from './utils/parsers';
import { hasMeaningfulState, mergeGraderStates } from './utils/stateMerge';

const REAL_STORAGE_KEY = 'wzfs_ict_grader_real_state_v1';
const PRE_SYNC_BACKUP_KEY = 'wzfs_ict_grader_pre_sync_backup_v1';
const THEME_STORAGE_KEY = 'wzfs_ict_grader_theme_v1';
const HUB_LINKS_STORAGE_KEY = 'wzfs_ict_hub_links_v1';
const HUB_SEEDED_IDS_KEY = 'wzfs_ict_hub_seeded_ids_v1';

function loadSavedHubLinks(): HubLink[] {
  try {
    const raw = localStorage.getItem(HUB_LINKS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(
        HUB_SEEDED_IDS_KEY,
        JSON.stringify(DEFAULT_HUB_LINKS.map((l) => l.id))
      );
      return DEFAULT_HUB_LINKS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      let migrated = false;
      const saved = (parsed as HubLink[]).map((item) => {
        if (
          item.id === 'computing-study-guide' &&
          item.url.toLowerCase().includes('computingstudyguide.vercel.app')
        ) {
          migrated = true;
          return {
            ...item,
            title: 'Computing Study Guide (WZFS Go)',
            subtitle: 'Computing & IGCSE revision guide and synced student resources on GitHub Pages',
            url: 'https://wzfs-ict.github.io/wzfsgo/',
          };
        }
        return item;
      });
      const seededRaw = localStorage.getItem(HUB_SEEDED_IDS_KEY);
      const seededIds = new Set<string>(
        seededRaw ? (JSON.parse(seededRaw) as string[]) : saved.map((l) => l.id)
      );
      const existingIds = new Set(saved.map((l) => l.id));
      const newlyAddedDefaults = DEFAULT_HUB_LINKS.filter(
        (d) => !existingIds.has(d.id) && !seededIds.has(d.id)
      );
      if (newlyAddedDefaults.length > 0 || migrated) {
        const merged = [...saved, ...newlyAddedDefaults];
        localStorage.setItem(HUB_LINKS_STORAGE_KEY, JSON.stringify(merged));
        localStorage.setItem(
          HUB_SEEDED_IDS_KEY,
          JSON.stringify([...seededIds, ...newlyAddedDefaults.map((d) => d.id)])
        );
        return merged;
      }
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_HUB_LINKS;
}

function loadSavedStateFromKey(key: string): GraderState | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.rosters) {
      return { ...createEmptyState(), ...parsed };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function loadSavedRealState(): GraderState | null {
  return loadSavedStateFromKey(REAL_STORAGE_KEY);
}

const TAB_CONFIG: {
  id: ActiveTab;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'submissions', label: 'Lab Submissions', breadcrumb: 'Lab Submissions', icon: Inbox },
  { id: 'notebook', label: 'Notebook & Exams', breadcrumb: 'Notebook & Exams', icon: BookOpenCheck },
  { id: 'history', label: 'Marks History', breadcrumb: 'Marks History', icon: History },
  { id: 'coreValues', label: 'Core Values', breadcrumb: 'Core Values (20%)', icon: HeartHandshake },
  { id: 'roster', label: 'Roster & Mapping', breadcrumb: 'Roster & Mapping', icon: Users },
  { id: 'export', label: 'Export & Sync', breadcrumb: 'Export & Sync', icon: Download },
  { id: 'hub', label: 'ICT Hub', breadcrumb: 'ICT Hub', icon: LayoutGrid },
];

export default function App() {
  // Determine initial mode: if teacher has saved real data, load it; otherwise start in testable Demo Data mode
  const initialReal = useMemo(() => loadSavedRealState(), []);
  const hasRealData = Boolean(
    initialReal &&
      (initialReal.rosters.G8.length > 0 ||
        initialReal.rosters.G9.length > 0 ||
        initialReal.rosters.G10.length > 0 ||
        initialReal.uploadLogs.length > 0 ||
        initialReal.marksLogRows.length > 0)
  );

  const [isDemoMode, setIsDemoMode] = useState<boolean>(!hasRealData);
  const [state, setState] = useState<GraderState>(() =>
    hasRealData && initialReal ? initialReal : createDemoState()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>('submissions');
  const [openNotesNonce, setOpenNotesNonce] = useState(0);
  const [hubLinks, setHubLinks] = useState<HubLink[]>(() => loadSavedHubLinks());

  const handleUpdateHubLinks = useCallback((next: HubLink[]) => {
    setHubLinks(next);
    try {
      localStorage.setItem(HUB_LINKS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Theme state synced cleanly with <html class="dark">
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  // OneDrive File System Access handle & indexed previewable files
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [connectedFolderName, setConnectedFolderName] = useState<string | null>(null);
  const [hasReadWrite, setHasReadWrite] = useState<boolean>(false);
  const [lastOneDriveSync, setLastOneDriveSync] = useState<string | null>(null);
  const [fileIndex, setFileIndex] = useState<Map<string, File>>(() => new Map());
  const [hasPreSyncBackup, setHasPreSyncBackup] = useState<boolean>(() =>
    Boolean(loadSavedStateFromKey(PRE_SYNC_BACKUP_KEY))
  );

  // Direct linked AY2026-27_Marks_Log.xlsx handle for immediate auto-save to Excel on disk
  const [marksFileHandle, setMarksFileHandle] = useState<FileSystemFileHandle | null>(null);
  const [linkedMarksFilename, setLinkedMarksFilename] = useState<string | null>(null);
  const [lastMarksFileSave, setLastMarksFileSave] = useState<string | null>(null);
  const [isSavingMarksFile, setIsSavingMarksFile] = useState<boolean>(false);
  const lockWarnedRef = useRef<boolean>(false);

  // Toast notifications
  const [toast, setToast] = useState<{
    message: string;
    tone: 'info' | 'success' | 'warning';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' = 'info') => {
      setToast({ message, tone });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4600);
    },
    []
  );

  // Persist real workspace state to localStorage (never overwrite real data with Demo Data)
  useEffect(() => {
    if (isDemoMode) return;
    try {
      localStorage.setItem(REAL_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota exceeded
    }
  }, [state, isDemoMode]);

  // Debounced auto-save to OneDrive GraderData/grader_state.json + Excel when connected with readwrite
  const syncTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!dirHandle || !hasReadWrite || isDemoMode) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(async () => {
      try {
        const ts = await saveStateToOneDriveFolder(dirHandle, state);
        setLastOneDriveSync(ts);
        // If no separate Excel file is linked, also keep an up-to-date Marks Log .xlsx in OneDrive
        if (!marksFileHandle) {
          const liveRows = collectAllLiveMarksLogRows(state);
          const { merged } = mergeMarksLogRows(state.marksLogRows, liveRows, {
            updateExisting: true,
            rosters: state.rosters,
            aliases: state.aliases,
          });
          if (merged.length > 0) {
            const filename = state.marksLogFilename || 'AY2026-27_Marks_Log.xlsx';
            const res = await writeMarksLogExcelToOneDriveFolder(dirHandle, filename, merged);
            setLastMarksFileSave(res.savedAt);
          }
        }
      } catch {
        // Silent retry on next mutation or manual save
      }
    }, 350);
    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
  }, [state, dirHandle, hasReadWrite, isDemoMode, marksFileHandle]);

  // Debounced auto-save directly to linked AY2026-27_Marks_Log.xlsx on disk
  const marksFileTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!marksFileHandle || isDemoMode) return;
    if (marksFileTimerRef.current) window.clearTimeout(marksFileTimerRef.current);
    marksFileTimerRef.current = window.setTimeout(async () => {
      try {
        setIsSavingMarksFile(true);
        const liveRows = collectAllLiveMarksLogRows(state);
        const { merged } = mergeMarksLogRows(state.marksLogRows, liveRows, {
          updateExisting: true,
          rosters: state.rosters,
          aliases: state.aliases,
        });
        const ts = await writeMarksLogExcelToHandle(marksFileHandle, merged);
        setLastMarksFileSave(ts);
        lockWarnedRef.current = false;
      } catch {
        if (!lockWarnedRef.current) {
          lockWarnedRef.current = true;
          notify(
            `Could not auto-save ${linkedMarksFilename || 'Marks Log .xlsx'} — close it in Excel first, then click Save .xlsx. (Marks remain safe in browser.)`,
            'warning'
          );
        }
      } finally {
        setIsSavingMarksFile(false);
      }
    }, 500);
    return () => {
      if (marksFileTimerRef.current) window.clearTimeout(marksFileTimerRef.current);
    };
  }, [state, marksFileHandle, isDemoMode, linkedMarksFilename, notify]);

  const handleUpdateState = useCallback((updater: (prev: GraderState) => GraderState) => {
    setState((prev) => ({
      ...updater(prev),
      lastUpdatedAt: new Date().toISOString(),
    }));
  }, []);

  const handleToggleDemoData = () => {
    if (isDemoMode) {
      const saved = loadSavedRealState() || createEmptyState();
      setIsDemoMode(false);
      setState(saved);
      notify('Switched to your local workspace. Connect OneDrive or import Schoology CSVs.', 'info');
    } else {
      // Save current real state before switching to Demo Data
      try {
        localStorage.setItem(REAL_STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore
      }
      setIsDemoMode(true);
      setState(createDemoState());
      notify('Loaded WZFS Demo Data (G8/G9/G10 rosters, lab logs, rubric scores, and Marks History).', 'success');
    }
  };

  const savePreSyncBackup = useCallback((snapshot: GraderState) => {
    if (!hasMeaningfulState(snapshot)) return;
    try {
      localStorage.setItem(PRE_SYNC_BACKUP_KEY, JSON.stringify(snapshot));
      setHasPreSyncBackup(true);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleRestorePreSyncBackup = useCallback(() => {
    const backup = loadSavedStateFromKey(PRE_SYNC_BACKUP_KEY);
    if (!backup) {
      notify('No pre-sync backup snapshot found.', 'warning');
      return;
    }
    setIsDemoMode(false);
    setState((prev) => mergeGraderStates(backup, prev));
    notify('Restored and merged your pre-sync safety snapshot.', 'success');
  }, [notify]);

  const handleConnectOneDrive = async () => {
    try {
      const result = await connectOneDriveFolder();
      const currentLocalReal = isDemoMode ? loadSavedRealState() : state;
      if (currentLocalReal && hasMeaningfulState(currentLocalReal)) {
        savePreSyncBackup(currentLocalReal);
      }

      setDirHandle(result.rootHandle);
      setConnectedFolderName(result.folderName);
      setHasReadWrite(result.hasReadWrite);
      setFileIndex(result.fileIndex);
      setIsDemoMode(false);

      setState((prev) => {
        const localBase = isDemoMode
          ? loadSavedRealState() || createEmptyState()
          : prev;

        const merged = result.loadedState
          ? mergeGraderStates(localBase, result.loadedState)
          : localBase;

        return {
          ...merged,
          uploadLogs:
            result.uploadLogs.length > 0 ? result.uploadLogs : merged.uploadLogs,
          lastUpdatedAt: new Date().toISOString(),
        };
      });

      const details: string[] = [];
      if (result.foundLogPath) details.push(`read ${result.uploadLogs.length} log entries`);
      if (result.foundStatePath) details.push('merged with OneDrive grader_state.json (local marks preserved)');
      if (result.fileIndex.size > 0) details.push(`indexed ${result.fileIndex.size} files`);

      notify(
        `Connected "${result.folderName}"${details.length ? ` (${details.join(', ')})` : ''}.`,
        'success'
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Could not open folder picker.';
      notify(msg, 'warning');
    }
  };

  const handleRefreshOneDrive = async () => {
    if (!dirHandle) return;
    try {
      const res = await refreshOneDriveSubmissions(dirHandle);
      setFileIndex(res.fileIndex);
      if (res.uploadLogs.length > 0) {
        handleUpdateState((prev) => ({
          ...prev,
          uploadLogs: res.uploadLogs,
        }));
      }
      notify(
        `Re-read ${res.uploadLogs.length} log entries and indexed ${res.fileIndex.size} submission files.`,
        'success'
      );
    } catch {
      notify('Failed to refresh folder. Re-connect to renew permission.', 'warning');
    }
  };

  const handleSaveToOneDrive = async () => {
    if (!dirHandle || !hasReadWrite) {
      notify('Connect a OneDrive folder with write permission first.', 'warning');
      return;
    }
    try {
      const ts = await saveStateToOneDriveFolder(dirHandle, state);
      setLastOneDriveSync(ts);
      const liveRows = collectAllLiveMarksLogRows(state);
      const { merged } = mergeMarksLogRows(state.marksLogRows, liveRows, {
        updateExisting: true,
        rosters: state.rosters,
        aliases: state.aliases,
      });
      if (merged.length > 0) {
        const filename = state.marksLogFilename || 'AY2026-27_Marks_Log.xlsx';
        const res = await writeMarksLogExcelToOneDriveFolder(dirHandle, filename, merged);
        setLastMarksFileSave(res.savedAt);
        notify(`Saved GraderData/grader_state.json and ${res.path} to OneDrive.`, 'success');
      } else {
        notify('Saved GraderData/grader_state.json to OneDrive folder.', 'success');
      }
    } catch {
      notify('Could not write to OneDrive folder (check if the Excel file is open in Excel).', 'warning');
    }
  };

  /**
   * Link an existing AY2026-27_Marks_Log.xlsx file on disk so every mark change auto-saves straight into it.
   */
  const handleLinkMarksFile = async () => {
    try {
      const picked = await pickMarksLogExcelFile();
      setMarksFileHandle(picked.handle);
      setLinkedMarksFilename(picked.filename);
      setIsDemoMode(false);
      lockWarnedRef.current = false;

      // Merge existing rows from file + any rows already in memory + all live Lab & Notebook marks
      const baseCombined = mergeMarksLogRows(picked.existingRows, state.marksLogRows, {
        updateExisting: false,
        rosters: state.rosters,
        aliases: state.aliases,
      }).merged;
      const liveRows = collectAllLiveMarksLogRows(state);
      const result = mergeMarksLogRows(baseCombined, liveRows, {
        updateExisting: true,
        rosters: state.rosters,
        aliases: state.aliases,
      });

      setIsSavingMarksFile(true);
      const ts = await writeMarksLogExcelToHandle(picked.handle, result.merged);
      setLastMarksFileSave(ts);
      setIsSavingMarksFile(false);

      handleUpdateState((prev) => ({
        ...prev,
        marksLogRows: result.merged,
        marksLogFilename: picked.filename,
      }));

      notify(
        `Linked & saved "${picked.filename}" (${result.merged.length} rows). Every mark now auto-saves straight to this file.`,
        'success'
      );
    } catch (err: unknown) {
      setIsSavingMarksFile(false);
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof Error && err.message === 'DIRECT_FILE_UNSUPPORTED') {
        notify(
          'Direct file linking requires Chrome or Edge outside a sandboxed frame. Use "Save to .xlsx" to download immediately.',
          'warning'
        );
        return;
      }
      if (err instanceof DOMException && err.name === 'SecurityError') {
        notify(
          'Open the app in a regular Chrome/Edge tab to link an Excel file for live auto-save, or click "Save to .xlsx" to download immediately.',
          'warning'
        );
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not link Excel file. Close it in Excel first and try again.';
      notify(msg, 'warning');
    }
  };

  /**
   * Immediate one-click save: writes directly to linked .xlsx and/or OneDrive folder immediately;
   * if neither is linked yet, downloads the updated AY2026-27_Marks_Log.xlsx immediately.
   */
  const handleSaveMarksNow = async () => {
    const liveRows = collectAllLiveMarksLogRows(state);
    const result = mergeMarksLogRows(state.marksLogRows, liveRows, {
      updateExisting: true,
      rosters: state.rosters,
      aliases: state.aliases,
    });
    const filename = linkedMarksFilename || state.marksLogFilename || 'AY2026-27_Marks_Log.xlsx';

    // Always commit merged rows to local workspace state & localStorage immediately
    const nextState: GraderState = {
      ...state,
      marksLogRows: result.merged,
      marksLogFilename: filename,
      lastUpdatedAt: new Date().toISOString(),
    };
    setState(nextState);
    if (!isDemoMode) {
      try {
        localStorage.setItem(REAL_STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        // Ignore quota errors
      }
    }

    const savedTargets: string[] = [];

    if (marksFileHandle) {
      try {
        setIsSavingMarksFile(true);
        const ts = await writeMarksLogExcelToHandle(marksFileHandle, result.merged);
        setLastMarksFileSave(ts);
        lockWarnedRef.current = false;
        savedTargets.push(filename);
      } catch {
        setIsSavingMarksFile(false);
        notify(
          `Could not write directly to ${filename} — close it in Excel first, then click Save again.`,
          'warning'
        );
        return;
      } finally {
        setIsSavingMarksFile(false);
      }
    }

    if (dirHandle && hasReadWrite) {
      try {
        const ts = await saveStateToOneDriveFolder(dirHandle, nextState);
        setLastOneDriveSync(ts);
        if (!marksFileHandle && result.merged.length > 0) {
          const excelRes = await writeMarksLogExcelToOneDriveFolder(
            dirHandle,
            filename,
            result.merged
          );
          setLastMarksFileSave(excelRes.savedAt);
          savedTargets.push(`OneDrive/${excelRes.path}`);
        } else {
          savedTargets.push('OneDrive state');
        }
      } catch {
        notify('Saved locally, but OneDrive write failed. Re-connect OneDrive if needed.', 'warning');
        return;
      }
    }

    if (savedTargets.length > 0) {
      const changeSummary = [
        result.appendedCount > 0 ? `+${result.appendedCount} new` : null,
        result.updatedCount > 0 ? `${result.updatedCount} updated` : null,
      ]
        .filter(Boolean)
        .join(', ');
      notify(
        `Saved immediately to ${savedTargets.join(' & ')} (${result.merged.length} rows${
          changeSummary ? `, ${changeSummary}` : ''
        }).`,
        'success'
      );
      return;
    }

    // Fallback when neither a linked .xlsx nor OneDrive is connected: download .xlsx immediately
    downloadMarksLogExcel(result.merged, filename);
    setLastMarksFileSave(new Date().toISOString());
    notify(
      `Saved & downloaded ${filename} (${result.merged.length} rows). Tip: click "Link .xlsx" in the top bar to auto-save directly to one file without downloads.`,
      'success'
    );
  };

  const handleFallbackFilesSelected = async (files: FileList) => {
    try {
      const res = await readFallbackFileList(files);
      const currentLocalReal = isDemoMode ? loadSavedRealState() : state;
      if (currentLocalReal && hasMeaningfulState(currentLocalReal)) {
        savePreSyncBackup(currentLocalReal);
      }

      setConnectedFolderName(res.folderName);
      setFileIndex((prev) => {
        const merged = new Map(prev);
        res.fileIndex.forEach((v, k) => merged.set(k, v));
        return merged;
      });
      setIsDemoMode(false);

      setState((prev) => {
        const localBase = isDemoMode
          ? loadSavedRealState() || createEmptyState()
          : prev;

        const merged = res.loadedState
          ? mergeGraderStates(localBase, res.loadedState)
          : localBase;

        return {
          ...merged,
          uploadLogs: res.uploadLogs.length > 0 ? res.uploadLogs : merged.uploadLogs,
          lastUpdatedAt: new Date().toISOString(),
        };
      });

      notify(
        `Loaded ${res.uploadLogs.length} upload log rows and ${res.fileIndex.size} previewable files from "${res.folderName}" (existing marks preserved).`,
        'success'
      );
    } catch {
      notify('Failed to read selected files.', 'warning');
    }
  };

  // Sidebar live counts
  const totalStudents =
    state.rosters.G8.length + state.rosters.G9.length + state.rosters.G10.length;
  const missingUniqueIds =
    state.rosters.G8.filter((s) => s.missingUniqueId).length +
    state.rosters.G9.filter((s) => s.missingUniqueId).length +
    state.rosters.G10.filter((s) => s.missingUniqueId).length;
  const distinctTasks = useMemo(
    () => new Set(state.uploadLogs.map((l) => l.taskFolder)).size,
    [state.uploadLogs]
  );

  const activeTabMeta = TAB_CONFIG.find((t) => t.id === activeTab) || TAB_CONFIG[0];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Left Sidebar Navigation (248px) */}
      <aside className="hidden md:flex md:flex-col w-62 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        {/* Brand Wordmark */}
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            WZFS ICT Grader
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1">
          {TAB_CONFIG.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'submissions' && distinctTasks > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {distinctTasks}
                  </span>
                )}
                {item.id === 'roster' && missingUniqueIds > 0 && (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-amber-600 dark:text-amber-400"
                    title={`${missingUniqueIds} students missing Unique User ID`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {missingUniqueIds}
                  </span>
                )}
              </button>
            );
          })}

          {/* Quick-Launch External ICT Sites */}
          {hubLinks.length > 0 && (
            <div className="pt-4 mt-3 border-t border-slate-100 dark:border-slate-800 space-y-1">
              <div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                ICT Sites
              </div>
              {hubLinks.map((site) => (
                <a
                  key={site.id}
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                  title={`${site.title} — ${site.url}`}
                >
                  <span className="truncate">{site.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                </a>
              ))}
            </div>
          )}
        </nav>

        {/* Quiet Workspace Summary Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Rosters</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {totalStudents} students
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Aliases</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {Object.keys(state.aliases).length} saved
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Marks Log</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {state.marksLogRows.length} rows
            </span>
          </div>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            {linkedMarksFilename && (
              <div className="text-emerald-700 dark:text-emerald-400 font-medium truncate" title={linkedMarksFilename}>
                Auto-Save: {linkedMarksFilename}
                {lastMarksFileSave
                  ? ` (${new Date(lastMarksFileSave).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`
                  : ''}
              </div>
            )}
            {connectedFolderName ? (
              <div className="text-emerald-700 dark:text-emerald-400 font-medium truncate">
                OneDrive: {connectedFolderName}
              </div>
            ) : isDemoMode ? (
              <div className="text-blue-700 dark:text-blue-400 font-medium">
                Demo Data Active
              </div>
            ) : (
              <div>Browser Auto-Save Active</div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left + primary workbench actions on right */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="md:hidden font-display font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              WZFS ICT Grader
            </span>
            <span className="hidden md:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
              Workbench
            </span>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeTabMeta.breadcrumb}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleDemoData}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isDemoMode
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              {isDemoMode ? 'Demo Data: On' : 'Load Demo Data'}
            </button>

            <button
              type="button"
              onClick={linkedMarksFilename ? handleSaveMarksNow : handleLinkMarksFile}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                linkedMarksFilename
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title={
                linkedMarksFilename
                  ? `Linked to ${linkedMarksFilename} (auto-saves on every change). Click to save immediately.`
                  : 'Link your AY2026-27_Marks_Log.xlsx file once so every mark auto-saves directly to disk'
              }
            >
              {linkedMarksFilename ? (
                <>
                  <Save className="w-3.5 h-3.5" />
                  {isSavingMarksFile ? 'Saving…' : 'Save .xlsx'}
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Link Marks .xlsx
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleConnectOneDrive}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
            >
              {connectedFolderName ? (
                <>
                  <FolderCheck className="w-3.5 h-3.5" />
                  Synced: {connectedFolderName}
                </>
              ) : (
                <>
                  <FolderOpen className="w-3.5 h-3.5" />
                  Connect OneDrive
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Mobile Tab Navigation Strip */}
        <nav className="md:hidden flex items-center gap-1 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          {TAB_CONFIG.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Active View Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {activeTab === 'submissions' && (
            <LabSubmissionsView
              state={state}
              isDemoMode={isDemoMode}
              connectedFolderName={connectedFolderName}
              fileIndex={fileIndex}
              onConnectOneDrive={handleConnectOneDrive}
              onRefreshOneDrive={handleRefreshOneDrive}
              onFallbackFilesSelected={handleFallbackFilesSelected}
              onUpdateState={handleUpdateState}
              onNotify={notify}
            />
          )}

          {activeTab === 'notebook' && (
            <NotebookExamsView
              state={state}
              linkedMarksFilename={linkedMarksFilename}
              connectedFolderName={connectedFolderName}
              lastMarksFileSave={lastMarksFileSave}
              isSavingMarksFile={isSavingMarksFile}
              onLinkMarksFile={handleLinkMarksFile}
              onSaveMarksNow={handleSaveMarksNow}
              onUpdateState={handleUpdateState}
              onNotify={notify}
              onOpenClassNotes={() => {
                setOpenNotesNonce((n) => n + 1);
                setActiveTab('coreValues');
              }}
            />
          )}

          {activeTab === 'history' && (
            <MarksHistoryView
              state={state}
              onUpdateState={handleUpdateState}
              onNotify={notify}
            />
          )}

          {activeTab === 'coreValues' && (
            <CoreValuesView
              state={state}
              onUpdateState={handleUpdateState}
              onNotify={notify}
              openNotesNonce={openNotesNonce}
            />
          )}

          {activeTab === 'roster' && (
            <RosterMappingView
              state={state}
              onUpdateState={handleUpdateState}
              onNotify={notify}
            />
          )}

          {activeTab === 'export' && (
            <ExportSyncView
              state={state}
              connectedFolderName={connectedFolderName}
              lastOneDriveSync={lastOneDriveSync}
              linkedMarksFilename={linkedMarksFilename}
              lastMarksFileSave={lastMarksFileSave}
              hasPreSyncBackup={hasPreSyncBackup}
              onConnectOneDrive={handleConnectOneDrive}
              onSaveToOneDrive={handleSaveToOneDrive}
              onLinkMarksFile={handleLinkMarksFile}
              onSaveMarksNow={handleSaveMarksNow}
              onRestorePreSyncBackup={handleRestorePreSyncBackup}
              onUpdateState={handleUpdateState}
              onNotify={notify}
            />
          )}

          {activeTab === 'hub' && (
            <IctHubView
              links={hubLinks}
              onChangeLinks={handleUpdateHubLinks}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Non-intrusive Bottom-Right Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-xl border text-xs font-medium shadow-lg transition-all ${
            toast.tone === 'success'
              ? 'bg-emerald-950 text-emerald-50 border-emerald-800'
              : toast.tone === 'warning'
              ? 'bg-amber-950 text-amber-50 border-amber-800'
              : 'bg-slate-900 text-slate-50 border-slate-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
