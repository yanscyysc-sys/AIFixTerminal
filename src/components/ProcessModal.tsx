import React, { useEffect, useState, useCallback } from 'react';
import { ProcessItem } from '../types';
import { RefreshCw, Search, X } from 'lucide-react';

interface Props {
  open: boolean;
  sessionId: string | null;
  onClose: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

type SortKey = 'pid' | 'user' | 'stat' | 'cpu' | 'memMb' | 'start';

function formatMem(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} G` : `${mb.toFixed(1)} M`;
}

export const ProcessModal: React.FC<Props> = ({ open, sessionId, onClose, onToast }) => {
  const [processes, setProcesses] = useState<ProcessItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('cpu');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedPids, setSelectedPids] = useState<Set<number>>(new Set());

  const fetchList = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    try {
      const list = await window.aiterm.processList(sessionId);
      setProcesses(list);
    } catch (err: any) {
      onToast(`拉取进程列表失败：${err?.message || err}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [sessionId, onToast]);

  useEffect(() => {
    if (!open || !sessionId) return;
    fetchList();
    if (!autoRefresh) return;
    const timer = setInterval(fetchList, 3000);
    return () => clearInterval(timer);
  }, [open, sessionId, autoRefresh, fetchList]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = processes
    .filter((p) => !q || String(p.pid).includes(q) || p.user.toLowerCase().includes(q) || p.cmd.toLowerCase().includes(q))
    .sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') return sortAsc ? av - bv : bv - av;
      return sortAsc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  };

  const handleKill = async (pid: number, signal: 'TERM' | 'KILL') => {
    if (!sessionId) return;
    try {
      await window.aiterm.processKill(sessionId, pid, signal);
      onToast(`已发送 SIG${signal} 结束进程 PID ${pid}`, signal === 'KILL' ? 'warning' : 'success');
      setSelectedPids((prev) => {
        const next = new Set(prev);
        next.delete(pid);
        return next;
      });
      await fetchList();
    } catch (err: any) {
      onToast(`结束进程失败：${err?.message || err}`, 'error');
    }
  };

  const handleBatchKill = async () => {
    if (!sessionId || selectedPids.size === 0) return;
    for (const pid of Array.from(selectedPids)) {
      try {
        await window.aiterm.processKill(sessionId, pid, 'TERM');
      } catch {
        // continue
      }
    }
    onToast(`已批量发送结束信号给 ${selectedPids.size} 个进程`, 'warning');
    setSelectedPids(new Set());
    await fetchList();
  };

  const headers: Array<{ key: SortKey; label: string }> = [
    { key: 'pid', label: 'PID' },
    { key: 'user', label: 'USER' },
    { key: 'stat', label: 'STAT' },
    { key: 'cpu', label: 'CPU' },
    { key: 'memMb', label: 'MEM' },
    { key: 'start', label: 'START' }
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[82vh] rounded-xl bg-[#18191d] border border-[#2a2c34] shadow-2xl overflow-hidden flex flex-col">
        {/* Top Bar */}
        <div className="px-4 py-3 border-b border-[#26282e] bg-[#141518] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#636873]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索 PID / 用户 / 命令"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#101114] border border-[#26282e] focus:border-[#3b82f6] outline-none text-xs text-[#eceef1] placeholder:text-[#555a66]"
            />
          </div>

          <div className="flex items-center gap-3 shrink-0 text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-[#9a9fa8]">
              <span>自动刷新</span>
              <button
                type="button"
                onClick={() => setAutoRefresh((v) => !v)}
                className={`w-8 h-4 rounded-full relative transition-colors ${autoRefresh ? 'bg-[#3b82f6]' : 'bg-[#2a2c34]'}`}
              >
                <span
                  className={`block w-3 h-3 rounded-full bg-white absolute top-0.5 transition-all ${
                    autoRefresh ? 'right-0.5' : 'left-0.5'
                  }`}
                />
              </button>
            </label>
            <button
              onClick={fetchList}
              className="px-2.5 py-1.5 rounded-lg border border-[#26282e] bg-[#1b1c20] hover:bg-[#22242a] text-[#eceef1] flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-lg hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto bg-[#101114]">
          <table className="w-full border-collapse text-xs text-left min-w-[780px] tabular-nums">
            <thead className="sticky top-0 z-10 bg-[#141518] border-b border-[#26282e] text-[#7a808c] select-none">
              <tr>
                <th className="w-9 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedPids.size === filtered.length}
                    onChange={(e) =>
                      setSelectedPids(e.target.checked ? new Set(filtered.map((p) => p.pid)) : new Set())
                    }
                    className="accent-[#3b82f6]"
                  />
                </th>
                {headers.map((h) => {
                  const active = sortKey === h.key;
                  return (
                    <th
                      key={h.key}
                      onClick={() => handleSort(h.key)}
                      className={`px-3 py-2.5 cursor-pointer hover:text-[#eceef1] font-medium ${
                        active ? 'text-[#eceef1]' : ''
                      }`}
                    >
                      {h.label} <span className={active ? 'text-[#3b82f6]' : 'opacity-35'}>{active ? (sortAsc ? '↑' : '↓') : '↕'}</span>
                    </th>
                  );
                })}
                <th className="px-3 py-2.5 font-medium">CMD</th>
                <th className="sticky right-0 bg-[#141518] border-l border-[#26282e] px-3 py-2.5 font-medium text-center w-32">
                  操作
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f2128] font-mono">
              {filtered.map((p) => {
                const statCls =
                  p.stat === 'R'
                    ? 'bg-[#22c55e]/15 text-[#4ade80]'
                    : 'bg-[#3b82f6]/15 text-[#60a5fa]';
                return (
                  <tr key={p.pid} className="hover:bg-[#1b1c20] transition-colors">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedPids.has(p.pid)}
                        onChange={(e) => {
                          setSelectedPids((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(p.pid);
                            else next.delete(p.pid);
                            return next;
                          });
                        }}
                        className="accent-[#3b82f6]"
                      />
                    </td>
                    <td className="px-3 py-2 text-[#eceef1]">{p.pid}</td>
                    <td className="px-3 py-2 text-[#d4d7de]">{p.user}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statCls}`}>
                        {p.stat}
                      </span>
                    </td>
                    <td className={`px-3 py-2 ${p.cpu >= 50 ? 'text-[#fbbf24] font-semibold' : 'text-[#eceef1]'}`}>
                      {p.cpu.toFixed(1)}%
                    </td>
                    <td className="px-3 py-2 text-[#d4d7de]">{formatMem(p.memMb)}</td>
                    <td className="px-3 py-2 text-[#7a808c] whitespace-nowrap">{p.start}</td>
                    <td className="px-3 py-2 text-[#eceef1] max-w-xs truncate" title={p.cmd}>
                      {p.cmd}
                    </td>
                    <td className="sticky right-0 bg-[#101114] border-l border-[#26282e] px-3 py-2 text-center whitespace-nowrap font-sans">
                      <button
                        onClick={() => handleKill(p.pid, 'TERM')}
                        className="text-[#9a9fa8] hover:text-[#60a5fa] mr-2.5 transition-colors"
                      >
                        结束
                      </button>
                      <button
                        onClick={() => handleKill(p.pid, 'KILL')}
                        className="text-[#f87171] hover:underline font-medium"
                      >
                        强制结束
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-[#26282e] bg-[#141518] flex items-center justify-between text-xs text-[#7a808c] shrink-0">
          <div className="flex items-center gap-3">
            <span>
              共 {filtered.length} 个进程{selectedPids.size > 0 ? ` · 已选 ${selectedPids.size} 项` : ''}
            </span>
            {selectedPids.size > 0 && (
              <button
                onClick={handleBatchKill}
                className="px-2.5 py-1 rounded-md bg-[#ef4444] text-white text-xs font-medium hover:opacity-90"
              >
                批量结束选中进程
              </button>
            )}
          </div>
          <span className="text-[11px]">数据实时来自远端 ps · 操作立即生效</span>
        </div>
      </div>
    </div>
  );
};
