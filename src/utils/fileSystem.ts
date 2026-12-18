import { GraderState, MarksLogRow, UploadLogEntry } from '../types/grader';
import {
  buildMarksLogExcelBuffer,
  parseMarksLogExcel,
  parseUploadsLogCsv,
} from './parsers';

// Extend Window with File System Access API types safely
declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
    }) => Promise<FileSystemDirectoryHandle>;
    showOpenFilePicker?: (options?: {
      id?: string;
      multiple?: boolean;
      excludeAcceptAllOption?: boolean;
      types?: {
        description?: string;
        accept: Record<string, string[]>;
      }[];
    }) => Promise<FileSystemFileHandle[]>;
    showSaveFilePicker?: (options?: {
      id?: string;
      suggestedName?: string;
      excludeAcceptAllOption?: boolean;
      types?: {
        description?: string;
        accept: Record<string, string[]>;
      }[];
    }) => Promise<FileSystemFileHandle>;
  }
}

export interface ConnectedFolderResult {
  rootHandle: FileSystemDirectoryHandle;
  folderName: string;
  uploadLogs: UploadLogEntry[];
  loadedState: Partial<GraderState> | null;
  fileIndex: Map<string, File>;
  hasReadWrite: boolean;
  foundLogPath: string | null;
  foundStatePath: string | null;
}

/**
 * Helper to create normalized lookup keys for indexed submission files
 */
export function makeFileLookupKey(taskFolder: string, filename: string): string {
  return `${taskFolder.trim().toLowerCase()}::${filename.trim().toLowerCase()}`;
}

async function tryGetFileHandle(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemFileHandle | null> {
  try {
    return await dir.getFileHandle(name);
  } catch {
    return null;
  }
}

async function tryGetDirHandle(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

/**
 * Recursively index files inside a directory (up to depth 3) so clicking a student file opens instantly.
 */
async function indexSubmissionFiles(
  dir: FileSystemDirectoryHandle,
  parentFolderName: string,
  fileIndex: Map<string, File>,
  depth = 0
): Promise<void> {
  if (depth > 3) return;
  try {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'file') {
        if (name.toLowerCase() === 'uploads_log.csv' || name.startsWith('.')) continue;
        try {
          const file = await (handle as FileSystemFileHandle).getFile();
          if (parentFolderName) {
            fileIndex.set(makeFileLookupKey(parentFolderName, name), file);
          }
          // Also index by bare filename as fallback
          if (!fileIndex.has(name.toLowerCase())) {
            fileIndex.set(name.toLowerCase(), file);
          }
        } catch {
          // Ignore unreadable locked files
        }
      } else if (handle.kind === 'directory') {
        if (name === 'GraderData' || name.startsWith('.')) continue;
        await indexSubmissionFiles(
          handle as FileSystemDirectoryHandle,
          name,
          fileIndex,
          depth + 1
        );
      }
    }
  } catch {
    // Ignore permission errors on subdirectories
  }
}

/**
 * Connect OneDrive `Lab-Website` folder (or direct `Submissions` folder) via showDirectoryPicker({ mode: 'readwrite' }).
 * Automatically reads:
 *   - Submissions/uploads_log.csv (or ./uploads_log.csv)
 *   - GraderData/grader_state.json
 *   - Submission files inside Submissions/<task_folder>/
 */
