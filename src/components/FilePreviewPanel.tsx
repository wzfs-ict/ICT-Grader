import React, { useEffect, useState } from 'react';
import {
  Code2,
  Download,
  Eye,
  FileCode,
  FileText,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { PreviewableFile } from '../types/grader';

interface FilePreviewPanelProps {
  file: PreviewableFile | null;
  onClose: () => void;
}

type FileKind = 'pdf' | 'image' | 'html' | 'code' | 'download';

function detectFileKind(filename: string, mimeType?: string): FileKind {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf' || mimeType === 'application/pdf') return 'pdf';
  if (
    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext) ||
    mimeType?.startsWith('image/')
  ) {
    return 'image';
  }
  if (['html', 'htm'].includes(ext) || mimeType === 'text/html') return 'html';
  if (
    [
      'txt',
      'css',
      'js',
      'jsx',
      'ts',
      'tsx',
      'py',
      'json',
      'csv',
      'md',
      'xml',
      'sql',
      'java',
      'c',
      'cpp',
      'log',
    ].includes(ext) ||
    mimeType?.startsWith('text/')
  ) {
    return 'code';
  }
  return 'download';
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const FilePreviewPanel: React.FC<FilePreviewPanelProps> = ({ file, onClose }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [htmlViewMode, setHtmlViewMode] = useState<'rendered' | 'source'>('rendered');
  const [loading, setLoading] = useState(false);

  const kind = file
    ? detectFileKind(file.filename, file.file?.type || file.demoContent?.mimeType)
    : 'download';

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setObjectUrl(null);
    setTextContent(null);
    setHtmlViewMode('rendered');

    if (!file) return;

    const load = async () => {
      setLoading(true);
      try {
        if (file.file) {
          if (kind === 'html' || kind === 'code') {
            const txt = await file.file.text();
            if (active) setTextContent(txt);
          } else {
            createdUrl = URL.createObjectURL(file.file);
            if (active) setObjectUrl(createdUrl);
          }
        } else if (file.demoContent) {
          if (file.demoContent.text !== undefined) {
            if (active) setTextContent(file.demoContent.text);
          }
          if (file.demoContent.dataUrl) {
            if (active) setObjectUrl(file.demoContent.dataUrl);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [file, kind]);

  if (!file) return null;

  const handleDownload = () => {
    if (file.file) {
      const url = URL.createObjectURL(file.file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    if (file.demoContent?.dataUrl) {
      const a = document.createElement('a');
      a.href = file.demoContent.dataUrl;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }

    if (file.demoContent?.text !== undefined) {
      const blob = new Blob([file.demoContent.text], {
        type: file.demoContent.mimeType || 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const hasBackingContent = Boolean(file.file || file.demoContent);

  return (
    <aside className="flex flex-col h-full border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {kind === 'image' ? (
              <ImageIcon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            ) : kind === 'code' || kind === 'html' ? (
              <FileCode className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            ) : (
              <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            )}
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {file.filename}
            </h3>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
            {file.studentName} · <span className="font-mono tabular-nums">{formatBytes(file.sizeBytes)}</span> ·{' '}
            <span className="font-mono tabular-nums">{file.timestamp}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {kind === 'html' && textContent !== null && (
            <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md mr-1">
              <button
                type="button"
                onClick={() => setHtmlViewMode('rendered')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded cursor-pointer ${
                  htmlViewMode === 'rendered'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Eye className="w-3 h-3" />
                Preview
              </button>
              <button
                type="button"
                onClick={() => setHtmlViewMode('source')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded cursor-pointer ${
                  htmlViewMode === 'source'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Code2 className="w-3 h-3" />
                Source
              </button>
            </div>
          )}

          {hasBackingContent && (
            <button
              type="button"
              onClick={handleDownload}
              className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Download file"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Preview Body */}
      <div className="flex-1 min-h-[420px] max-h-[680px] overflow-auto bg-slate-50 dark:bg-slate-950">
        {loading ? (
          <div className="h-full flex items-center justify-center p-8 text-sm text-slate-500">
            Loading preview...
          </div>
        ) : !hasBackingContent ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
            <FileText className="w-10 h-10 text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Log entry recorded, file binary not attached
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Connect the local <code className="font-mono">Submissions</code> folder containing{' '}
              <code className="font-mono">{file.taskFolder}/{file.filename}</code> to inspect this file inline.
            </p>
          </div>
        ) : kind === 'pdf' && objectUrl ? (
          <iframe
            src={objectUrl}
            title={file.filename}
            className="w-full h-full min-h-[540px] border-0 bg-white"
          />
        ) : kind === 'image' && objectUrl ? (
          <div className="p-4 flex items-center justify-center min-h-[420px]">
            <img
              src={objectUrl}
              alt={file.filename}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[600px] rounded-lg border border-slate-200 dark:border-slate-800 object-contain bg-white dark:bg-slate-900"
            />
          </div>
        ) : kind === 'html' && textContent !== null ? (
          htmlViewMode === 'rendered' ? (
            <iframe
              sandbox=""
              srcDoc={textContent}
              title={file.filename}
              className="w-full h-full min-h-[540px] border-0 bg-white"
            />
          ) : (
            <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 overflow-x-auto">
              {textContent.split('\n').map((line, i) => (
                <div key={i} className="table-row">
                  <span className="table-cell pr-4 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="table-cell whitespace-pre">{line}</span>
                </div>
              ))}
            </pre>
          )
        ) : kind === 'code' && textContent !== null ? (
          <pre className="p-4 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 overflow-x-auto">
            {textContent.split('\n').map((line, i) => (
              <div key={i} className="table-row">
                <span className="table-cell pr-4 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums">
                  {i + 1}
                </span>
                <span className="table-cell whitespace-pre">{line}</span>
              </div>
            ))}
          </pre>
        ) : (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
            <FileText className="w-10 h-10 text-slate-400 dark:text-slate-500 mb-3" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {file.filename}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Inline browser preview is not supported for this document format (e.g. DOCX / RTF). Download to open locally.
            </p>
            <button
              type="button"
              onClick={handleDownload}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download {file.filename}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
