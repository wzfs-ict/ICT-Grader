import { GraderState, MarksLogRow, MasterStudent, SchoologyStudent } from '../types/grader';
import { parseUploadsLogCsv } from '../utils/parsers';
import { crossMapMasterList, normalizeAliasKey } from '../utils/matching';

/**
 * Create a clean empty workspace state.
 */
export function createEmptyState(): GraderState {
  return {
    version: 1,
    rosters: { G8: [], G9: [], G10: [] },
    rosterMeta: { G8: null, G9: null, G10: null },
    masterList: [],
    masterListFilename: null,
    aliases: {},
    uploadLogs: [],
    labGrades: {},
    taskMeta: {},
    notebookAssessments: [],
    marksLogRows: [],
    marksLogFilename: null,
    schoologyExports: {},
    lastUpdatedAt: new Date().toISOString(),
  };
}

/**
 * Generates a minimal valid single-page PDF Data URL so demo PDFs render inside the inline previewer.
 */
function buildMinimalDemoPdfDataUrl(title: string, subtitle: string, bodyLine: string): string {
  const esc = (s: string) =>
    s
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u00B7/g, '|')
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  const contentStream = [
    'BT',
    '/F1 18 Tf',
    '54 740 Td',
    `(${esc(title)}) Tj`,
    '/F1 11 Tf',
    '0 -26 Td',
    `(${esc(subtitle)}) Tj`,
    '0 -32 Td',
    `(${esc(bodyLine)}) Tj`,
    '0 -22 Td',
    '(Section 1: Overview of Database Normalization and Field Validation) Tj',
    '0 -18 Td',
    '(1. Primary key uniquely identifies every tour record: Tour_ID.) Tj',
    '0 -18 Td',
    '(2. Foreign key links Bookings table to Customer_ID without duplication.) Tj',
    '0 -18 Td',
    '(3. Calculated query displays total revenue sorted descending by region.) Tj',
    'ET',
  ].join('\n');

  const objects: string[] = [];
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objects.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n'
  );
  objects.push(
    `4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`
  );
  objects.push(
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  );

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return `data:application/pdf;base64,${btoa(pdf)}`;
}

export const DEMO_VIRTUAL_FILES: Record<
  string,
  { mimeType: string; text?: string; dataUrl?: string }