export async function connectOneDriveFolder(): Promise<ConnectedFolderResult> {
  if (typeof window === 'undefined' || !window.showDirectoryPicker) {
    throw new Error(
      'This browser does not support Chrome File System Access API. Use the fallback multi-file folder selector instead.'
    );
  }

  let rootHandle: FileSystemDirectoryHandle;
  let hasReadWrite = true;

  try {
    rootHandle = await window.showDirectoryPicker({
      id: 'wzfs-ict-grader-onedrive',
      mode: 'readwrite',
    });
  } catch (err: unknown) {
    // Distinguish user cancellation from cross-origin iframe SecurityError
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      throw new Error(
        'Browser preview sandbox blocked direct folder picker (cross-origin iframe). Open the app in a full Chrome tab for OneDrive readwrite sync, or use the fallback folder/file upload button.'
      );
    }
    // Retry read-only if readwrite was rejected
    rootHandle = await window.showDirectoryPicker({ mode: 'read' });
    hasReadWrite = false;
  }

  const fileIndex = new Map<string, File>();
  let uploadLogs: UploadLogEntry[] = [];
  let foundLogPath: string | null = null;
  let loadedState: Partial<GraderState> | null = null;
  let foundStatePath: string | null = null;

  // 1. Check Submissions/uploads_log.csv (OneDrive Lab-Website layout)
  const submissionsDir = await tryGetDirHandle(rootHandle, 'Submissions');
  if (submissionsDir) {
    const logHandle = await tryGetFileHandle(submissionsDir, 'uploads_log.csv');
    if (logHandle) {
      const file = await logHandle.getFile();
      uploadLogs = parseUploadsLogCsv(await file.text());
      foundLogPath = 'Submissions/uploads_log.csv';
    }
    await indexSubmissionFiles(submissionsDir, '', fileIndex, 0);
  } else {
    // 2. Fallback: uploads_log.csv directly in selected folder
    const directLog = await tryGetFileHandle(rootHandle, 'uploads_log.csv');
    if (directLog) {
      const file = await directLog.getFile();
      uploadLogs = parseUploadsLogCsv(await file.text());
      foundLogPath = 'uploads_log.csv';
    }
    await indexSubmissionFiles(rootHandle, '', fileIndex, 0);
  }

  // 3. Read GraderData/grader_state.json if present
  const graderDataDir = await tryGetDirHandle(rootHandle, 'GraderData');
  if (graderDataDir) {
    const stateHandle = await tryGetFileHandle(graderDataDir, 'grader_state.json');
    if (stateHandle) {
      try {
        const stateFile = await stateHandle.getFile();
        const parsed = JSON.parse(await stateFile.text());
        if (parsed && typeof parsed === 'object') {
          loadedState = parsed as Partial<GraderState>;
          foundStatePath = 'GraderData/grader_state.json';
        }
      } catch {
        // Ignore malformed state JSON
      }
    }
  }

  return {
    rootHandle,
    folderName: rootHandle.name,
    uploadLogs,
    loadedState,
    fileIndex,
    hasReadWrite,
    foundLogPath,
    foundStatePath,
  };
}

/**
 * Save GraderState to GraderData/grader_state.json inside the connected OneDrive folder.
 */
export async function saveStateToOneDriveFolder(
  rootHandle: FileSystemDirectoryHandle,
  state: GraderState
): Promise<string> {
  const graderDataDir = await rootHandle.getDirectoryHandle('GraderData', { create: true });
  const stateHandle = await graderDataDir.getFileHandle('grader_state.json', { create: true });
  const writable = await stateHandle.createWritable();
  await writable.write(JSON.stringify(state, null, 2));
  await writable.close();
  return new Date().toISOString();
}

/**
 * Pick an existing AY2026-27_Marks_Log.xlsx file on disk with read/write permission
 * so marks can be auto-saved directly into that Excel workbook.
 */
export async function pickMarksLogExcelFile(): Promise<{
  handle: FileSystemFileHandle;
  filename: string;
  existingRows: MarksLogRow[];
}> {
  if (typeof window === 'undefined' || !window.showOpenFilePicker) {
    throw new Error('DIRECT_FILE_UNSUPPORTED');
  }

  const [handle] = await window.showOpenFilePicker({
    id: 'wzfs-marks-log-xlsx',
    multiple: false,
    types: [
      {
        description: 'Excel Workbook (.xlsx)',
        accept: {
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
        },
      },
    ],
  });

  // Request readwrite permission up front if supported
  const permHandle = handle as FileSystemFileHandle & {
    requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  };
  if (typeof permHandle.requestPermission === 'function') {
    const status = await permHandle.requestPermission({ mode: 'readwrite' });
    if (status !== 'granted') {
      throw new Error('Write permission was denied for the selected Excel file.');
    }
  }

  const file = await handle.getFile();
  let existingRows: MarksLogRow[] = [];
  if (file.size > 0) {
    existingRows = await parseMarksLogExcel(file);
  }

  return {
    handle,
    filename: handle.name,
    existingRows,
  };
}

/**
 * Create/choose a destination .xlsx file handle via Save File Picker for direct live saving.
 */
export async function createMarksLogExcelFile(
  suggestedName = 'AY2026-27_Marks_Log.xlsx'
): Promise<{
  handle: FileSystemFileHandle;
  filename: string;
}> {
  if (typeof window === 'undefined' || !window.showSaveFilePicker) {
    throw new Error('DIRECT_FILE_UNSUPPORTED');
  }

  const handle = await window.showSaveFilePicker({
    id: 'wzfs-marks-log-xlsx',
    suggestedName,
    types: [
      {
        description: 'Excel Workbook (.xlsx)',
        accept: {
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
        },
      },
    ],
  });

  return {
    handle,
    filename: handle.name,
  };
}

