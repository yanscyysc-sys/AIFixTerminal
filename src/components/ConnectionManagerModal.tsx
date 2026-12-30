import React, { useState, useEffect, useMemo } from 'react';
import { ConnectionType, FileProtocol, HostFolder, SavedHost } from '../types';
import { FileIcon } from './FileIcons';
import {
  ChevronRight,
  Copy,
  Cpu,
  Download,
  FolderPlus,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Search,
  Terminal,
  Trash2,
  Upload,
  X
} from 'lucide-react';

interface Props {
  open: boolean;
  hosts: SavedHost[];
  folders: HostFolder[];
  onClose: () => void;
  onConnectHost: (host: SavedHost) => void;
  onEditHost: (host: SavedHost) => void;
  onCreateHost: (folderId?: string | null, connType?: ConnectionType) => void;
  onSaveHosts: (hosts: SavedHost[]) => Promise<void>;
  onSaveFolders: (folders: HostFolder[]) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

type SortField = 'name' | 'host' | 'port' | 'username';

interface ClipboardState {
  mode: 'copy' | 'cut';
  host: SavedHost;
}

interface CtxMenuState {
  x: number;
  y: number;
  kind: 'root' | 'folder' | 'host';
  folder?: HostFolder;
  host?: SavedHost;
}

interface RenameState {
  kind: 'folder' | 'host' | 'new-folder';
  id?: string;
  parentId?: string | null;
  title: string;
  value: string;
}

const localHostSummary = (h: SavedHost): string => {
  const shell = h.localShell ? h.localShell.split(/[\\/]/).filter(Boolean).pop() || '默认 Shell' : '默认 Shell';
  return `${shell} · ${h.localCwd || '~'}`;
};

export const ConnectionManagerModal: React.FC<Props> = ({
  open,
  hosts,
  folders,
  onClose,
  onConnectHost,
  onEditHost,
  onCreateHost,
  onSaveHosts,
  onSaveFolders,
  onToast
}) => {
  const [search, setSearch] = useState('');
  const [protoFilter, setProtoFilter] = useState<'all' | 'serial' | FileProtocol>('all');
  const [showDeleted, setShowDeleted] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set(['__root__']));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [subMenu, setSubMenu] = useState<'new' | 'sort' | null>(null);
  const [renameModal, setRenameModal] = useState<RenameState | null>(null);
  const [traceState, setTraceState] = useState<{ host: string; loading: boolean; output: string } | null>(null);

