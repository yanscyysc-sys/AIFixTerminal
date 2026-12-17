import React, { useState, useRef } from 'react';
import { CommandHistoryItem, QuickCommand } from '../types';
import { Clock, Code2, Keyboard, Trash2, X, Zap } from 'lucide-react';

interface Props {
  open: boolean;
  initialTab?: 'input' | 'saved';
  quickCommands: QuickCommand[];
  cmdHistory: CommandHistoryItem[];
  onClose: () => void;
  onSendBatch: (text: string) => void;
  onRunQuickCommand: (cmd: QuickCommand) => void;
  onFillCommand: (cmd: string) => void;
  onSaveQuickCommands: (list: QuickCommand[]) => Promise<void>;
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const CommandToolFloat: React.FC<Props> = ({
  open,
  initialTab = 'input',
  quickCommands,
  cmdHistory,
  onClose,
  onSendBatch,
  onRunQuickCommand,
  onFillCommand,
  onSaveQuickCommands,
  onToast
}) => {
  const [tab, setTab] = useState<'input' | 'saved'>(initialTab);
  const [batchText, setBatchText] = useState('');
  const [showHist, setShowHist] = useState(false);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCmd, setNewCmd] = useState('');
  const [newAutoExec, setNewAutoExec] = useState(true);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const panel = panelRef.current;
    const parent = panel?.parentElement;
    if (!panel || !parent) return;
    const pRect = panel.getBoundingClientRect();
    const parRect = parent.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = pRect.left - parRect.left;
    const origY = pRect.top - parRect.top;

