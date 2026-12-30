import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QuickCommand } from '../types';
import { Keyboard, Play, Plus, Search, Terminal, X } from 'lucide-react';

export function isQuickCommandShortcut(e: KeyboardEvent, platform: string): boolean {
  if (e.isComposing || e.keyCode === 229) return false;
  if (platform === 'darwin') {
    // macOS: Cmd + Shift + P
    const isP = e.code === 'KeyP' || (e.key || '').toLowerCase() === 'p' || e.keyCode === 80;
    return isP && e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey;
  }
  // Windows / Linux: Alt + Space
  const isSpace = e.code === 'Space' || e.key === ' ' || e.key === '\u00a0' || e.keyCode === 32;
  return isSpace && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

export function getQuickCommandShortcutLabel(platform: string, compact = false): string {
  if (platform === 'darwin') {
    return compact ? '⌘⇧P' : 'Cmd + Shift + P';
  }
  return compact ? 'Alt+Space' : 'Alt + Space';
}

interface Props {
  open: boolean;
  commands: QuickCommand[];
  onClose: () => void;
  onRunCommand: (cmd: QuickCommand) => void;
  onFillCommand: (cmd: string) => void;
  onOpenManage: () => void;
}

export const QuickCommandPicker: React.FC<Props> = ({
  open,
  commands,
  onClose,
  onRunCommand,
  onFillCommand,
  onOpenManage
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const platform = window.aiterm?.platform || '';
  const shortcutLabel = getQuickCommandShortcutLabel(platform, false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.cmd.toLowerCase().includes(q) ||
        (c.desc || '').toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filtered.length === 0) return 0;
      return Math.min(prev, filtered.length - 1);
    });
  }, [filtered.length]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current.get(selectedIndex);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, selectedIndex, filtered.length]);

  if (!open) return null;

  const activateItem = (item: QuickCommand, forceFill = false) => {
    onClose();
    if (!forceFill && item.autoExec) {
      onRunCommand(item);
    } else {
      onFillCommand(item.cmd);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (filtered.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex((i) => (i + 1) % filtered.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex((i) => (i - 1 + filtered.length) % filtered.length);
      return;
    }

    if (e.key === 'PageDown') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex((i) => Math.min(filtered.length - 1, i + 6));
      return;
    }

    if (e.key === 'PageUp') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIndex((i) => Math.max(0, i - 6));
      return;
    }

    if (e.key === 'Home' && !e.shiftKey && query.length === 0) {
      e.preventDefault();
      setSelectedIndex(0);
      return;
    }

    if (e.key === 'End' && !e.shiftKey && query.length === 0) {
      e.preventDefault();
      setSelectedIndex(filtered.length - 1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const target = filtered[selectedIndex];
      if (target) activateItem(target, e.shiftKey);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const target = filtered[selectedIndex];
      if (target) activateItem(target, true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/55 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="快速选择快捷命令"
        onKeyDown={handleKeyDown}
        className="w-full max-w-[600px] rounded-xl bg-[#18191d] border border-[#2e313a] shadow-[0_24px_64px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col max-h-[68vh]"
      >
        {/* Search Header */}
        <div className="px-3.5 py-2.5 bg-[#141518] border-b border-[#26282e] flex items-center gap-2.5">
          <Search className="w-4 h-4 text-[#60a5fa] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="搜索快捷命令名称、指令或说明..."
            className="flex-1 bg-transparent text-sm text-[#eceef1] placeholder-[#636873] outline-none min-w-0"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[#1b1c20] border border-[#2e313a] text-[10px] font-mono text-[#7a808c] shrink-0">
            {shortcutLabel}
          </kbd>
          <button
            type="button"
            onClick={onClose}
            title="关闭 (Esc)"
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Command List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-1.5 space-y-0.5 min-h-[120px]">
          {filtered.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2.5">
              <Terminal className="w-7 h-7 text-[#454954] mx-auto" />
              <div className="text-xs text-[#9a9fa8]">
                {commands.length === 0 ? '快捷命令库暂时为空' : '未找到匹配的快捷命令'}
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenManage();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#3b82f6]/15 hover:bg-[#3b82f6]/25 border border-[#3b82f6]/40 text-xs text-[#60a5fa] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>管理快捷命令</span>
              </button>
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    if (el) itemRefs.current.set(idx, el);
                    else itemRefs.current.delete(idx);
                  }}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => activateItem(item, false)}
                  className={`w-full text-left px-3 py-2 rounded-lg border transition-colors flex items-center justify-between gap-3 ${
                    active
                      ? 'bg-[#3b82f6]/15 border-[#3b82f6]/55'
                      : 'bg-transparent border-transparent hover:bg-[#22242a]/80'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`text-xs font-medium truncate ${active ? 'text-white' : 'text-[#eceef1]'}`}>
                        {item.name}
                      </span>
                      <span
                        className={`px-1.5 py-0 rounded text-[10px] shrink-0 border ${
                          item.autoExec
                            ? 'bg-[#3b82f6]/12 border-[#3b82f6]/35 text-[#60a5fa]'
                            : 'bg-[#22242a] border-[#2e313a] text-[#9a9fa8]'
                        }`}
                      >
                        {item.autoExec ? '直接执行' : '仅填入'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#9a9fa8] truncate">{item.cmd}</div>
                    {item.desc && <div className="text-[11px] text-[#636873] truncate">{item.desc}</div>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.autoExec ? (
                      <span
                        title="执行此命令 (Enter)"
                        className={`p-1.5 rounded-md ${
                          active ? 'bg-[#3b82f6] text-white' : 'bg-[#22242a] text-[#60a5fa]'
                        }`}
                      >
                        <Play className="w-3 h-3" />
                      </span>
                    ) : (
                      <span
                        title="填入终端 (Enter)"
                        className={`p-1.5 rounded-md ${
                          active ? 'bg-[#3b82f6] text-white' : 'bg-[#22242a] text-[#9a9fa8]'
                        }`}
                      >
                        <Keyboard className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Key Hints */}
        <div className="px-3.5 py-2 bg-[#141518] border-t border-[#26282e] flex items-center justify-between gap-2 text-[11px] text-[#7a808c]">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1">
              <kbd className="px-1 rounded bg-[#1b1c20] border border-[#2e313a] font-mono text-[10px]">↑↓</kbd>
              <span>选择</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 rounded bg-[#1b1c20] border border-[#2e313a] font-mono text-[10px]">Enter</kbd>
              <span>执行/填入</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 rounded bg-[#1b1c20] border border-[#2e313a] font-mono text-[10px]">Tab</kbd>
              <span>仅填入</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1 rounded bg-[#1b1c20] border border-[#2e313a] font-mono text-[10px]">Esc</kbd>
              <span>关闭</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenManage();
            }}
            className="text-[#60a5fa] hover:underline flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>管理</span>
          </button>
        </div>
      </div>
    </div>
  );
};