/**
 * Write merged MarksLogRows directly to a linked FileSystemFileHandle (.xlsx).
 */
export async function writeMarksLogExcelToHandle(
  handle: FileSystemFileHandle,
  rows: MarksLogRow[]
): Promise<string> {
  const buffer = buildMarksLogExcelBuffer(rows);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
  return new Date().toISOString();
}

/**
 * Write merged MarksLogRows to AY2026-27_Marks_Log.xlsx inside a connected OneDrive folder.
 * If the file already exists in the root folder, updates it there; otherwise saves in GraderData/.
 */
export async function writeMarksLogExcelToOneDriveFolder(
  rootHandle: FileSystemDirectoryHandle,
  filename: string,
  rows: MarksLogRow[]
): Promise<{ savedAt: string; path: string }> {
  const safeName = filename.toLowerCase().endsWith('.xlsx')
    ? filename
    : 'AY2026-27_Marks_Log.xlsx';

  const existingInRoot = await tryGetFileHandle(rootHandle, safeName);
  let targetHandle: FileSystemFileHandle;
  let path: string;

  if (existingInRoot) {
    targetHandle = existingInRoot;
    path = safeName;
  } else {
    const graderDataDir = await rootHandle.getDirectoryHandle('GraderData', { create: true });
    targetHandle = await graderDataDir.getFileHandle(safeName, { create: true });
    path = `GraderData/${safeName}`;
  }

  const savedAt = await writeMarksLogExcelToHandle(targetHandle, rows);
  return { savedAt, path };
}

/**
 * Re-scan Submissions/uploads_log.csv and files from an already-connected handle.
 */
export async function refreshOneDriveSubmissions(
  rootHandle: FileSystemDirectoryHandle
): Promise<{
  uploadLogs: UploadLogEntry[];
  fileIndex: Map<string, File>;
  foundLogPath: string | null;
}> {
  const fileIndex = new Map<string, File>();
  let uploadLogs: UploadLogEntry[] = [];
  let foundLogPath: string | null = null;

  const submissionsDir = await tryGetDirHandle(rootHandle, 'Submissions');
  if (submissionsDir) {
    const logHandle = await tryGetFileHandle(submissionsDir, 'uploads_log.csv');
    if (logHandle) {
      const file = await logHandle.getFile();
      uploadLogs = parseUploadsLogCsv(await file.text());
      foundLogPath = 'Submissions/uploads_log.csv';
    }
    await indexSubmissionFiles(submissionsDir, '', fileIndex, 0);
  } else {
    const directLog = await tryGetFileHandle(rootHandle, 'uploads_log.csv');
    if (directLog) {
      const file = await directLog.getFile();
      uploadLogs = parseUploadsLogCsv(await file.text());
      foundLogPath = 'uploads_log.csv';
    }
    await indexSubmissionFiles(rootHandle, '', fileIndex, 0);
  }

  return { uploadLogs, fileIndex, foundLogPath };
}

/**
 * Fallback multi-file / webkitdirectory reader when showDirectoryPicker is unavailable or blocked.
 */
export async function readFallbackFileList(files: FileList): Promise<{
  uploadLogs: UploadLogEntry[];
  fileIndex: Map<string, File>;
  loadedState: Partial<GraderState> | null;
  folderName: string;
}> {
  const fileIndex = new Map<string, File>();
  let uploadLogs: UploadLogEntry[] = [];
  let loadedState: Partial<GraderState> | null = null;
  let folderName = 'Uploaded Files';

  const list = Array.from(files);
  if (list.length > 0 && list[0].webkitRelativePath) {
    folderName = list[0].webkitRelativePath.split('/')[0] || 'Local Folder';
  }

  for (const file of list) {
    const nameLower = file.name.toLowerCase();
    const relPath = file.webkitRelativePath || file.name;
    const parts = relPath.split('/').filter(Boolean);

    if (nameLower === 'uploads_log.csv') {
      uploadLogs = parseUploadsLogCsv(await file.text());
      continue;
    }

    if (nameLower === 'grader_state.json') {
      try {
        loadedState = JSON.parse(await file.text()) as Partial<GraderState>;
      } catch {
        // Ignore invalid JSON
      }
      continue;
    }

    // Index by parent folder name + filename AND bare filename
    const parentFolder = parts.length >= 2 ? parts[parts.length - 2] : '';
    if (parentFolder) {
      fileIndex.set(makeFileLookupKey(parentFolder, file.name), file);
    }
    if (!fileIndex.has(nameLower)) {
      fileIndex.set(nameLower, file);
    }
  }

  return { uploadLogs, fileIndex, loadedState, folderName };
}
