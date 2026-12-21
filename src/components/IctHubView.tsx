import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  ClipboardCopy,
  ExternalLink,
  FolderGit2,
  Globe,
  Mountain,
  Pencil,
  Plus,
  RotateCcw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { HubLink } from '../types/grader';

export const DEFAULT_HUB_LINKS: HubLink[] = [
  {
    id: 'leaderboard-vercel',
    title: 'Summit Trail Leaderboard (G2–G5)',
    subtitle: 'Junior School mountain trail, growth cards, mission setup & lesson log',
    url: 'https://leaderboard-ict.vercel.app/',
    category: 'classroom',
  },
  {
    id: 'lab-website-local',
    title: 'Lab Website (Local Server)',
    subtitle: 'Student file hand-in, today’s lesson files, local /board & teacher /admin on school LAN',
    url: 'http://ICT-office:8080',
    category: 'local',
    subLinks: [
      { label: 'Local /board', url: 'http://ICT-office:8080/board' },
      { label: 'Teacher /admin', url: 'http://ICT-office:8080/admin' },
    ],
  },
  {
    id: 'mrjoshua-resource-creator',
    title: 'Resource Creator & GitHub Sync',
    subtitle: 'Create lesson resources and sync between Lab Website resources and external Vercel site',
    url: 'https://mrjoshua.ai.studio/',
    category: 'creator',
  },
  {
    id: 'computing-study-guide',
    title: 'Computing Study Guide (WZFS Go)',
    subtitle: 'Computing & IGCSE revision guide and synced student resources on GitHub Pages',
    url: 'https://wzfs-ict.github.io/wzfsgo/',
    category: 'study',
  },
];

/**
 * Normalize user-entered URLs safely, allowing only http:// or https://.
 */