> = {
  'TOURS.pdf': {
    mimeType: 'application/pdf',
    dataUrl: buildMinimalDemoPdfDataUrl(
      'Unit 5 Database Report - World Heritage Tours',
      'Submitted by: Diane Jung (WZFS290117) | Grade 10 ICT',
      'Exported report verifying relational table joins, criteria filters, and summary totals.'
    ),
  },
  'unit5_queries.pdf': {
    mimeType: 'application/pdf',
    dataUrl: buildMinimalDemoPdfDataUrl(
      'Unit 5 SQL & Access Query Evidence',
      'Submitted by: Stephanie Petrariu | Grade 10 ICT',
      'Contains screenshots and field validation proofs for Tasks 5A, 5B, and 5C.'
    ),
  },
  'index.html': {
    mimeType: 'text/html',
    text: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>WZFS Eco Club — CSS Grid Showcase</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
    header { background: #1e3a8a; color: white; padding: 24px 32px; }
    main { max-width: 720px; margin: 28px auto; padding: 0 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .card { background: white; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; }
    h2 { margin-top: 0; font-size: 16px; color: #1e40af; }
    p { font-size: 14px; line-height: 1.5; color: #475569; }
  </style>
</head>
<body>
  <header>
    <h1 style="margin:0;font-size:22px;">Grade 8 CSS Work — Campus Solar Map</h1>
    <p style="margin:6px 0 0;opacity:0.85;font-size:13px;">Clean semantic HTML5 with responsive 2-column CSS Grid</p>
  </header>
  <main>
    <section class="card">
      <h2>North Lab Wing</h2>
      <p>18 rooftop solar panels generating 6.4 kW average daily power for the ICT computer labs.</p>
    </section>
    <section class="card">
      <h2>Library Atrium</h2>
      <p>Automated daylight sensors reduce lighting electricity usage by 34% across autumn term.</p>
    </section>
  </main>
</body>
</html>`,
  },
  'style.css': {
    mimeType: 'text/css',
    text: `/* Grade 8 — CSS Box Model & Grid Exercise */
:root {
  --brand-primary: #1d4ed8;
  --surface: #ffffff;
  --text-main: #0f172a;
}

.layout-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 1.25rem;
  padding: 1.5rem;
}

.info-panel {
  background: var(--surface);
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  padding: 1rem 1.25rem;
}
`,
  },
  'unit17_sort.py': {
    mimeType: 'text/plain',
    text: `# Grade 9 - Unit 17 - Task 01: Bubble Sort & Validation
def sort_lab_scores(scores):
    """Sort student lab scores ascending without mutating original list."""
    arr = list(scores)
    n = len(arr)
    for i in range(n):
        swapped = False
        for j in range(0, n - i - 1):
            if arr[j] > arr[j + 1]:
                arr[j], arr[j + 1] = arr[j + 1], arr[j]
                swapped = True
        if not swapped:
            break
    return arr

if __name__ == "__main__":
    sample = [88, 95, 72, 100, 81, 93]
    print("Original:", sample)
    print("Sorted:  ", sort_lab_scores(sample))
`,
  },
  'network_diagram.svg': {
    mimeType: 'image/svg+xml',
    dataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
          <rect width="640" height="360" fill="#0f172a"/>
          <text x="32" y="42" fill="#f8fafc" font-family="sans-serif" font-size="18" font-weight="600">Grade 9 — Star Topology Lab Diagram</text>
          <line x1="320" y1="180" x2="140" y2="110" stroke="#38bdf8" stroke-width="2.5"/>
          <line x1="320" y1="180" x2="500" y2="110" stroke="#38bdf8" stroke-width="2.5"/>
          <line x1="320" y1="180" x2="140" y2="270" stroke="#38bdf8" stroke-width="2.5"/>
          <line x1="320" y1="180" x2="500" y2="270" stroke="#38bdf8" stroke-width="2.5"/>
          <rect x="255" y="150" width="130" height="60" rx="8" fill="#1e40af" stroke="#60a5fa" stroke-width="2"/>
          <text x="320" y="185" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="13" font-weight="600">Core Switch</text>
          <rect x="80" y="85" width="110" height="44" rx="6" fill="#1e293b" stroke="#94a3b8"/>
          <text x="135" y="112" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="12">PC-01</text>
          <rect x="450" y="85" width="110" height="44" rx="6" fill="#1e293b" stroke="#94a3b8"/>
          <text x="505" y="112" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="12">PC-02</text>
          <rect x="80" y="248" width="110" height="44" rx="6" fill="#1e293b" stroke="#94a3b8"/>
          <text x="135" y="275" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="12">Printer</text>
          <rect x="450" y="248" width="110" height="44" rx="6" fill="#1e293b" stroke="#94a3b8"/>
          <text x="505" y="275" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="12">Lab Server</text>
        </svg>`
      ),
  },
  'Unit5_Reflection.docx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    text: 'Sample Word document binary placeholder for download testing.',
  },
};

const DEMO_UPLOADS_LOG_CSV = `2026-10-28 13:54:12,192.168.3.175,WZFS290117 - Diane (G10),TOURS.pdf,482910,Grade 10- Unit 5 Tasks
2026-10-28 13:56:04,192.168.3.142,Stephanie Petrariu G10,unit5_queries.pdf,354120,Grade 10- Unit 5 Tasks
2026-10-28 13:58:21,192.168.3.188,Zhiyuan Gemma 10,TOURS.pdf,419200,Grade 10- Unit 5 Tasks
2026-10-28 14:01:10,192.168.3.164,Yang Woon Seok G10,Unit5_Reflection.docx,94210,Grade 10- Unit 5 Tasks
2026-10-28 14:02:45,192.168.3.151,Robin W 10,unit5_queries.pdf,318400,Grade 10- Unit 5 Tasks
2026-10-28 14:05:33,192.168.3.175,Jung Diane,Unit5_Reflection.docx,88120,Grade 10- Unit 5 Tasks
2026-10-28 14:09:11,192.168.3.190,WZFS290122 - Chloe (G10),TOURS.pdf,502110,Grade 10- Unit 5 Tasks
2026-10-29 09:18:22,192.168.3.112,WZFS300201 - Ethan (G9),unit17_sort.py,2480,Grade 9 - Unit 17 - Task 01
2026-10-29 09:20:47,192.168.3.115,WZFS300204 - Mina (G9),network_diagram.svg,14200,Grade 9 - Unit 17 - Task 01
2026-10-29 09:23:05,192.168.3.119,Lucas Zhang G9,unit17_sort.py,2190,Grade 9 - Unit 17 - Task 01
2026-10-29 09:27:19,192.168.3.124,Seo-Yeon Kim 9,unit17_sort.py,2640,Grade 9 - Unit 17 - Task 01
2026-10-30 11:04:15,192.168.3.131,WZFS310301 - Noah (G8),index.html,4120,Grade 8 - CSS Work
2026-10-30 11:06:08,192.168.3.131,WZFS310301 - Noah (G8),style.css,1890,Grade 8 - CSS Work
2026-10-30 11:08:52,192.168.3.133,WZFS310305 - Hannah (G8),index.html,3950,Grade 8 - CSS Work
2026-10-30 11:12:40,192.168.3.137,Oliver Wu G8,index.html,4320,Grade 8 - CSS Work
2026-10-30 11:14:03,192.168.3.140,Sofia Lim 8,style.css,1740,Grade 8 - CSS Work`;

function makeStudent(
  grade: 'G8' | 'G9' | 'G10',
  firstName: string,
  lastName: string,
  uniqueUserId: string,
  username: string
): SchoologyStudent {
  const fullName = `${firstName} ${lastName}`;
  const missingUniqueId = uniqueUserId.trim() === '';
  const key = uniqueUserId
    ? `${grade}::${uniqueUserId}`
    : `${grade}::user_${username.toLowerCase()}`;

  return {
    key,
    grade,
    firstName,
    lastName,
    fullName,
    uniqueUserId,
    username,
    missingUniqueId,
  };
}

export function createDemoState(): GraderState {
  const rawRosters = {
    G10: [
      makeStudent('G10', 'Diane', 'Jung', 'WZFS290117', 'dianej'),
      makeStudent('G10', 'Stephanie', 'Petrariu', 'WZFS290104', 'stephaniep'),
      makeStudent('G10', 'Nathan', 'Yang', 'WZFS290108', 'nathany'),
      makeStudent('G10', 'Gemma', 'Lee', '', 'gemmalee'), // Missing Unique User ID!
      makeStudent('G10', 'Robin', 'Wang', '', 'robinw'), // Missing Unique User ID!
      makeStudent('G10', 'Chloe', 'Park', 'WZFS290122', 'chloep'),
      makeStudent('G10', 'Leo', 'Chen', 'WZFS290131', 'leoc'),
      makeStudent('G10', 'Maya', 'Lin', 'WZFS290135', 'mayal'),
    ],
    G9: [
      makeStudent('G9', 'Ethan', 'Cho', 'WZFS300201', 'ethanc'),
      makeStudent('G9', 'Mina', 'Park', 'WZFS300204', 'minap'),
      makeStudent('G9', 'Lucas', 'Zhang', 'WZFS300209', 'lucasz'),
      makeStudent('G9', 'Seo-Yeon', 'Kim', 'WZFS300214', 'seoyeonk'),
      makeStudent('G9', 'Daniel', 'Huang', '', 'danielh'), // Missing Unique User ID!
      makeStudent('G9', 'Aisha', 'Patel', 'WZFS300219', 'aishap'),
    ],
    G8: [
      makeStudent('G8', 'Noah', 'Kim', 'WZFS310301', 'noahk'),
      makeStudent('G8', 'Hannah', 'Tan', 'WZFS310305', 'hannaht'),
      makeStudent('G8', 'Oliver', 'Wu', 'WZFS310308', 'oliverw'),
      makeStudent('G8', 'Sofia', 'Lim', 'WZFS310312', 'sofial'),
      makeStudent('G8', 'Caleb', 'Shin', 'WZFS310315', 'calebs'),
      makeStudent('G8', 'Grace', 'Zhou', 'WZFS310319', 'gracez'),
    ],
  };

  const masterList: MasterStudent[] = [
    { grade: 'G10', newId: 'WZFS290117', fullName: 'Jung Diane', calledName: 'Diane', email: 'dianej@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290104', fullName: 'Petrariu Stephanie', calledName: 'Stephanie', email: 'stephaniep@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290108', fullName: 'Yang Woon Seok', calledName: 'Nathan', email: 'nathany@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290111', fullName: 'Lee Zhiyuan Gemma', calledName: 'Gemma', email: 'gemmalee@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290115', fullName: 'Wang Robin', calledName: 'Robin', email: 'robinw@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290122', fullName: 'Park Chloe', calledName: 'Chloe', email: 'chloep@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290131', fullName: 'Chen Leo', calledName: 'Leo', email: 'leoc@wzfs.edu.cn' },
    { grade: 'G10', newId: 'WZFS290135', fullName: 'Lin Maya', calledName: 'Maya', email: 'mayal@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300201', fullName: 'Cho Ethan', calledName: 'Ethan', email: 'ethanc@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300204', fullName: 'Park Mina', calledName: 'Mina', email: 'minap@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300209', fullName: 'Zhang Lucas', calledName: 'Lucas', email: 'lucasz@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300214', fullName: 'Kim Seo-Yeon', calledName: 'Seo-Yeon', email: 'seoyeonk@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300216', fullName: 'Huang Daniel', calledName: 'Daniel', email: 'danielh@wzfs.edu.cn' },
    { grade: 'G9', newId: 'WZFS300219', fullName: 'Patel Aisha', calledName: 'Aisha', email: 'aishap@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310301', fullName: 'Kim Noah', calledName: 'Noah', email: 'noahk@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310305', fullName: 'Tan Hannah', calledName: 'Hannah', email: 'hannaht@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310308', fullName: 'Wu Oliver', calledName: 'Oliver', email: 'oliverw@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310312', fullName: 'Lim Sofia', calledName: 'Sofia', email: 'sofial@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310315', fullName: 'Shin Caleb', calledName: 'Caleb', email: 'calebs@wzfs.edu.cn' },
    { grade: 'G8', newId: 'WZFS310319', fullName: 'Zhou Grace', calledName: 'Grace', email: 'gracez@wzfs.edu.cn' },
  ];

  const { rosters } = crossMapMasterList(rawRosters, masterList);

  const aliases: Record<string, string> = {
    [normalizeAliasKey('Zhiyuan Gemma 10')]: 'G10::user_gemmalee',
    [normalizeAliasKey('Yang Woon Seok G10')]: 'G10::WZFS290108',
  };

  const uploadLogs = parseUploadsLogCsv(DEMO_UPLOADS_LOG_CSV);

  const marksLogRows: MarksLogRow[] = [
    // G10 historical rows already in AY2026-27_Marks_Log.xlsx
    { Grade: 'G10', Student: 'Diane Jung', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 34, Out_of: 36, Notes: 'Strong subnetting accuracy' },
    { Grade: 'G10', Student: 'Stephanie Petrariu', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 31, Out_of: 36, Notes: '' },
    { Grade: 'G10', Student: 'Nathan Yang', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 29, Out_of: 36, Notes: '' },
    { Grade: 'G10', Student: 'Gemma Lee', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 33, Out_of: 36, Notes: 'Manual entry in Schoology' },
    { Grade: 'G10', Student: 'Robin Wang', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 27, Out_of: 36, Notes: '' },
    { Grade: 'G10', Student: 'Chloe Park', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 35, Out_of: 36, Notes: 'Top mark' },
    { Grade: 'G10', Student: 'Leo Chen', Category: 'Unit tests', Task: 'Unit 4 Networks Quiz', Date: '2026-10-12', Score: 26, Out_of: 36, Notes: '' },
    // Maya Lin intentionally missing Unit 4 Networks Quiz to show missing gap detection!
    { Grade: 'G10', Student: 'Diane Jung', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: 'Complete diagrams' },
    { Grade: 'G10', Student: 'Stephanie Petrariu', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: '' },
    { Grade: 'G10', Student: 'Nathan Yang', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: '' },
    { Grade: 'G10', Student: 'Gemma Lee', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: '' },
    { Grade: 'G10', Student: 'Chloe Park', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: '' },
    { Grade: 'G10', Student: 'Maya Lin', Category: 'Homework', Task: 'Notebook Check #1', Date: '2026-10-18', Score: 1, Out_of: 1, Notes: '' },
    // G9 historical rows
    { Grade: 'G9', Student: 'Ethan Cho', Category: 'Unit tests', Task: 'Unit 16 Logic Gates Test', Date: '2026-10-15', Score: 28, Out_of: 30, Notes: '' },
    { Grade: 'G9', Student: 'Mina Park', Category: 'Unit tests', Task: 'Unit 16 Logic Gates Test', Date: '2026-10-15', Score: 29, Out_of: 30, Notes: 'Clean truth tables' },
    { Grade: 'G9', Student: 'Lucas Zhang', Category: 'Unit tests', Task: 'Unit 16 Logic Gates Test', Date: '2026-10-15', Score: 24, Out_of: 30, Notes: '' },
    { Grade: 'G9', Student: 'Seo-Yeon Kim', Category: 'Unit tests', Task: 'Unit 16 Logic Gates Test', Date: '2026-10-15', Score: 27, Out_of: 30, Notes: '' },
    { Grade: 'G9', Student: 'Aisha Patel', Category: 'Unit tests', Task: 'Unit 16 Logic Gates Test', Date: '2026-10-15', Score: 30, Out_of: 30, Notes: 'Full marks' },
    // G8 historical rows
    { Grade: 'G8', Student: 'Noah Kim', Category: 'Core Values', Task: 'HTML Foundations Lab', Date: '2026-10-14', Score: 15, Out_of: 16, Notes: 'Rubric 15/16 -> 96%' },
    { Grade: 'G8', Student: 'Hannah Tan', Category: 'Core Values', Task: 'HTML Foundations Lab', Date: '2026-10-14', Score: 16, Out_of: 16, Notes: 'Rubric 16/16 -> 100%' },
    { Grade: 'G8', Student: 'Oliver Wu', Category: 'Core Values', Task: 'HTML Foundations Lab', Date: '2026-10-14', Score: 13, Out_of: 16, Notes: '' },
    { Grade: 'G8', Student: 'Sofia Lim', Category: 'Core Values', Task: 'HTML Foundations Lab', Date: '2026-10-14', Score: 14, Out_of: 16, Notes: '' },
    { Grade: 'G8', Student: 'Caleb Shin', Category: 'Core Values', Task: 'HTML Foundations Lab', Date: '2026-10-14', Score: 12, Out_of: 16, Notes: '' },
  ];

  return {
    version: 1,
    rosters,
    rosterMeta: {
      G8: {
        filename: 'Schoology_Grade8_ICT_2026.csv',
        importedAt: '2026-10-25T08:30:00.000Z',
        assignmentColumns: ['HTML Foundations Lab'],
      },
      G9: {
        filename: 'Schoology_Grade9_ICT_2026.csv',
        importedAt: '2026-10-25T08:32:00.000Z',
        assignmentColumns: ['Unit 16 Logic Gates Test'],
      },
      G10: {
        filename: 'Schoology_Grade10_IGCSE_ICT_2026.csv',
        importedAt: '2026-10-25T08:35:00.000Z',
        assignmentColumns: ['Unit 4 Networks Quiz', 'Notebook Check #1'],
      },
    },
    masterList,
    masterListFilename: 'WZFS_Master_Student_List_AY2627.xlsx',
    aliases,
    uploadLogs,
    labGrades: {
      'Grade 10- Unit 5 Tasks': {
        'G10::WZFS290117': {
          score100: 100,
          rubric: { completion: 4, problemSolving: 4, clarityNaming: 4, conductCollaboration: 4 },
          notes: 'Clean relational schema and well-named PDF report.',
          gradedAt: '2026-10-28T15:10:00.000Z',
        },
        'G10::WZFS290104': {
          score100: 93,
          rubric: { completion: 4, problemSolving: 3, clarityNaming: 4, conductCollaboration: 3 },
          notes: 'Solid query validation.',
          gradedAt: '2026-10-28T15:14:00.000Z',
        },
        'G10::user_gemmalee': {
          score100: 96,
          rubric: { completion: 4, problemSolving: 4, clarityNaming: 3, conductCollaboration: 4 },
          notes: 'Needs manual Schoology entry (missing Unique User ID).',
          gradedAt: '2026-10-28T15:18:00.000Z',
        },
        'G10::WZFS290108': {
          score100: 85,
          rubric: { completion: 3, problemSolving: 3, clarityNaming: 3, conductCollaboration: 3 },
          notes: '',
          gradedAt: '2026-10-28T15:22:00.000Z',
        },
        'G10::user_robinw': {
          score100: 89,
          rubric: { completion: 4, problemSolving: 3, clarityNaming: 3, conductCollaboration: 3 },
          notes: 'Needs manual Schoology entry.',
          gradedAt: '2026-10-28T15:25:00.000Z',
        },
        'G10::WZFS290122': {
          score100: 96,
          rubric: { completion: 4, problemSolving: 4, clarityNaming: 4, conductCollaboration: 3 },
          notes: '',
          gradedAt: '2026-10-28T15:29:00.000Z',
        },
      },
      'Grade 8 - CSS Work': {
        'G8::WZFS310301': {
          score100: 100,
          rubric: { completion: 4, problemSolving: 4, clarityNaming: 4, conductCollaboration: 4 },
          notes: 'Clean CSS Grid layout & external stylesheet.',
          gradedAt: '2026-10-30T12:10:00.000Z',
        },
        'G8::WZFS310305': {
          score100: 93,
          rubric: { completion: 4, problemSolving: 3, clarityNaming: 4, conductCollaboration: 3 },
          notes: '',
          gradedAt: '2026-10-30T12:12:00.000Z',
        },
      },
    },
    taskMeta: {
      'Grade 10- Unit 5 Tasks': {
        taskFolder: 'Grade 10- Unit 5 Tasks',
        grade: 'G10',
        displayName: 'Unit 5 Database Tasks',
        category: 'Core Values',
        date: '2026-10-28',
        mode: 'rubric',
      },
      'Grade 9 - Unit 17 - Task 01': {
        taskFolder: 'Grade 9 - Unit 17 - Task 01',
        grade: 'G9',
        displayName: 'Unit 17 - Task 01 (Algorithms)',
        category: 'Core Values',
        date: '2026-10-29',
        mode: 'quick',
      },
      'Grade 8 - CSS Work': {
        taskFolder: 'Grade 8 - CSS Work',
        grade: 'G8',
        displayName: 'CSS Grid Layout Work',
        category: 'Core Values',
        date: '2026-10-30',
        mode: 'rubric',
      },
    },
    notebookAssessments: [
      {
        id: 'nb_demo_g10_midterm',
        grade: 'G10',
        category: 'Mid Term/Final Exam',
        taskName: 'Midterm Practical Exam',
        date: '2026-11-02',
        outOf: 124,
        entries: {
          'G10::WZFS290117': { rawScore: 118, notes: 'Excellent spreadsheet formulas' },
          'G10::WZFS290104': { rawScore: 109, notes: '' },
          'G10::WZFS290108': { rawScore: 102, notes: '' },
          'G10::user_gemmalee': { rawScore: 114, notes: '' },
          'G10::user_robinw': { rawScore: 98, notes: '' },
          'G10::WZFS290122': { rawScore: 120, notes: 'Highest practical score' },
          'G10::WZFS290131': { rawScore: 91, notes: '' },
          'G10::WZFS290135': { rawScore: 105, notes: '' },
        },
        createdAt: '2026-11-02T10:00:00.000Z',
      },
    ],
    marksLogRows,
    marksLogFilename: 'AY2026-27_Marks_Log.xlsx',
    schoologyExports: {
      'G10::Unit 4 Networks Quiz': {
        exportedAt: '2026-10-13T09:15:00.000Z',
        filename: 'Schoology_Import_G10.csv',
      },
      'G10::Notebook Check #1': {
        exportedAt: '2026-10-19T11:00:00.000Z',
        filename: 'Schoology_Import_G10.csv',
      },
      'G9::Unit 16 Logic Gates Test': {
        exportedAt: '2026-10-16T10:40:00.000Z',
        filename: 'Schoology_Import_G9.csv',
      },
      'G8::HTML Foundations Lab': {
        exportedAt: '2026-10-15T14:20:00.000Z',
        filename: 'Schoology_Import_G8.csv',
      },
    },
    lastUpdatedAt: new Date().toISOString(),
  };
}