    const onMove = (ev: MouseEvent) => {
      setPos({
        x: Math.max(8, origX + (ev.clientX - startX)),
        y: Math.max(38, origY + (ev.clientY - startY))
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleSend = () => {
    if (!batchText.trim()) return;
    onSendBatch(batchText);
    setBatchText('');
  };

  const handleAddQuick = async () => {
    if (!newName.trim() || !newCmd.trim()) {
      onToast('请填写命令名称和命令内容', 'warning');
      return;
    }
    const item: QuickCommand = {
      id: `qc-${Date.now()}`,
      name: newName.trim(),
      cmd: newCmd.trim(),
      desc: newDesc.trim() || '自定义快捷命令',
      autoExec: newAutoExec
    };
    await onSaveQuickCommands([item, ...quickCommands]);
    setNewName('');
    setNewDesc('');
    setNewCmd('');
    setAdding(false);
    onToast(`已录入快捷命令「${item.name}」，终端自动补全已同步生效`, 'success');
  };

  const handleDeleteQuick = async (id: string) => {
    await onSaveQuickCommands(quickCommands.filter((c) => c.id !== id));
    onToast('已删除快捷命令', 'warning');
  };

  const filteredQuick = quickCommands.filter((c) => {
    const q = search.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.cmd.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q);
  });

  return (
    <div
      ref={panelRef}
      style={pos ? { left: pos.x, top: pos.y } : { right: 16, top: 42 }}
      className="absolute z-30 w-[440px] max-w-[92%] rounded-xl bg-[#18191d] border border-[#2e313a] shadow-[0_16px_48px_rgba(0,0,0,0.7)] overflow-hidden flex flex-col"
    >
      {/* Draggable Header */}
      <div
        onMouseDown={startDrag}
        className="px-3 py-2 bg-[#141518] border-b border-[#26282e] flex items-center justify-between gap-2 cursor-move select-none"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#eceef1]">
          <Zap className="w-3.5 h-3.5 text-[#eab308]" />
          <span>命令工具</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="p-0.5 rounded-md bg-[#101114] border border-[#26282e] flex items-center text-[11px]">
            <button
              onClick={() => setTab('input')}
              className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                tab === 'input' ? 'bg-[#22242a] text-[#eceef1] font-medium' : 'text-[#7a808c] hover:text-[#eceef1]'
              }`}
            >
              <Keyboard className="w-3 h-3" />
              <span>快捷输入</span>
            </button>
            <button
              onClick={() => setTab('saved')}
              className={`px-2 py-0.5 rounded flex items-center gap-1 transition-colors ${
                tab === 'saved' ? 'bg-[#22242a] text-[#eceef1] font-medium' : 'text-[#7a808c] hover:text-[#eceef1]'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>快捷命令</span>
            </button>
          </div>
          <button
            onClick={onClose}
            className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {tab === 'input' ? (
        <div className="flex flex-col">
          <textarea
            rows={4}
            spellCheck={false}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="在此输入多行命令或脚本，按 Ctrl+Enter 一键发送到当前终端..."
            className="w-full p-3 bg-[#101114] text-[#eceef1] font-mono text-xs leading-5 outline-none resize-y select-text placeholder:text-[#555a66]"
          />
          {showHist && (
            <div className="max-h-28 overflow-y-auto border-t border-[#26282e] bg-[#141518] p-1.5 space-y-0.5 text-xs">
              {cmdHistory.slice(0, 12).map((h, i) => (
                <div
                  key={`${h.cmd}-${i}`}
                  onClick={() => {
                    setBatchText(h.cmd);
                    setShowHist(false);
                  }}
                  title={h.cmd}
                  className="px-2 py-1 rounded hover:bg-[#22242a] font-mono text-[11px] truncate cursor-pointer text-[#d4d7de]"
                >
                  {h.cmd}
                </div>
              ))}
            </div>
          )}
          <div className="px-3 py-2 bg-[#141518] border-t border-[#26282e] flex items-center justify-between gap-2">
            <button
              onClick={() => setShowHist((v) => !v)}
              title="查看历史发送记录"
              className="w-7 h-7 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
            >
              <Clock className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setBatchText('')}
                title="清空输入"
                className="w-7 h-7 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={handleSend}
                className="px-3 py-1.5 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium transition-colors"
              >
                发送 (Ctrl+Enter)
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col max-h-80">
          <div className="px-3 py-2 bg-[#101114] border-b border-[#26282e] flex items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索快捷命令..."
              className="flex-1 px-2.5 py-1 rounded-md bg-[#18191d] border border-[#26282e] focus:border-[#3b82f6] outline-none text-xs text-[#eceef1]"
            />
            <button
              onClick={() => setAdding((v) => !v)}
              className="px-2.5 py-1 rounded-md bg-[#3b82f6] hover:bg-[#2563eb] text-white text-xs font-medium shrink-0 transition-colors"
            >
              + 录入命令
            </button>
          </div>

          {adding && (
            <div className="p-3 bg-[#141518] border-b border-[#26282e] space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="命令名称（如：编译 Release）"
                  className="px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                />
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="说明（自动补全时会显示）"
                  className="px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] text-[#eceef1]"
                />
              </div>
              <textarea
                rows={2}
                value={newCmd}
                onChange={(e) => setNewCmd(e.target.value)}
                placeholder="输入 Shell 命令，例如：./mybuild.sh Release"
                className="w-full px-2.5 py-1.5 rounded-md bg-[#101114] border border-[#26282e] outline-none focus:border-[#3b82f6] font-mono text-[#eceef1] resize-none"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-[11px] text-[#7a808c] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newAutoExec}
                    onChange={(e) => setNewAutoExec(e.target.checked)}
                    className="accent-[#3b82f6]"
                  />
                  <span>点击快捷命令直接回车执行</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setAdding(false)}
                    className="px-2.5 py-1 rounded-md border border-[#26282e] bg-[#1b1c20] text-[11px]"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleAddQuick}
                    className="px-3 py-1 rounded-md bg-[#3b82f6] text-white text-[11px] font-medium"
                  >
                    保存录入
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 bg-[#101114]">
            {filteredQuick.length === 0 ? (
              <div className="text-xs text-[#636873] text-center py-6">暂无匹配的快捷命令</div>
            ) : (
              filteredQuick.map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-lg bg-[#18191d] border border-[#26282e] hover:border-[#3b82f6]/50 transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#eceef1] truncate">{c.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onRunQuickCommand(c)}
                        className="px-2 py-0.5 rounded bg-[#3b82f6] hover:bg-[#2563eb] text-white text-[11px] font-medium"
                      >
                        执行
                      </button>
                      <button
                        onClick={() => onFillCommand(c.cmd)}
                        className="px-1.5 py-0.5 rounded border border-[#26282e] bg-[#101114] hover:bg-[#22242a] text-[11px] text-[#9a9fa8] hover:text-[#eceef1]"
                      >
                        填入
                      </button>
                      <button
                        onClick={() => handleDeleteQuick(c.id)}
                        className="px-1 py-0.5 rounded text-[#7a808c] hover:text-[#f87171] text-[11px]"
                        title="删除"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-[#9a9fa8] truncate">{c.cmd}</div>
                  {c.desc && <div className="text-[11px] text-[#636873] truncate">{c.desc}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