export function sanitizeHubUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    // Local hostnames / IPs with port default to http://; public domains default to https://
    const looksLocal =
      /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[a-z0-9-]+:\d+)/i.test(
        candidate
      );
    candidate = `${looksLocal ? 'http' : 'https'}://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString().replace(/\/$/, candidate.endsWith('/') ? '/' : '');
  } catch {
    return null;
  }
}

interface IctHubViewProps {
  links: HubLink[];
  onChangeLinks: (next: HubLink[]) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning') => void;
}

const CATEGORY_ICON: Record<HubLink['category'], React.ComponentType<{ className?: string }>> = {
  classroom: Mountain,
  local: Server,
  creator: FolderGit2,
  study: BookOpen,
  other: Globe,
};

const CATEGORY_LABEL: Record<HubLink['category'], string> = {
  classroom: 'Classroom App',
  local: 'Local LAN Server',
  creator: 'Resource & GitHub Sync',
  study: 'Study Resource',
  other: 'External Link',
};

export const IctHubView: React.FC<IctHubViewProps> = ({
  links,
  onChangeLinks,
  onNotify,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editCategory, setEditCategory] = useState<HubLink['category']>('other');

  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState<HubLink['category']>('other');

  const [localHostInput, setLocalHostInput] = useState(() => {
    const localLink = links.find((l) => l.id === 'lab-website-local');
    if (!localLink) return 'ICT-office:8080';
    return localLink.url.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  });

  const handleCopy = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1500);
      onNotify(`Copied ${url} to clipboard.`, 'success');
    } catch {
      onNotify('Clipboard copy blocked by browser.', 'warning');
    }
  };

  const handleUpdateLocalHost = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedHost = localHostInput
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/\/+$/, '');
    if (!cleanedHost) return;
    const base = sanitizeHubUrl(`http://${cleanedHost}`);
    if (!base) {
      onNotify('Enter a valid host like ICT-office:8080 or 192.168.1.50:8080.', 'warning');
      return;
    }
    const cleanBase = base.replace(/\/$/, '');
    const updated = links.map((item) =>
      item.id === 'lab-website-local'
        ? {
            ...item,
            url: cleanBase,
            subLinks: [
              { label: 'Local /board', url: `${cleanBase}/board` },
              { label: 'Teacher /admin', url: `${cleanBase}/admin` },
            ],
          }
        : item
    );
    onChangeLinks(updated);
    onNotify(`Updated local Lab Website links to ${cleanBase}.`, 'success');
  };

  const startEdit = (link: HubLink) => {
    setEditingId(link.id);
    setEditTitle(link.title);
    setEditSubtitle(link.subtitle);
    setEditUrl(link.url);
    setEditCategory(link.category);
  };

  const saveEdit = (id: string) => {
    const safeUrl = sanitizeHubUrl(editUrl);
    if (!editTitle.trim() || !safeUrl) {
      onNotify('Enter a valid title and http:// or https:// URL.', 'warning');
      return;
    }
    const cleanBase = safeUrl.replace(/\/$/, '');
    onChangeLinks(
      links.map((item) => {
        if (item.id !== id) return item;
        const nextSubLinks =
          item.id === 'lab-website-local'
            ? [
                { label: 'Local /board', url: `${cleanBase}/board` },
                { label: 'Teacher /admin', url: `${cleanBase}/admin` },
              ]
            : item.subLinks;
        return {
          ...item,
          title: editTitle.trim(),
          subtitle: editSubtitle.trim(),
          url: safeUrl,
          category: editCategory,
          subLinks: nextSubLinks,
        };
      })
    );
    if (id === 'lab-website-local') {
      setLocalHostInput(cleanBase.replace(/^https?:\/\//i, ''));
    }
    setEditingId(null);
    onNotify(`Saved changes to "${editTitle.trim()}".`, 'success');
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    const safeUrl = sanitizeHubUrl(newUrl);
    if (!newTitle.trim() || !safeUrl) {
      onNotify('Enter a valid site name and URL (e.g. https://... or ICT-office:8080).', 'warning');
      return;
    }
    const created: HubLink = {
      id: `hub_${Date.now()}`,
      title: newTitle.trim(),
      subtitle: newSubtitle.trim() || safeUrl,
      url: safeUrl,
      category: newCategory,
    };
    onChangeLinks([...links, created]);
    setNewTitle('');
    setNewSubtitle('');
    setNewUrl('');
    setNewCategory('other');
    setShowAddForm(false);
    onNotify(`Added "${created.title}" to ICT Hub.`, 'success');
  };

  const handleDelete = (id: string, title: string) => {
    onChangeLinks(links.filter((l) => l.id !== id));
    onNotify(`Removed "${title}" from ICT Hub.`, 'info');
  };

  const handleResetDefaults = () => {
    onChangeLinks(DEFAULT_HUB_LINKS);
    setLocalHostInput('ICT-office:8080');
    onNotify('Restored default WZFS ICT Hub links.', 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            WZFS ICT Hub — All Classroom &amp; Lab Sites
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            One launchpad for your Leaderboard, local Lab Website server, Study Guide, and grading workbench. Links stay pinned in the left sidebar too.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Site
          </button>
        </div>
      </div>

      {/* Add Site Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddLink}
          className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add a Site to ICT Hub
            </span>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Site Name
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Schoology Gradebook"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                URL
              </label>
              <input
                type="text"
                required
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://... or ICT-office:8080"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as HubLink['category'])}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="classroom">Classroom App</option>
                <option value="local">Local LAN Server</option>
                <option value="creator">Resource &amp; GitHub Sync</option>
                <option value="study">Study Resource</option>
                <option value="other">External Link</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Short Note
              </label>
              <input
                type="text"
                value={newSubtitle}
                onChange={(e) => setNewSubtitle(e.target.value)}
                placeholder="Optional description"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
            >
              Save Link
            </button>
          </div>
        </form>
      )}

      {/* Quick Local Server Switcher (ICT-office:8080 vs ICT-teacher:8080 vs IP) */}
      <form
        onSubmit={handleUpdateLocalHost}
        className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <Server className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            <strong className="text-slate-900 dark:text-slate-100">Local Lab Server Host:</strong>{' '}
            Switch between <code className="font-mono">ICT-office:8080</code>,{' '}
            <code className="font-mono">ICT-teacher:8080</code>, or a PC IP address on the school LAN.
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={localHostInput}
            onChange={(e) => setLocalHostInput(e.target.value)}
            placeholder="ICT-office:8080"
            className="w-44 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            Update Local Links
          </button>
        </div>
      </form>

      {/* Site Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
        {links.map((link) => {
          const Icon = CATEGORY_ICON[link.category] || Globe;
          const isEditing = editingId === link.id;

          return (
            <div
              key={link.id}
              className="flex flex-col justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              {isEditing ? (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="Site Name"
                    className="w-full px-2.5 py-1.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={editUrl}
                    onChange={(e) => setEditUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={editSubtitle}
                    onChange={(e) => setEditSubtitle(e.target.value)}
                    placeholder="Description"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as HubLink['category'])}
                      className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="classroom">Classroom App</option>
                      <option value="local">Local LAN Server</option>
                      <option value="creator">Resource &amp; GitHub Sync</option>
                      <option value="study">Study Resource</option>
                      <option value="other">External Link</option>
                    </select>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(link.id)}
                        className="px-3 py-1 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {CATEGORY_LABEL[link.category]}
                          </div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {link.title}
                          </h3>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(link)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md cursor-pointer"
                          title="Edit URL or title"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(link.id, link.title)}
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                          title="Remove link"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {link.subtitle}
                    </p>

                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {link.url}
                    </div>

                    {link.subLinks && link.subLinks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {link.subLinks.map((sub) => (
                          <a
                            key={sub.url}
                            href={sub.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                          >
                            {sub.label}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(link.id, link.url)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      title="Copy URL (useful for pushing to student PCs via Veyon)"
                    >
                      {copiedId === link.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="w-3.5 h-3.5" />
                          Copy URL
                        </>
                      )}
                    </button>

                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
                    >
                      Open Site
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
