import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ActiveSession, SftpEntry } from '../types';
import { FileIcon } from './FileIcons';
import {
  ChevronRight,
  Eye,
  EyeOff,
  FilePlus,
  FolderPlus,
  FolderTree,
  Heart,
  Link2,
  List,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Search,
  Upload,
  X
} from 'lucide-react';

interface Props {
  session: ActiveSession | null;
  activeEditorPath: string | null;
  followCwd: boolean;
  favorites: string[];
  refreshSignal: number;
  uploadRefresh?: { sessionId: string; dir: string; seq: number } | null;
  onStartUpload: (sessionId: string, localPaths: string[], targetDir: string) => void;
  onToggleFollowCwd: () => void;
  onOpenFile: (path: string) => void;
  onCdInTerminal: (dirPath: string) => void;
  onUpdateFavorites: (paths: string[]) => void;
  onDirEntriesLoaded: (dirPath: string, entries: SftpEntry[]) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface PromptState {
  title: string;
  placeholder: string;
  initial: string;
  onConfirm: (val: string) => Promise<void>;
}

interface UploadConfirmState {
  files: string[];
  targetDir: string;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}G`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)}K`;
  return `${bytes}B`;
}

const WIN_DRIVE_ROOT_RE = /^[A-Za-z]:\/*$/;

// Handles POSIX paths as well as Windows drive paths in forward-slash form ('C:/Users' -> 'C:/' -> '/').
function posixParent(p: string): string {
  if (WIN_DRIVE_ROOT_RE.test(p)) return '/';
  const clean = p.replace(/\/+$/, '');
  if (!clean || clean === '/') return '/';
  const idx = clean.lastIndexOf('/');
  if (idx <= 0) return '/';
  const head = clean.slice(0, idx);
  return WIN_DRIVE_ROOT_RE.test(head) ? head.replace(/\/*$/, '/') : head;
}

function posixJoin(dir: string, name: string): string {
  if (!dir || dir === '/') return '/' + name.replace(/^\/+/, '');
  if (WIN_DRIVE_ROOT_RE.test(dir)) return dir.replace(/\/*$/, '/') + name.replace(/^\/+/, '');
  return dir.replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '');
}

export const SftpSidebar: React.FC<Props> = ({
  session,
  activeEditorPath,
  followCwd,
  favorites,
  refreshSignal,
  uploadRefresh,
  onStartUpload,
  onToggleFollowCwd,
  onOpenFile,
  onCdInTerminal,
  onUpdateFavorites,
  onDirEntriesLoaded,
  onToast
}) => {
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree');
  const [showHidden, setShowHidden] = useState(true);
  const [rootPath, setRootPath] = useState('/root');
  const [pathInput, setPathInput] = useState('/root');
  const [filterText, setFilterText] = useState('');
  const [dirMap, setDirMap] = useState<Record<string, SftpEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(new Set());
  const [showFavMenu, setShowFavMenu] = useState(false);
  const [dragTargetDir, setDragTargetDir] = useState<string | null>(null);
  const [uploadConfirm, setUploadConfirm] = useState<UploadConfirmState | null>(null);
  const [uploadTargetInput, setUploadTargetInput] = useState('');
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; entry: SftpEntry } | null>(null);
  const [promptModal, setPromptModal] = useState<PromptState | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const onDirEntriesLoadedRef = useRef(onDirEntriesLoaded);
  const onToastRef = useRef(onToast);
  const lastRefreshSignalRef = useRef(refreshSignal);
  const lastUploadRefreshSeqRef = useRef(uploadRefresh?.seq || 0);
  const lastSessionIdRef = useRef<string | null>(null);
  const sessionIdRef = useRef(session?.id || null);
  const sessionConnectedRef = useRef(Boolean(session?.connected));
  const dirMapRef = useRef(dirMap);
  const expandedRef = useRef(expanded);
  const dragDepthRef = useRef(0);
  const autoExpandTimerRef = useRef<number | null>(null);
  const autoExpandPathRef = useRef<string | null>(null);
  const isSerial = session?.connectionType === 'serial';
  const isLocal = session?.connectionType === 'local';
  const isWinLocal = isLocal && window.aiterm?.platform === 'win32';

  onDirEntriesLoadedRef.current = onDirEntriesLoaded;
  onToastRef.current = onToast;
  sessionIdRef.current = session?.id || null;
  sessionConnectedRef.current = Boolean(session?.connected);
  dirMapRef.current = dirMap;
  expandedRef.current = expanded;

  const protoLabel = isSerial
    ? 'SERIAL'
    : isLocal
      ? 'LOCAL'
      : session?.fileProtocol === 'ftp'
      ? 'FTP'
      : session?.fileProtocol === 'scp'
        ? 'SCP'
        : 'SFTP';

  const loadDirectory = useCallback(async (targetPath: string) => {
    const sid = sessionIdRef.current;
    if (!sid || !sessionConnectedRef.current) return;
    setLoadingDirs((prev) => new Set(prev).add(targetPath));
    try {
      const list = await window.aiterm.sftpList(sid, targetPath);
      setDirMap((prev) => ({ ...prev, [targetPath]: list }));
      onDirEntriesLoadedRef.current(targetPath, list);
    } catch (err: any) {
      onToastRef.current(`读取目录失败 ${targetPath}: ${err?.message || err}`, 'error');
    } finally {
      setLoadingDirs((prev) => {
        const next = new Set(prev);
        next.delete(targetPath);
        return next;
      });
    }
  }, []);

  // Initial load on new SSH session & immediate sync whenever followCwd is ON (or re-enabled / reconnected!)
  useEffect(() => {
    if (!session || session.connectionType === 'serial') {
      setDirMap({});
      setExpanded(new Set());
      lastSessionIdRef.current = session?.id || null;
      return;
    }
    if (!session.connected) {
      // Keep existing tree visible during brief background auto-reconnect; clear only if switching to a brand new connecting tab
      if (lastSessionIdRef.current !== session.id) {
        setDirMap({});
        setExpanded(new Set());
        lastSessionIdRef.current = null;
      }
      return;
    }
    const target = session.cwd || '/';
    const isNewSession = lastSessionIdRef.current !== session.id;
    lastSessionIdRef.current = session.id;

    if (isNewSession || followCwd) {
      setRootPath(target);
      setPathInput(target);
      setExpanded(new Set([target]));
      loadDirectory(target);
    } else if (!dirMapRef.current[rootPath]) {
      loadDirectory(rootPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, session?.connected, session?.connectionType, session?.cwd, followCwd]);

  // Only refresh when refreshSignal genuinely increments (avoid re-firing on telemetry polls)
  useEffect(() => {
    if (refreshSignal > 0 && refreshSignal !== lastRefreshSignalRef.current) {
      lastRefreshSignalRef.current = refreshSignal;
      if (sessionConnectedRef.current && session?.connectionType !== 'serial') {
        loadDirectory(rootPath);
      }
    }
  }, [refreshSignal, rootPath, loadDirectory, session?.connectionType]);

  // Refresh the exact target directory (and rootPath if loaded) when a background upload completes
  useEffect(() => {
    if (!uploadRefresh || uploadRefresh.seq <= 0 || uploadRefresh.seq === lastUploadRefreshSeqRef.current) return;
    lastUploadRefreshSeqRef.current = uploadRefresh.seq;
    if (
      session?.id === uploadRefresh.sessionId &&
      sessionConnectedRef.current &&
      session?.connectionType !== 'serial'
    ) {
      loadDirectory(uploadRefresh.dir);
      if (uploadRefresh.dir !== rootPath && dirMapRef.current[rootPath]) {
        loadDirectory(rootPath);
      }
    }
  }, [uploadRefresh, session?.id, session?.connectionType, rootPath, loadDirectory]);

  const clearAutoExpandTimer = useCallback(() => {
    if (autoExpandTimerRef.current !== null) {
      window.clearTimeout(autoExpandTimerRef.current);
      autoExpandTimerRef.current = null;
    }
    autoExpandPathRef.current = null;
  }, []);

  const resetDragState = useCallback(() => {
    dragDepthRef.current = 0;
    setDragTargetDir(null);
    clearAutoExpandTimer();
  }, [clearAutoExpandTimer]);

  useEffect(() => {
    resetDragState();
    setUploadConfirm(null);
  }, [session?.id, session?.connected, resetDragState]);

  useEffect(() => {
    const closeMenus = () => {
      setCtxMenu(null);
      setShowFavMenu(false);
    };
    const handleGlobalDragEnd = () => {
      resetDragState();
    };
    window.addEventListener('click', closeMenus);
    window.addEventListener('dragend', handleGlobalDragEnd);
    return () => {
      window.removeEventListener('click', closeMenus);
      window.removeEventListener('dragend', handleGlobalDragEnd);
      clearAutoExpandTimer();
    };
  }, [resetDragState, clearAutoExpandTimer]);

  const navigateTo = (target: string) => {
    let clean = target.trim() || '/';
    if (isLocal) {
      clean = clean.replace(/\\/g, '/');
      if (/^[A-Za-z]:$/.test(clean)) clean += '/';
    }
    setRootPath(clean);
    setPathInput(clean);
    setExpanded(new Set([clean]));
    loadDirectory(clean);
  };

  const toggleExpand = async (dirPath: string) => {
    if (expanded.has(dirPath)) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.delete(dirPath);
        return next;
      });
    } else {
      setExpanded((prev) => new Set(prev).add(dirPath));
      if (!dirMap[dirPath]) {
        await loadDirectory(dirPath);
      }
    }
  };

  const openPrompt = (cfg: PromptState) => {
    setPromptValue(cfg.initial);
    setPromptModal(cfg);
  };

  const handleUploadToDir = async (targetDir: string) => {
    if (!session?.connected) return;
    const files = await window.aiterm.pickUploadFiles();
    if (!files.length) return;
    onStartUpload(session.id, files, targetDir);
  };

  const isFileDrag = (e: React.DragEvent): boolean => {
    const types = e.dataTransfer?.types;
    if (!types || types.length === 0) return true;
    return Array.from(types).includes('Files');
  };

  const scheduleAutoExpand = useCallback(
    (dirPath: string) => {
      if (expandedRef.current.has(dirPath)) {
        clearAutoExpandTimer();
        return;
      }
      if (autoExpandPathRef.current === dirPath) return;
      clearAutoExpandTimer();
      autoExpandPathRef.current = dirPath;
      autoExpandTimerRef.current = window.setTimeout(() => {
        autoExpandTimerRef.current = null;
        autoExpandPathRef.current = null;
        setExpanded((prev) => {
          if (prev.has(dirPath)) return prev;
          const next = new Set(prev);
          next.add(dirPath);
          return next;
        });
        if (!dirMapRef.current[dirPath]) {
          loadDirectory(dirPath);
        }
      }, 650);
    },
    [clearAutoExpandTimer, loadDirectory]
  );

  const handleRowDragOver = (e: React.DragEvent, targetDir: string, autoExpandDir?: string) => {
    if (!session?.connected || isSerial || !isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setDragTargetDir((prev) => (prev === targetDir ? prev : targetDir));
    if (autoExpandDir) {
      scheduleAutoExpand(autoExpandDir);
    } else {
      clearAutoExpandTimer();
    }
  };

  const handleDropToTarget = (e: React.DragEvent, targetDir: string) => {
    e.preventDefault();
    e.stopPropagation();
    resetDragState();
    if (!session?.connected || isSerial) return;
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;

    const localPaths: string[] = [];
    for (const f of files) {
      let localPath = '';
      try {
        localPath = window.aiterm?.getPathForFile?.(f) || '';
      } catch {
        localPath = '';
      }
      if (!localPath) {
        localPath = (f as any).path || '';
      }
      if (localPath) {
        localPaths.push(localPath);
      }
    }

    if (!localPaths.length) {
      onToast('无法获取拖拽文件的本地路径', 'warning');
      return;
    }

    setUploadTargetInput(targetDir);
    setUploadConfirm({
      files: localPaths,
      targetDir
    });
  };

  const handleConfirmUpload = useCallback(() => {
    if (!uploadConfirm || !session?.connected) return;
    const raw = uploadTargetInput.trim();
    if (!raw) return;
    let cleanTargetDir = raw.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
    if (/^[A-Za-z]:$/.test(cleanTargetDir)) cleanTargetDir += '/';
    const files = [...uploadConfirm.files];
    const sid = session.id;
    // Immediately close modal so foreground UI is NEVER blocked during upload!
    setUploadConfirm(null);
    onStartUpload(sid, files, cleanTargetDir);
  }, [uploadConfirm, session?.connected, session?.id, uploadTargetInput, onStartUpload]);

  useEffect(() => {
    if (!uploadConfirm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setUploadConfirm(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (uploadTargetInput.trim()) {
          handleConfirmUpload();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [uploadConfirm, uploadTargetInput, handleConfirmUpload]);

  const handleNewFile = (targetDir: string) => {
    if (!session?.connected) return;
    openPrompt({
      title: `在 ${targetDir} 新建文件`,
      placeholder: '例如：deploy.sh',
      initial: '',
      onConfirm: async (name) => {
        const full = posixJoin(targetDir, name.trim());
        await window.aiterm.sftpCreateFile(session.id, full);
        await loadDirectory(targetDir);
        onOpenFile(full);
        onToast(`已新建文件 ${name.trim()}`, 'success');
      }
    });
  };

  const handleNewFolder = (targetDir: string) => {
    if (!session?.connected) return;
    openPrompt({
      title: `在 ${targetDir} 新建文件夹`,
      placeholder: '例如：scripts',
      initial: '',
      onConfirm: async (name) => {
        const full = posixJoin(targetDir, name.trim());
        await window.aiterm.sftpMkdir(session.id, full);
        await loadDirectory(targetDir);
        onToast(`已新建文件夹 ${name.trim()}`, 'success');
      }
    });
  };

  const handleContextAction = async (act: string, entry: SftpEntry) => {
    if (!session?.connected) return;
    const parentDir = entry.type === 'dir' ? entry.path : posixParent(entry.path);
    setCtxMenu(null);
    try {
      if (act === 'edit' && entry.type === 'file') {
        onOpenFile(entry.path);
      } else if (act === 'cd') {
        onCdInTerminal(parentDir);
      } else if (act === 'copypath') {
        navigator.clipboard?.writeText(entry.path);
        onToast(`已复制路径：${entry.path}`, 'success');
      } else if (act === 'upload') {
        await handleUploadToDir(parentDir);
      } else if (act === 'download' && entry.type === 'file') {
        const savePath = await window.aiterm.pickDownloadPath(entry.name);
        if (!savePath) return;
        await window.aiterm.sftpDownload(session.id, entry.path, savePath);
        onToast(`下载完成：${entry.name}`, 'success');
      } else if (act === 'newfile') {
        handleNewFile(parentDir);
      } else if (act === 'newdir') {
        handleNewFolder(parentDir);
      } else if (act === 'rename') {
        openPrompt({
          title: `重命名 ${entry.name}`,
          placeholder: '输入新名称',
          initial: entry.name,
          onConfirm: async (newName) => {
            const pDir = posixParent(entry.path);
            const newPath = posixJoin(pDir, newName.trim());
            await window.aiterm.sftpRename(session.id, entry.path, newPath);
            await loadDirectory(pDir);
            onToast(`已重命名为 ${newName.trim()}`, 'success');
          }
        });
      } else if (act === 'chmod') {
        openPrompt({
          title: `修改权限 (chmod) · ${entry.name}`,
          placeholder: '八进制权限，如 755 或 644',
          initial: entry.type === 'dir' ? '755' : '644',
          onConfirm: async (modeStr) => {
            await window.aiterm.sftpChmod(session.id, entry.path, modeStr.trim());
            await loadDirectory(posixParent(entry.path));
            onToast(`已修改权限 chmod ${modeStr.trim()} ${entry.name}`, 'success');
          }
        });
      } else if (act === 'delete') {
        await window.aiterm.sftpDelete(session.id, entry.path, entry.type === 'dir');
        await loadDirectory(posixParent(entry.path));
        onToast(`已删除：${entry.name}`, 'warning');
      }
    } catch (err: any) {
      onToast(`操作失败：${err?.message || err}`, 'error');
    }
  };

  const renderTreeNodes = (dirPath: string, depth: number): React.ReactNode => {
    const entries = dirMap[dirPath] || [];
    const q = filterText.trim().toLowerCase();
    return entries
      .filter((e) => (showHidden || !e.name.startsWith('.')) && (!q || e.name.toLowerCase().includes(q)))
      .map((entry) => {
        const isDir = entry.type === 'dir';
        const isOpen = expanded.has(entry.path);
        const isSelected = activeEditorPath === entry.path;
        const dropTargetPath = isDir ? entry.path : posixParent(entry.path);
        const isDropTarget = isDir && dragTargetDir === entry.path;
        return (
          <React.Fragment key={entry.path}>
            <div
              data-entry-path={entry.path}
              data-entry-type={entry.type}
              data-drop-target={isDropTarget ? 'true' : undefined}
              onClick={() => (isDir ? toggleExpand(entry.path) : onOpenFile(entry.path))}
              onDragOver={(e) => handleRowDragOver(e, dropTargetPath, isDir && !isOpen ? entry.path : undefined)}
              onDrop={(e) => handleDropToTarget(e, dropTargetPath)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({
                  x: Math.min(window.innerWidth - 200, e.clientX),
                  y: Math.min(window.innerHeight - 300, e.clientY),
                  entry
                });
              }}
              title={`${entry.path}\n权限: ${entry.perm} · 大小: ${formatSize(entry.size)}`}
              style={{ paddingLeft: `${depth * 14 + 8}px` }}
              className={`group flex items-center justify-between gap-1 pr-2 py-[5px] rounded-md cursor-pointer text-[12.5px] transition-colors ${
                isDropTarget
                  ? 'bg-[#2ea043] text-white font-medium shadow-sm'
                  : isSelected
                    ? 'bg-[#3b82f6]/18 text-[#eceef1] font-medium'
                    : 'text-[#d8dce3] hover:bg-[#1e2026]'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {isDir ? (
                  <ChevronRight
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                      isDropTarget
                        ? 'text-white'
                        : isOpen
                          ? 'text-[#9a9fa8]'
                          : 'text-[#6e7480]'
                    } ${isOpen ? 'rotate-90' : ''}`}
                  />
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                <FileIcon name={entry.name} type={entry.type} open={isOpen} size={16} />
                <span className="truncate">{entry.name}</span>
                {entry.symlink && (
                  <span
                    className={`text-[11px] font-mono truncate ml-0.5 ${
                      isDropTarget ? 'text-white/80' : 'text-[#636873]'
                    }`}
                  >
                    → {entry.symlink}
                  </span>
                )}
              </div>
              {isDropTarget ? (
                <span className="flex items-center gap-1 shrink-0 text-[10px] text-white/95">
                  <Upload className="w-3.5 h-3.5" />
                </span>
              ) : (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCtxMenu({
                      x: Math.min(window.innerWidth - 200, e.clientX),
                      y: Math.min(window.innerHeight - 300, e.clientY),
                      entry
                    });
                  }}
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[#2a2d36] text-[#7a808c] hover:text-[#eceef1] shrink-0"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {isDir && isOpen && (
              loadingDirs.has(entry.path) ? (
                <div style={{ paddingLeft: `${(depth + 1) * 14 + 24}px` }} className="text-[11px] text-[#636873] py-1">
                  加载中...
                </div>
              ) : (
                renderTreeNodes(entry.path, depth + 1)
              )
            )}
          </React.Fragment>
        );
      });
  };

  const renderListView = () => {
    const entries = (dirMap[rootPath] || []).filter(
      (e) =>
        (showHidden || !e.name.startsWith('.')) &&
        (!filterText.trim() || e.name.toLowerCase().includes(filterText.trim().toLowerCase()))
    );
    return (
      <div className="space-y-0.5 px-1.5">
        <div className="grid grid-cols-12 px-2 py-1 text-[10px] text-[#636873] border-b border-[#26282e] font-mono">
          <span className="col-span-6">名称</span>
          <span className="col-span-3">权限</span>
          <span className="col-span-3 text-right">大小</span>
        </div>
        {rootPath !== '/' && (() => {
          const parentRoot = posixParent(rootPath);
          const isParentDropTarget = dragTargetDir === parentRoot;
          return (
            <div
              data-entry-path={parentRoot}
              data-entry-type="parent"
              data-drop-target={isParentDropTarget ? 'true' : undefined}
              onClick={() => navigateTo(parentRoot)}
              onDragOver={(e) => handleRowDragOver(e, parentRoot)}
              onDrop={(e) => handleDropToTarget(e, parentRoot)}
              className={`flex items-center justify-between px-2 py-1.5 text-xs font-mono rounded-md cursor-pointer transition-colors ${
                isParentDropTarget
                  ? 'bg-[#2ea043] text-white font-medium shadow-sm'
                  : 'text-[#7a808c] hover:bg-[#1e2026]'
              }`}
            >
              <span>.. (上一级目录)</span>
              {isParentDropTarget && <Upload className="w-3.5 h-3.5 text-white/95 shrink-0" />}
            </div>
          );
        })()}
        {entries.map((entry) => {
          const isDir = entry.type === 'dir';
          const dropTargetPath = isDir ? entry.path : posixParent(entry.path);
          const isDropTarget = isDir && dragTargetDir === entry.path;
          return (
            <div
              key={entry.path}
              data-entry-path={entry.path}
              data-entry-type={entry.type}
              data-drop-target={isDropTarget ? 'true' : undefined}
              onClick={() => (isDir ? navigateTo(entry.path) : onOpenFile(entry.path))}
              onDragOver={(e) => handleRowDragOver(e, dropTargetPath)}
              onDrop={(e) => handleDropToTarget(e, dropTargetPath)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({
                  x: Math.min(window.innerWidth - 200, e.clientX),
                  y: Math.min(window.innerHeight - 300, e.clientY),
                  entry
                });
              }}
              className={`grid grid-cols-12 items-center px-2 py-1.5 rounded-md cursor-pointer text-xs transition-colors ${
                isDropTarget
                  ? 'bg-[#2ea043] text-white font-medium shadow-sm'
                  : activeEditorPath === entry.path
                    ? 'bg-[#3b82f6]/18 text-[#eceef1] font-medium'
                    : 'text-[#d8dce3] hover:bg-[#1e2026]'
              }`}
            >
              <div className="col-span-6 flex items-center gap-1.5 min-w-0">
                <FileIcon name={entry.name} type={entry.type} size={15} />
                <span className="truncate">{entry.name}</span>
              </div>
              <div
                className={`col-span-3 font-mono text-[10px] truncate ${
                  isDropTarget ? 'text-white/85' : 'text-[#636873]'
                }`}
              >
                {entry.perm}
              </div>
              <div
                className={`col-span-3 font-mono text-[10px] text-right tabular-nums flex items-center justify-end ${
                  isDropTarget ? 'text-white/95' : 'text-[#7a808c]'
                }`}
              >
                {isDropTarget ? <Upload className="w-3.5 h-3.5" /> : isDir ? '-' : formatSize(entry.size)}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const toggleFavoriteCurrent = () => {
    if (favorites.includes(rootPath)) {
      onUpdateFavorites(favorites.filter((p) => p !== rootPath));
      onToast(`已取消收藏：${rootPath}`);
    } else {
      onUpdateFavorites([rootPath, ...favorites]);
      onToast(`已收藏当前目录：${rootPath}`, 'success');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 relative bg-[#141518]">
      {/* Header */}
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-semibold text-[#eceef1] tracking-tight">文件工作区</span>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-medium border ${
            protoLabel === 'FTP'
              ? 'bg-[#f59e0b]/12 border-[#f59e0b]/35 text-[#fbbf24]'
              : protoLabel === 'SCP'
                ? 'bg-[#3b82f6]/12 border-[#3b82f6]/35 text-[#60a5fa]'
                : 'bg-[#1b1c20] border-[#26282e] text-[#9a9fa8]'
          }`}
        >
          {protoLabel}
        </span>
      </div>

      {/* Icon Toolbar */}
      <div className="h-[32px] px-2 border-b border-[#26282e] flex items-center justify-between gap-0.5 shrink-0">
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => setViewMode('tree')}
            title="树状视图"
            className={`w-6 h-6 rounded flex items-center justify-center transition-colors ${
              viewMode === 'tree' ? 'text-[#eceef1] bg-[#22242a]' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode('list')}
            title="列表视图"
            className={`w-6 h-6 rounded flex items-center justify-center transition-colors ${
              viewMode === 'list' ? 'text-[#eceef1] bg-[#22242a]' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggleFollowCwd}
            title="跟随终端 cd 目录自动同步"
            className={`w-6 h-6 rounded flex items-center justify-center transition-colors ${
              followCwd ? 'text-[#3b82f6] bg-[#3b82f6]/12' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setShowHidden((v) => !v)}
            title="显示/隐藏点文件"
            className={`w-6 h-6 rounded flex items-center justify-center transition-colors ${
              showHidden ? 'text-[#eceef1] bg-[#22242a]' : 'text-[#7a808c] hover:bg-[#22242a] hover:text-[#eceef1]'
            }`}
          >
            {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex items-center gap-0.5 relative">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowFavMenu((v) => !v);
            }}
            title="收藏目录"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Heart className={`w-3.5 h-3.5 ${favorites.includes(rootPath) ? 'text-[#ef4444] fill-[#ef4444]' : ''}`} />
          </button>
          {showFavMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-7 w-52 rounded-lg bg-[#18191d] border border-[#2a2c34] shadow-xl py-1 z-30 text-xs"
            >
              <button
                onClick={() => {
                  toggleFavoriteCurrent();
                  setShowFavMenu(false);
                }}
                className="w-full text-left px-2.5 py-1.5 hover:bg-[#22242a] text-[#60a5fa] border-b border-[#26282e]"
              >
                {favorites.includes(rootPath) ? '取消收藏当前目录' : '+ 收藏当前目录'}
              </button>
              {favorites.length === 0 ? (
                <div className="px-2.5 py-2 text-[11px] text-[#636873]">暂无收藏目录</div>
              ) : (
                favorites.map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      navigateTo(p);
                      setShowFavMenu(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 hover:bg-[#22242a] font-mono truncate text-[#eceef1]"
                  >
                    {p}
                  </button>
                ))
              )}
            </div>
          )}

          <button
            onClick={() => handleUploadToDir(rootPath)}
            title="上传文件到当前目录"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleNewFile(rootPath)}
            title={isLocal ? '新建文件' : '新建远程文件'}
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <FilePlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => handleNewFolder(rootPath)}
            title={isLocal ? '新建文件夹' : '新建远程文件夹'}
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => loadDirectory(rootPath)}
            title="刷新当前目录"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDirs.has(rootPath) ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Editable Path Bar */}
      <div className="px-2.5 py-1.5 border-b border-[#26282e] bg-[#101114] flex items-center gap-1.5 text-xs font-mono shrink-0">
        <button
          onClick={() => setExpanded(new Set([rootPath]))}
          title="折叠所有子目录"
          className="text-[#636873] hover:text-[#eceef1] shrink-0"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>
        <input
          type="text"
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigateTo(pathInput);
          }}
          title={isLocal ? '直接输入绝对路径（如 /Users/me 或 C:/Users/me）按 Enter 跳转' : '直接输入绝对路径按 Enter 跳转'}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-xs font-mono text-[#d4d7de]"
        />
      </div>

      {/* Search Filter */}
      <div className="px-2 py-1.5 border-b border-[#26282e] shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 text-[#636873]" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="过滤当前目录..."
            className="w-full pl-7 pr-2 py-1 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] focus:outline-none text-xs text-[#eceef1] placeholder:text-[#555a66] transition-colors"
          />
        </div>
      </div>

      {session?.fileProtocolWarning && (
        <div className="mx-2 mt-2 p-2 rounded-md bg-[#f59e0b]/10 border border-[#f59e0b]/35 text-[11px] text-[#fbbf24] flex items-start gap-1.5 shrink-0">
          <svg className="w-3.5 h-3.5 shrink-0 mt-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span className="break-all">{session.fileProtocolWarning}</span>
        </div>
      )}

      {/* Tree / List Dropzone */}
      <div
        data-dropzone-root={rootPath}
        data-drop-target={dragTargetDir === rootPath ? 'true' : undefined}
        onDragEnter={(e) => {
          if (!session?.connected || isSerial || !isFileDrag(e)) return;
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragTargetDir((prev) => prev ?? rootPath);
        }}
        onDragOver={(e) => {
          if (!session?.connected || isSerial || !isFileDrag(e)) return;
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'copy';
          }
          setDragTargetDir((prev) => (prev === rootPath ? prev : rootPath));
          clearAutoExpandTimer();
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            resetDragState();
          }
        }}
        onDrop={(e) => handleDropToTarget(e, dragTargetDir || rootPath)}
        className={`flex-1 overflow-y-auto py-1.5 relative transition-shadow ${
          dragTargetDir === rootPath
            ? 'ring-2 ring-inset ring-[#2ea043]/75 bg-[#2ea043]/[0.04]'
            : ''
        }`}
      >
        {!session || !session.connected ? (
          <div className="text-xs text-[#636873] text-center px-5 py-12 leading-relaxed">
            {isLocal ? '本机终端连接后即可浏览、上传并在线编辑本地文件' : '连接服务器后即可通过 SFTP / SCP / FTP 浏览、上传并在线编辑远程文件'}
          </div>
        ) : isSerial ? (
          <div className="text-xs text-[#7a808c] text-center px-5 py-12 space-y-2 leading-relaxed">
            <div className="font-mono text-[#c084fc] font-medium">
              {session.serialConfig?.serialPort || session.host} · {session.serialConfig?.baudRate || 115200} bps
            </div>
            <div>当前为串口调试会话，远程文件树仅在 SSH (SFTP/SCP/FTP) 会话中可用</div>
          </div>
        ) : viewMode === 'list' ? (
          renderListView()
        ) : (
          <div className="space-y-[1px] px-1">
            {rootPath !== '/' && (() => {
              const parentRoot = posixParent(rootPath);
              const isParentDropTarget = dragTargetDir === parentRoot;
              return (
                <div
                  data-entry-path={parentRoot}
                  data-entry-type="parent"
                  data-drop-target={isParentDropTarget ? 'true' : undefined}
                  onClick={() => navigateTo(parentRoot)}
                  onDragOver={(e) => handleRowDragOver(e, parentRoot)}
                  onDrop={(e) => handleDropToTarget(e, parentRoot)}
                  className={`flex items-center justify-between px-3 py-1.5 text-xs font-mono rounded-md cursor-pointer transition-colors ${
                    isParentDropTarget
                      ? 'bg-[#2ea043] text-white font-medium shadow-sm'
                      : 'text-[#7a808c] hover:bg-[#1e2026] hover:text-[#eceef1]'
                  }`}
                >
                  <span>.. (返回上一级)</span>
                  {isParentDropTarget && <Upload className="w-3.5 h-3.5 text-white/95 shrink-0" />}
                </div>
              );
            })()}
            {renderTreeNodes(rootPath, 0)}
          </div>
        )}
      </div>

      {/* Follow Terminal Directory Checkbox Bar + Bottom Hint */}
      <div className="px-3 py-2 border-t border-[#26282e] bg-[#121317] flex items-center justify-between gap-2 shrink-0">
        <label
          title="勾选后：终端执行 cd 切换目录时，左侧文件树自动同步；取消后可自由浏览任意目录，重新勾选立即回到终端当前目录"
          className="flex items-center gap-2 cursor-pointer text-xs text-[#d4d7de] hover:text-[#eceef1] select-none"
        >
          <input
            type="checkbox"
            checked={followCwd}
            onChange={onToggleFollowCwd}
            className="w-3.5 h-3.5 rounded accent-[#3b82f6] cursor-pointer"
          />
          <span>跟随终端目录</span>
        </label>
        <button
          onClick={() => handleUploadToDir(rootPath)}
          disabled={!session?.connected || isSerial}
          className="text-[11px] text-[#60a5fa] hover:underline disabled:opacity-40 disabled:pointer-events-none"
        >
          拖拽/上传
        </button>
      </div>

      {/* Right-click Context Menu */}
      {ctxMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-50 w-48 rounded-lg bg-[#18191d] border border-[#2a2c34] shadow-2xl py-1 text-xs text-[#eceef1]"
        >
          {ctxMenu.entry.type === 'file' && (
            <button
              onClick={() => handleContextAction('edit', ctxMenu.entry)}
              className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
            >
              在线编辑 (VS Code 内核)
            </button>
          )}
          <button
            onClick={() => handleContextAction('cd', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            在终端 cd 到此目录
          </button>
          <button
            onClick={() => handleContextAction('copypath', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            {isLocal ? '复制完整路径' : '复制完整远程路径'}
          </button>
          <div className="my-1 border-t border-[#26282e]" />
          <button
            onClick={() => handleContextAction('upload', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            上传文件到此目录
          </button>
          {ctxMenu.entry.type === 'file' && (
            <button
              onClick={() => handleContextAction('download', ctxMenu.entry)}
              className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
            >
              下载到本地
            </button>
          )}
          <button
            onClick={() => handleContextAction('newfile', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            新建文件
          </button>
          <button
            onClick={() => handleContextAction('newdir', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            新建文件夹
          </button>
          <div className="my-1 border-t border-[#26282e]" />
          <button
            onClick={() => handleContextAction('rename', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            重命名
          </button>
          {!isWinLocal && (
            <button
              onClick={() => handleContextAction('chmod', ctxMenu.entry)}
              className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
            >
              修改权限 (chmod)
            </button>
          )}
          <button
            onClick={() => handleContextAction('delete', ctxMenu.entry)}
            className="w-full text-left px-3 py-1.5 hover:bg-[#ef4444]/15 text-[#f87171]"
          >
            删除
          </button>
        </div>
      )}

      {/* Clean Inline Prompt Modal */}
      {promptModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!promptValue.trim()) return;
              const fn = promptModal.onConfirm;
              const val = promptValue;
              setPromptModal(null);
              try {
                await fn(val);
              } catch (err: any) {
                onToast(`操作失败：${err?.message || err}`, 'error');
              }
            }}
            className="w-full max-w-sm rounded-xl bg-[#18191d] border border-[#2a2c34] shadow-2xl p-4 space-y-3 text-xs"
          >
            <div className="font-semibold text-[#eceef1]">{promptModal.title}</div>
            <input
              type="text"
              autoFocus
              value={promptValue}
              onChange={(e) => setPromptValue(e.target.value)}
              placeholder={promptModal.placeholder}
              className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none font-mono text-[#eceef1]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromptModal(null)}
                className="px-3 py-1.5 rounded-lg border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#eceef1]"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#3b82f6] hover:bg-[#2563eb] text-white font-medium"
              >
                确定
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Upload Confirmation Modal */}
      {uploadConfirm && (
        <div
          onClick={() => setUploadConfirm(null)}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="将下列文件上传到指定文件夹"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] rounded-xl bg-[#1e2028] border border-[#323642] shadow-2xl overflow-hidden text-xs"
          >
            <div className="px-5 py-3.5 border-b border-[#2c303c] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Upload className="w-4 h-4 text-[#2ea043] shrink-0" />
                <h3 className="text-[13.5px] font-semibold text-[#eceef1] truncate">
                  将下列文件上传到指定文件夹
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUploadConfirm(null)}
                title="关闭"
                className="p-1 rounded-md text-[#7a808c] hover:text-[#eceef1] hover:bg-[#2a2d38] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3.5">
              <div className="max-h-[140px] overflow-y-auto rounded-lg bg-[#15171d] border border-[#2c303c] px-3 py-2 space-y-1">
                {uploadConfirm.files.map((filePath, idx) => (
                  <div
                    key={`${filePath}-${idx}`}
                    className="font-mono text-[12px] text-[#e2e5ec] break-all leading-relaxed select-text"
                  >
                    {filePath}
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[#b9bfc9]">
                  目标文件夹:
                </label>
                <textarea
                  rows={3}
                  autoFocus
                  value={uploadTargetInput}
                  onChange={(e) => setUploadTargetInput(e.target.value)}
                  placeholder="/path/to/remote/folder"
                  className="w-full px-3 py-2 rounded-lg bg-[#1b1d23] border border-[#323642] focus:border-[#2ea043] focus:outline-none font-mono text-[12.5px] text-[#eceef1] placeholder:text-[#555a66] resize-none leading-relaxed transition-colors"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-[#191b22] border-t border-[#2c303c] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setUploadConfirm(null)}
                className="px-4 py-1.5 rounded-lg border border-[#323642] bg-[#232630] hover:bg-[#2b2f3b] text-[#d8dce3] hover:text-white transition-colors"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!uploadTargetInput.trim()}
                onClick={() => handleConfirmUpload()}
                className="px-4 py-1.5 rounded-lg bg-[#2ea043] hover:bg-[#3fb950] text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
