export type Grade = 'G8' | 'G9' | 'G10';

export const GRADES: Grade[] = ['G8', 'G9', 'G10'];

export type AssessmentCategory =
  | 'Core Values'
  | 'Homework'
  | 'Unit tests'
  | 'Mid Term/Final Exam';

export interface SchoologyStudent {
  /** Stable internal key: uniqueUserId if present, else username, else grade + normalized name */
  key: string;
  grade: Grade;
  firstName: string;
  lastName: string;
  fullName: string;
  uniqueUserId: string;
  username: string;
  missingUniqueId: boolean;
  /** Enriched fields from Master Student List */
  newId?: string;
  calledName?: string;
  email?: string;
  masterFullName?: string;
  /** Any pre-existing assignment columns found in the imported Schoology CSV */
  existingAssignments?: Record<string, string>;
}

export interface MasterStudent {
  grade: Grade;
  newId: string;
  fullName: string;
  calledName: string;
  email: string;
}

export interface UploadLogEntry {
  id: string;
  timestamp: string;
  ip: string;
  studentRawName: string;
  filename: string;
  fileSizeBytes: number;
  taskFolder: string;
  detectedGrade: Grade | null;
}

export type MatchMethod =
  | 'structured_tag'
  | 'direct_id'
  | 'alias'
  | 'exact_name'
  | 'fuzzy'
  | 'unmatched';

export interface MatchResult {
  studentKey: string | null;
  student: SchoologyStudent | null;
  confidence: number; // 0 to 100
  method: MatchMethod;
  parsedTagId?: string;
  parsedTagCalledName?: string;
  parsedTagGrade?: Grade | null;
  needsConfirmation: boolean;
}

export interface RubricScores {
  completion: number; // 1-4
  problemSolving: number; // 1-4
  clarityNaming: number; // 1-4
  conductCollaboration: number; // 1-4
}

export interface StudentTaskGrade {
  /** Normalized /100 score for Schoology */
  score100: number | null;
  /** Optional 4-criterion rubric breakdown (/16 -> /100 quick mode) */
  rubric?: RubricScores;
  /** Optional full 5x4 ICT Core Values indicator scores (20 indicators × 5 = 100 pts = 20% CV weight) */
  cvIndicators?: CoreValueIndicatorScores;
  /** Optional teacher notes */
  notes?: string;
  /** ISO timestamp when graded */
  gradedAt?: string;
}

export interface TaskGradingMeta {
  taskFolder: string;
  grade: Grade;
  displayName: string;
  category: AssessmentCategory;
  date: string; // YYYY-MM-DD
  mode: 'quick' | 'rubric';
}

export interface NotebookAssessment {
  id: string;
  grade: Grade;
  category: AssessmentCategory;
  taskName: string;
  date: string; // YYYY-MM-DD
  outOf: number;
  /** Map of studentKey -> { rawScore, notes } */
  entries: Record<
    string,
    {
      rawScore: number | null;
      notes?: string;
    }
  >;
  createdAt: string;
}

/** Exact 8-column schema for AY2026-27_Marks_Log.xlsx */
export interface MarksLogRow {
  Grade: string;
  Student: string;
  Category: string;
  Task: string;
  Date: string;
  Score: number | string;
  Out_of: number | string;
  Notes: string;
}

export interface SchoologyExportRecord {
  /** Key: `${grade}::${taskName}` */
  exportedAt: string;
  filename: string;
}

export interface GraderState {
  version: number;
  /** Per-grade Schoology rosters (G8, G9, G10) */
  rosters: Record<Grade, SchoologyStudent[]>;
  /** Metadata about uploaded Schoology CSVs per grade */
  rosterMeta: Record<
    Grade,
    {
      filename: string;
      importedAt: string;
      assignmentColumns: string[];
    } | null
  >;
  /** Optional Master Student List */
  masterList: MasterStudent[];
  masterListFilename: string | null;
  /** Confirmed name-to-studentKey mappings (normalized raw name -> studentKey) */
  aliases: Record<string, string>;
  /** Parsed entries from uploads_log.csv */
  uploadLogs: UploadLogEntry[];
  /** Lab submission grades: taskFolder -> studentKey -> StudentTaskGrade */
  labGrades: Record<string, Record<string, StudentTaskGrade>>;
  /** Task metadata overrides (category, display name, date, mode) */
  taskMeta: Record<string, TaskGradingMeta>;
  /** Notebook & Exam raw-score assessments */
  notebookAssessments: NotebookAssessment[];
  /** Retained rows imported from AY2026-27_Marks_Log.xlsx */
  marksLogRows: MarksLogRow[];
  marksLogFilename: string | null;
  /** Tracking which Grade+Task pairs have been exported to Schoology */
  schoologyExports: Record<string, SchoologyExportRecord>;
  /** Optional reassignments for misfiled submissions: uploadEntry.id -> target taskFolder */
  entryTaskOverrides?: Record<string, string>;
  /** Optional dismissed upload entry IDs (e.g. accidental wrong-folder duplicates) */
  dismissedUploadIds?: Record<string, boolean>;
  /** Optional Junior School rosters (G2–G5) for ICT Core Values scoring */
  juniorRosters?: Partial<Record<JuniorGrade, SchoologyStudent[]>>;
  /** Saved 5x4 ICT Core Values score sheets (G2–G5 & G8–G10) */
  coreValuesSheets?: CoreValuesSheet[];
  lastUpdatedAt: string;
}

export interface PreviewableFile {
  filename: string;
  taskFolder: string;
  studentName: string;
  timestamp: string;
  sizeBytes: number;
  /** Real File object from File System Access API or fallback upload */
  file?: File;
  /** Virtual in-memory demo content */
  demoContent?: {
    mimeType: string;
    text?: string;
    dataUrl?: string;
  };
}

export interface HubLink {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  category: 'classroom' | 'local' | 'study' | 'creator' | 'other';
  subLinks?: { label: string; url: string }[];
}

export type JuniorGrade = 'G2' | 'G3' | 'G4' | 'G5';
export type CoreValuesGrade = JuniorGrade | Grade;
export const JUNIOR_GRADES: JuniorGrade[] = ['G2', 'G3', 'G4', 'G5'];
export const ALL_CV_GRADES: CoreValuesGrade[] = ['G2', 'G3', 'G4', 'G5', 'G8', 'G9', 'G10'];

export type CoreValueBand = 'junior' | 'igcse';

export type CoreValuePillarId =
  | 'responsibility'
  | 'respect'
  | 'holistic'
  | 'wisdom'
  | 'selfExpression';

/** Map of indicatorId (e.g. 'resp_1') -> score 1..5 (0 or missing = ungraded) */
export type CoreValueIndicatorScores = Record<string, number>;

export interface CoreValuesStudentEntry {
  indicators: CoreValueIndicatorScores;
  notes?: string;
  updatedAt?: string;
}

export interface CoreValuesSheet {
  id: string;
  grade: CoreValuesGrade;
  band: CoreValueBand;
  taskName: string;
  date: string; // YYYY-MM-DD
  /** Optional linked Notebook & Exams assessment ID kept in sync when rubric marks are sharpened */
  linkedNotebookAssessmentId?: string;
  /** Map of studentKey -> indicator scores (1-5 each, 20 indicators = 100 pts = 20% CV weight) */
  entries: Record<string, CoreValuesStudentEntry>;
  createdAt: string;
  updatedAt: string;
}

export type ActiveTab =
  | 'submissions'
  | 'notebook'
  | 'history'
  | 'coreValues'
  | 'roster'
  | 'export'
  | 'hub';