  useEffect(() => {
    if (open) {
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        next.add('__root__');
        folders.forEach((f) => next.add(f.id));
        return next;
      });
    } else {
      setCtxMenu(null);
      setSubMenu(null);
    }
  }, [open, folders]);

  useEffect(() => {
    const close = () => {
      setCtxMenu(null);
      setSubMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const visibleFolders = useMemo(() => {
    return folders.filter((f) => showDeleted || !f.deleted);
  }, [folders, showDeleted]);

  const visibleHosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = hosts.filter((h) => {
      if (!showDeleted && h.deleted) return false;
      const isSerial = h.connectionType === 'serial';
      const isLocal = h.connectionType === 'local';
      if (protoFilter === 'serial' && !isSerial) return false;
      if (protoFilter === 'local' && !isLocal) return false;
      if (
        protoFilter !== 'all' &&
        protoFilter !== 'serial' &&
        protoFilter !== 'local' &&
        (isSerial || isLocal || (h.fileProtocol || 'sftp') !== protoFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        (isLocal && `${h.localShell || ''} ${h.localCwd || ''}`.toLowerCase().includes(q)) ||
        h.host.toLowerCase().includes(q) ||
        String(h.port).includes(q) ||
        h.username.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av || '').localeCompare(String(bv || ''), undefined, { numeric: true });
      return sortAsc ? cmp : -cmp;
    });
  }, [hosts, showDeleted, protoFilter, search, sortField, sortAsc]);

  if (!open) return null;

  const toggleFolder = (id: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    const all = new Set<string>(['__root__']);
    visibleFolders.forEach((f) => all.add(f.id));
    setExpandedFolders(all);
  };

  const collapseAll = () => {
    setExpandedFolders(new Set(['__root__']));
  };

  const handleApplySort = async (field: SortField) => {
    const nextAsc = sortField === field ? !sortAsc : true;
    setSortField(field);
    setSortAsc(nextAsc);
    setCtxMenu(null);
    const sorted = [...hosts].sort((a, b) => {
      const av = a[field];
      const bv = b[field];
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av || '').localeCompare(String(bv || ''), undefined, { numeric: true });
      return nextAsc ? cmp : -cmp;
    });
    await onSaveHosts(sorted);
    onToast(`已按${field === 'name' ? '名称' : field === 'host' ? '主机地址' : field === 'port' ? '端口' : '用户名'}排序`);
  };

  const handlePasteToFolder = async (targetFolderId: string | null) => {
    if (!clipboard) return;
    if (clipboard.mode === 'copy') {
      const cloned: SavedHost = {
        ...clipboard.host,
        id: `host-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${clipboard.host.name} - 副本`,
        folderId: targetFolderId,
        deleted: false
      };
      await onSaveHosts([cloned, ...hosts]);
      onToast(`已粘贴连接：${cloned.name}`, 'success');
    } else {
      const updated = hosts.map((h) =>
        h.id === clipboard.host.id ? { ...h, folderId: targetFolderId, deleted: false } : h
      );
      await onSaveHosts(updated);
      setClipboard(null);
      onToast(`已移动连接：${clipboard.host.name}`, 'success');
    }
    if (targetFolderId) {
      setExpandedFolders((prev) => new Set(prev).add(targetFolderId));
    }
  };

  const handleDeleteHost = async (h: SavedHost) => {
    if (h.deleted) {
      // Permanent delete when already soft-deleted
      await onSaveHosts(hosts.filter((x) => x.id !== h.id));
      onToast(`已彻底删除连接：${h.name}`, 'warning');
    } else {
      await onSaveHosts(hosts.map((x) => (x.id === h.id ? { ...x, deleted: true } : x)));
      onToast(`已删除连接「${h.name}」（勾选“显示已删除”可恢复）`, 'warning');
    }
  };

  const handleRestoreHost = async (h: SavedHost) => {
    await onSaveHosts(hosts.map((x) => (x.id === h.id ? { ...x, deleted: false } : x)));
    onToast(`已恢复连接：${h.name}`, 'success');
  };

  const handleDeleteFolder = async (f: HostFolder) => {
    if (f.deleted) {
      await onSaveFolders(folders.filter((x) => x.id !== f.id));
      await onSaveHosts(hosts.map((h) => (h.folderId === f.id ? { ...h, folderId: null } : h)));
      onToast(`已彻底删除文件夹：${f.name}`, 'warning');
    } else {
      await onSaveFolders(folders.map((x) => (x.id === f.id ? { ...x, deleted: true } : x)));
      onToast(`已删除文件夹「${f.name}」（勾选“显示已删除”可恢复）`, 'warning');
    }
  };

  const handleRestoreFolder = async (f: HostFolder) => {
    await onSaveFolders(folders.map((x) => (x.id === f.id ? { ...x, deleted: false } : x)));
    onToast(`已恢复文件夹：${f.name}`, 'success');
  };

  const handleTraceroute = async (targetHost: string) => {
    setTraceState({ host: targetHost, loading: true, output: '' });
    try {
      const out = await window.aiterm.traceroute(targetHost);
      setTraceState({ host: targetHost, loading: false, output: out });
    } catch (err: any) {
      setTraceState({ host: targetHost, loading: false, output: `路由追踪失败：${err?.message || err}` });
    }
  };

  const handleExport = async () => {
    const payload = {
      app: 'AITerminal',
      exportedAt: new Date().toISOString(),
      hostFolders: folders.filter((f) => !f.deleted),
      hosts: hosts.filter((h) => !h.deleted)
    };
    try {
      const res = await window.aiterm.saveJsonFile(
        `AITerminal-connections-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(payload, null, 2)
      );
      if (res.saved) {
        onToast(`已导出 ${payload.hosts.length} 条连接到 ${res.filePath}`, 'success');
      }
    } catch (err: any) {
      onToast(`导出失败：${err?.message || err}`, 'error');
    }
  };

  const handleImport = async () => {
    try {
      const raw = await window.aiterm.pickJsonFile();
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const importedFolders: HostFolder[] = Array.isArray(parsed.hostFolders) ? parsed.hostFolders : [];
      const importedHosts: SavedHost[] = Array.isArray(parsed.hosts)
        ? parsed.hosts
        : Array.isArray(parsed)
          ? parsed
          : [];
      if (!importedHosts.length && !importedFolders.length) {
        onToast('未在 JSON 中找到有效的连接配置', 'warning');
        return;
      }

      const existingFolderIds = new Set(folders.map((f) => f.id));
      const nextFolders = [
        ...folders,
        ...importedFolders.filter((f) => f && f.id && f.name && !existingFolderIds.has(f.id))
      ];
      const existingHostIds = new Set(hosts.map((h) => h.id));
      const addedHosts = importedHosts
        .filter((h) => h && h.host && h.username)
        .map((h) => ({
          ...h,
          id: existingHostIds.has(h.id) ? `host-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` : h.id || `host-${Date.now()}`,
          port: Number(h.port) || 22,
          authType: h.authType === 'privateKey' ? ('privateKey' as const) : ('password' as const)
        }));

      await onSaveFolders(nextFolders);
      await onSaveHosts([...addedHosts, ...hosts]);
      onToast(`已成功导入 ${addedHosts.length} 条主机配置`, 'success');
    } catch (err: any) {
      onToast(`导入失败：${err?.message || err}`, 'error');
    }
  };

  const openCtx = (e: React.MouseEvent, payload: Omit<CtxMenuState, 'x' | 'y'>) => {
    e.preventDefault();
    e.stopPropagation();
    setSubMenu(null);
    setCtxMenu({
      x: Math.min(window.innerWidth - 210, e.clientX),
      y: Math.min(window.innerHeight - 380, e.clientY),
      ...payload
    });
  };

  const renderHostRow = (h: SavedHost, depth: number) => {
    const isSel = selectedId === h.id;
    const isCut = clipboard?.mode === 'cut' && clipboard.host.id === h.id;
    const isSerial = h.connectionType === 'serial';
    const isLocal = h.connectionType === 'local';
    const proto = isSerial ? 'SERIAL' : isLocal ? 'LOCAL' : (h.fileProtocol || 'sftp').toUpperCase();
    return (
      <div
        key={h.id}
        onClick={() => setSelectedId(h.id)}
        onDoubleClick={() => {
          if (h.deleted) return;
          onClose();
          onConnectHost(h);
        }}
        onContextMenu={(e) => {
          setSelectedId(h.id);
          openCtx(e, { kind: 'host', host: h });
        }}
        className={`grid grid-cols-12 items-center px-3 py-1.5 text-xs cursor-pointer transition-colors border-b border-[#1c1e24]/60 ${
          isSel ? 'bg-[#3b82f6]/20 text-[#eceef1]' : 'hover:bg-[#1e2027] text-[#d8dce3]'
        } ${h.deleted ? 'opacity-45 line-through' : ''} ${isCut ? 'opacity-50' : ''}`}
      >
        <div
          style={{ paddingLeft: `${depth * 18}px` }}
          className="col-span-4 flex items-center gap-2 min-w-0 pr-2"
        >
          <span className="w-4 h-4 rounded bg-[#1b1c20] border border-[#2a2c34] flex items-center justify-center shrink-0">
            {isSerial ? (
              <Cpu className="w-2.5 h-2.5 text-[#c084fc]" />
            ) : isLocal ? (
              <Terminal className="w-2.5 h-2.5 text-[#86efac]" />
            ) : (
              <Terminal className="w-2.5 h-2.5 text-[#34d399]" />
            )}
          </span>
          <span className="truncate font-medium">{h.name}</span>
          {h.deleted && (
            <span className="px-1 rounded bg-[#ef4444]/15 text-[#f87171] text-[10px] no-underline shrink-0">已删除</span>
          )}
        </div>
        <div className="col-span-3 font-mono text-[11.5px] text-[#9a9fa8] truncate pr-2">
          {isSerial ? h.serialPort || h.host : isLocal ? localHostSummary(h) : h.host}
        </div>
        <div className="col-span-1 font-mono text-[11.5px] text-[#7a808c] tabular-nums">
          {isSerial ? h.baudRate || 115200 : isLocal ? '—' : h.port}
        </div>
        <div className="col-span-2 font-mono text-[11.5px] text-[#9a9fa8] truncate">{h.username}</div>
        <div className="col-span-2 flex items-center justify-end gap-1.5">
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
              isSerial
                ? 'bg-[#c084fc]/15 border-[#c084fc]/40 text-[#d8b4fe]'
                : isLocal
                  ? 'bg-[#86efac]/12 border-[#86efac]/35 text-[#86efac]'
                  : proto === 'FTP'
                  ? 'bg-[#f59e0b]/12 border-[#f59e0b]/35 text-[#fbbf24]'
                  : proto === 'SCP'
                    ? 'bg-[#3b82f6]/12 border-[#3b82f6]/35 text-[#60a5fa]'
                    : 'bg-[#18191d] border-[#26282e] text-[#9a9fa8]'
            }`}
          >
            {proto}
          </span>
          {!h.deleted && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                onConnectHost(h);
              }}
              title="连接"
              className="p-1 rounded hover:bg-[#3b82f6] hover:text-white text-[#60a5fa] transition-colors"
            >
              <Play className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  };

  const validFolderIds = new Set(visibleFolders.map((f) => f.id));
  const rootHosts = visibleHosts.filter((h) => !h.folderId || !validFolderIds.has(h.folderId));
  const rootExpanded = expandedFolders.has('__root__');

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-[780px] h-[78vh] rounded-xl bg-[#16171b] border border-[#2c2e36] shadow-[0_24px_64px_rgba(0,0,0,0.8)] overflow-hidden flex flex-col">
        {/* Title Bar */}
        <div className="h-10 px-4 bg-[#141518] border-b border-[#26282e] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#eceef1]">
            <Terminal className="w-4 h-4 text-[#3b82f6]" />
            <span>连接管理器</span>
            <span className="text-[11px] font-normal text-[#636873] font-mono tabular-nums">
              ({hosts.filter((h) => !h.deleted).length} 台主机)
            </span>
          </div>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-md hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Toolbar (mirrors FinalShell Connection Manager top toolbar!) */}
        <div className="px-3 py-2 bg-[#141518] border-b border-[#26282e] flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onCreateHost(null)}
              title="新建服务器连接"
              className="px-2.5 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white font-medium flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新建连接</span>
            </button>
            <button
              onClick={() =>
                setRenameModal({
                  kind: 'new-folder',
                  parentId: null,
                  title: '新建分组文件夹',
                  value: ''
                })
              }
              title="新建分组文件夹"
              className="px-2 py-1.5 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#d4d7de] flex items-center gap-1 transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#dcb054]" />
              <span>新建文件夹</span>
            </button>
            <button
              onClick={expandAll}
              title="展开全部文件夹"
              className="w-7 h-7 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={collapseAll}
              title="折叠全部文件夹"
              className="w-7 h-7 rounded-md border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center justify-center"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <label className="flex items-center gap-1.5 ml-1.5 cursor-pointer text-[#9a9fa8] select-none">
              <input
                type="checkbox"
                checked={showDeleted}
                onChange={(e) => setShowDeleted(e.target.checked)}
                className="accent-[#3b82f6]"
              />
              <span>显示已删除</span>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#636873]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索名称 / IP / 用户名..."
                className="w-44 pl-7 pr-2.5 py-1 rounded-md bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-xs text-[#eceef1] placeholder:text-[#555a66]"
              />
            </div>
            <select
              value={protoFilter}
              onChange={(e) => setProtoFilter(e.target.value as 'all' | 'serial' | FileProtocol)}
              className="px-2 py-1 rounded-md bg-[#101114] border border-[#26282e] text-xs text-[#d4d7de] outline-none"
            >
              <option value="all">全部</option>
              <option value="sftp">SFTP</option>
              <option value="scp">SCP</option>
              <option value="ftp">FTP</option>
              <option value="serial">串口 (COM)</option>
              <option value="local">本机终端 (LOCAL)</option>
            </select>
          </div>
        </div>

        {/* Column Headers */}
        <div className="grid grid-cols-12 px-3 py-1.5 bg-[#121317] border-b border-[#26282e] text-[11px] font-medium text-[#7a808c] select-none shrink-0">
          <button onClick={() => handleApplySort('name')} className="col-span-4 text-left hover:text-[#eceef1]">
            名称 {sortField === 'name' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
          <button onClick={() => handleApplySort('host')} className="col-span-3 text-left hover:text-[#eceef1]">
            主机地址 {sortField === 'host' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
          <button onClick={() => handleApplySort('port')} className="col-span-1 text-left hover:text-[#eceef1]">
            端口 {sortField === 'port' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
          <button onClick={() => handleApplySort('username')} className="col-span-2 text-left hover:text-[#eceef1]">
            用户名 {sortField === 'username' ? (sortAsc ? '↑' : '↓') : ''}
          </button>
          <span className="col-span-2 text-right">协议 / 操作</span>
        </div>

        {/* Tree Table Body */}
        <div
          onContextMenu={(e) => openCtx(e, { kind: 'root' })}
          className="flex-1 overflow-y-auto bg-[#101114] select-none"
        >
          {/* Root Node: 连接 */}
          <div
            onClick={() => toggleFolder('__root__')}
            onContextMenu={(e) => openCtx(e, { kind: 'root' })}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#eceef1] hover:bg-[#1a1c22] cursor-pointer border-b border-[#1c1e24]/60"
          >
            <ChevronRight
              className={`w-3.5 h-3.5 text-[#7a808c] transition-transform ${rootExpanded ? 'rotate-90' : ''}`}
            />
            <FileIcon name="连接" type="dir" open={rootExpanded} size={15} />
            <span>连接</span>
          </div>

          {rootExpanded && (
            <>
              {/* Custom Folders */}
              {visibleFolders.map((folder) => {
                const isOpen = expandedFolders.has(folder.id);
                const folderHosts = visibleHosts.filter((h) => h.folderId === folder.id);
                return (
                  <React.Fragment key={folder.id}>
                    <div
                      onClick={() => {
                        setSelectedId(folder.id);
                        toggleFolder(folder.id);
                      }}
                      onContextMenu={(e) => {
                        setSelectedId(folder.id);
                        openCtx(e, { kind: 'folder', folder });
                      }}
                      className={`flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer border-b border-[#1c1e24]/60 transition-colors ${
                        selectedId === folder.id ? 'bg-[#3b82f6]/18 text-[#eceef1]' : 'hover:bg-[#1a1c22] text-[#d8dce3]'
                      } ${folder.deleted ? 'opacity-45 line-through' : ''}`}
                    >
                      <div style={{ paddingLeft: '18px' }} className="flex items-center gap-1.5 min-w-0">
                        <ChevronRight
                          className={`w-3.5 h-3.5 text-[#7a808c] transition-transform shrink-0 ${isOpen ? 'rotate-90' : ''}`}
                        />
                        <FileIcon name={folder.name} type="dir" open={isOpen} size={15} />
                        <span className="truncate font-medium">{folder.name}</span>
                        <span className="text-[10px] font-mono text-[#636873]">({folderHosts.length})</span>
                      </div>
                    </div>
                    {isOpen && folderHosts.map((h) => renderHostRow(h, 2))}
                  </React.Fragment>
                );
              })}

              {/* Uncategorized Root Hosts */}
              {rootHosts.map((h) => renderHostRow(h, 1))}

              {visibleFolders.length === 0 && visibleHosts.length === 0 && (
                <div className="py-12 text-center text-xs text-[#636873]">
                  暂无匹配的服务器连接，右键空白处或点击「新建连接」添加
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Status & Import/Export Shortcuts */}
        <div className="px-4 py-2 bg-[#141518] border-t border-[#26282e] flex items-center justify-between text-[11px] text-[#7a808c] shrink-0">
          <span>双击主机直接连接 · 右键支持编辑 / 复制剪切粘贴 / 路由追踪 / 导入导出</span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleImport}
              className="px-2 py-1 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center gap-1"
            >
              <Upload className="w-3 h-3" />
              <span>导入</span>
            </button>
            <button
              onClick={handleExport}
              className="px-2 py-1 rounded hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1] flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              <span>导出</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full Right-Click Context Menu */}
      {ctxMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="fixed z-[60] w-44 rounded-lg bg-[#18191d] border border-[#2e313a] shadow-[0_14px_40px_rgba(0,0,0,0.8)] py-1 text-xs text-[#eceef1]"
        >
          {ctxMenu.kind === 'host' && ctxMenu.host && (
            <>
              <button
                disabled={ctxMenu.host.deleted}
                onClick={() => {
                  const h = ctxMenu.host!;
                  setCtxMenu(null);
                  onClose();
                  onConnectHost(h);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#3b82f6]/20 hover:text-[#93c5fd] font-medium disabled:opacity-40"
              >
                连接
              </button>
              <button
                onClick={() => {
                  const h = ctxMenu.host!;
                  setCtxMenu(null);
                  onEditHost(h);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                编辑
              </button>
              <button
                onClick={() => {
                  const h = ctxMenu.host!;
                  setCtxMenu(null);
                  setRenameModal({ kind: 'host', id: h.id, title: `重命名连接`, value: h.name });
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                重命名
              </button>
              <div className="my-1 border-t border-[#26282e]" />
              <button
                onClick={() => {
                  const h = ctxMenu.host!;
                  setClipboard({ mode: 'copy', host: h });
                  setCtxMenu(null);
                  onToast(`已复制连接：${h.name}`);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                复制
              </button>
              <button
                onClick={() => {
                  const h = ctxMenu.host!;
                  setClipboard({ mode: 'cut', host: h });
                  setCtxMenu(null);
                  onToast(`已剪切连接：${h.name}（右键目标文件夹可粘贴）`);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                剪切
              </button>
              <button
                disabled={!clipboard}
                onClick={() => {
                  const targetDir = ctxMenu.host?.folderId || null;
                  setCtxMenu(null);
                  handlePasteToFolder(targetDir);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] disabled:opacity-35 disabled:pointer-events-none"
              >
                粘贴
              </button>
              <div className="my-1 border-t border-[#26282e]" />
              <button
                onClick={() => {
                  const h = ctxMenu.host!;
                  setCtxMenu(null);
                  handleDeleteHost(h);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#ef4444]/15 text-[#f87171]"
              >
                {ctxMenu.host.deleted ? '彻底删除' : '删除'}
              </button>
              <button
                disabled={!ctxMenu.host.deleted}
                onClick={() => {
                  const h = ctxMenu.host!;
                  setCtxMenu(null);
                  handleRestoreHost(h);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] text-[#4ade80] disabled:opacity-35 disabled:pointer-events-none"
              >
                恢复
              </button>
              <div className="my-1 border-t border-[#26282e]" />
              <button
                onClick={() => {
                  const addr = `${ctxMenu.host!.host}:${ctxMenu.host!.port}`;
                  navigator.clipboard?.writeText(ctxMenu.host!.host);
                  setCtxMenu(null);
                  onToast(`已复制地址：${ctxMenu.host!.host} (${addr})`, 'success');
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] flex items-center gap-1.5"
              >
                <Copy className="w-3 h-3 text-[#7a808c]" />
                <span>复制地址</span>
              </button>
              <button
                onClick={() => {
                  const hostIp = ctxMenu.host!.host;
                  setCtxMenu(null);
                  handleTraceroute(hostIp);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                路由追踪
              </button>
              <div className="my-1 border-t border-[#26282e]" />
            </>
          )}

          {ctxMenu.kind === 'folder' && ctxMenu.folder && (
            <>
              <button
                onClick={() => {
                  const f = ctxMenu.folder!;
                  setCtxMenu(null);
                  setRenameModal({ kind: 'folder', id: f.id, title: '重命名文件夹', value: f.name });
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                重命名
              </button>
              <button
                disabled={!clipboard}
                onClick={() => {
                  const fid = ctxMenu.folder!.id;
                  setCtxMenu(null);
                  handlePasteToFolder(fid);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] disabled:opacity-35 disabled:pointer-events-none"
              >
                粘贴到此文件夹
              </button>
              <div className="my-1 border-t border-[#26282e]" />
              <button
                onClick={() => {
                  const f = ctxMenu.folder!;
                  setCtxMenu(null);
                  handleDeleteFolder(f);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#ef4444]/15 text-[#f87171] flex items-center gap-1.5"
              >
                <Trash2 className="w-3 h-3" />
                <span>{ctxMenu.folder.deleted ? '彻底删除文件夹' : '删除文件夹'}</span>
              </button>
              <button
                disabled={!ctxMenu.folder.deleted}
                onClick={() => {
                  const f = ctxMenu.folder!;
                  setCtxMenu(null);
                  handleRestoreFolder(f);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] text-[#4ade80] disabled:opacity-35 disabled:pointer-events-none"
              >
                恢复文件夹
              </button>
              <div className="my-1 border-t border-[#26282e]" />
            </>
          )}

          {ctxMenu.kind === 'root' && clipboard && (
            <>
              <button
                onClick={() => {
                  setCtxMenu(null);
                  handlePasteToFolder(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
              >
                粘贴到根目录
              </button>
              <div className="my-1 border-t border-[#26282e]" />
            </>
          )}

          {/* Submenu: 新建 */}
          <div className="relative" onMouseEnter={() => setSubMenu('new')}>
            <button className="w-full px-3 py-1.5 hover:bg-[#22242a] flex items-center justify-between">
              <span>新建</span>
              <ChevronRight className="w-3 h-3 text-[#7a808c]" />
            </button>
            {subMenu === 'new' && (
              <div className="absolute left-full top-0 ml-1 w-36 rounded-lg bg-[#18191d] border border-[#2e313a] shadow-2xl py-1">
                <button
                  onClick={() => {
                    const fid = ctxMenu.kind === 'folder' ? ctxMenu.folder?.id : ctxMenu.host?.folderId || null;
                    setCtxMenu(null);
                    onCreateHost(fid, 'ssh');
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
                >
                  新建 SSH 连接
                </button>
                <button
                  onClick={() => {
                    const fid = ctxMenu.kind === 'folder' ? ctxMenu.folder?.id : ctxMenu.host?.folderId || null;
                    setCtxMenu(null);
                    onCreateHost(fid, 'serial');
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] text-[#d8b4fe]"
                >
                  新建串口连接
                </button>
                <button
                  onClick={() => {
                    const fid = ctxMenu.kind === 'folder' ? ctxMenu.folder?.id : ctxMenu.host?.folderId || null;
                    setCtxMenu(null);
                    onCreateHost(fid, 'local');
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] text-[#86efac]"
                >
                  新建本机终端
                </button>
                <button
                  onClick={() => {
                    setCtxMenu(null);
                    setRenameModal({ kind: 'new-folder', parentId: null, title: '新建分组文件夹', value: '' });
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
                >
                  新建文件夹
                </button>
              </div>
            )}
          </div>

          {/* Submenu: 排序 */}
          <div className="relative" onMouseEnter={() => setSubMenu('sort')}>
            <button className="w-full px-3 py-1.5 hover:bg-[#22242a] flex items-center justify-between">
              <span>排序</span>
              <ChevronRight className="w-3 h-3 text-[#7a808c]" />
            </button>
            {subMenu === 'sort' && (
              <div className="absolute left-full top-0 ml-1 w-36 rounded-lg bg-[#18191d] border border-[#2e313a] shadow-2xl py-1">
                <button onClick={() => handleApplySort('name')} className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]">
                  按名称排序
                </button>
                <button onClick={() => handleApplySort('host')} className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]">
                  按主机 IP 排序
                </button>
                <button onClick={() => handleApplySort('port')} className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]">
                  按端口排序
                </button>
                <button onClick={() => handleApplySort('username')} className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]">
                  按用户名排序
                </button>
              </div>
            )}
          </div>

          <div className="my-1 border-t border-[#26282e]" />
          <button
            onClick={() => {
              setCtxMenu(null);
              handleImport();
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            导入 (JSON)
          </button>
          <button
            onClick={() => {
              setCtxMenu(null);
              handleExport();
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a]"
          >
            导出 (JSON)
          </button>
        </div>
      )}

      {/* Rename / New Folder Dialog */}
      {renameModal && (
        <div className="fixed inset-0 z-[70] bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const val = renameModal.value.trim();
              if (!val) return;
              const modal = renameModal;
              setRenameModal(null);
              if (modal.kind === 'new-folder') {
                const newF: HostFolder = { id: `folder-${Date.now()}`, name: val, parentId: modal.parentId || null };
                await onSaveFolders([...folders, newF]);
                setExpandedFolders((prev) => new Set(prev).add(newF.id));
                onToast(`已新建文件夹：${val}`, 'success');
              } else if (modal.kind === 'folder' && modal.id) {
                await onSaveFolders(folders.map((f) => (f.id === modal.id ? { ...f, name: val } : f)));
                onToast(`已重命名文件夹为：${val}`, 'success');
              } else if (modal.kind === 'host' && modal.id) {
                await onSaveHosts(hosts.map((h) => (h.id === modal.id ? { ...h, name: val } : h)));
                onToast(`已重命名连接为：${val}`, 'success');
              }
            }}
            className="w-full max-w-xs rounded-xl bg-[#18191d] border border-[#2e313a] shadow-2xl p-4 space-y-3 text-xs"
          >
            <div className="font-semibold text-[#eceef1]">{renameModal.title}</div>
            <input
              type="text"
              autoFocus
              value={renameModal.value}
              onChange={(e) => setRenameModal({ ...renameModal, value: e.target.value })}
              placeholder="输入名称..."
              className="w-full px-3 py-2 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-[#eceef1]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameModal(null)}
                className="px-3 py-1.5 rounded-lg border border-[#26282e] bg-[#1b1c20] text-[#eceef1]"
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

      {/* Traceroute Result Dialog */}
      {traceState && (
        <div className="fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-xl bg-[#18191d] border border-[#2e313a] shadow-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[#26282e] bg-[#141518] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-semibold text-[#eceef1]">
                <span>路由追踪 · {traceState.host}</span>
                {traceState.loading && <Loader2 className="w-3.5 h-3.5 text-[#3b82f6] animate-spin" />}
              </div>
              <button
                onClick={() => setTraceState(null)}
                className="w-6 h-6 rounded hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <pre className="p-4 bg-[#0c0d0f] text-[#d4d7de] font-mono text-xs leading-5 overflow-auto max-h-[55vh] whitespace-pre-wrap select-text">
              {traceState.loading ? `正在执行 tracert -d ${traceState.host}，请稍候...` : traceState.output}
            </pre>
            <div className="px-4 py-2.5 border-t border-[#26282e] bg-[#141518] flex justify-end">
              <button
                onClick={() => setTraceState(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#22242a] hover:bg-[#2a2d36] text-xs text-[#eceef1]"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
