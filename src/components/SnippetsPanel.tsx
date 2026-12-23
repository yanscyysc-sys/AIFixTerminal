import React from 'react';
import { QuickCommand } from '../types';
import { Play, Plus } from 'lucide-react';
import { getQuickCommandShortcutLabel } from './QuickCommandPicker';

interface Props {
  commands: QuickCommand[];
  onRunCommand: (cmd: QuickCommand) => void;
  onFillCommand: (cmd: string) => void;
  onOpenCmdTool: () => void;
}

export const SnippetsPanel: React.FC<Props> = ({ commands, onRunCommand, onFillCommand, onOpenCmdTool }) => {
  const platform = window.aiterm?.platform || '';
  const compactHint = getQuickCommandShortcutLabel(platform, true);
  const fullHint = getQuickCommandShortcutLabel(platform, false);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#141518]">
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-[#eceef1] tracking-tight truncate">快捷命令库</span>
          <kbd
            title={`快速打开：${fullHint}`}
            className="px-1 py-0 rounded bg-[#1b1c20] border border-[#2e313a] text-[9px] font-mono text-[#7a808c] shrink-0"
          >
            {compactHint}
          </kbd>
        </div>
        <button onClick={onOpenCmdTool} className="text-xs text-[#60a5fa] hover:underline flex items-center gap-0.5">
          <Plus className="w-3.5 h-3.5" />
          <span>录入</span>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {commands.map((c) => (
          <div
            key={c.id}
            onClick={() => (c.autoExec ? onRunCommand(c) : onFillCommand(c.cmd))}
            className="p-2.5 rounded-lg border border-[#26282e] bg-[#18191d] hover:border-[#3b82f6]/60 cursor-pointer transition-colors space-y-1"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#eceef1] truncate">{c.name}</span>
              <span className="p-1 rounded bg-[#3b82f6]/15 text-[#60a5fa] shrink-0">
                <Play className="w-3 h-3" />
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#9a9fa8] truncate">{c.cmd}</div>
            {c.desc && <div className="text-[11px] text-[#636873] truncate">{c.desc}</div>}
          </div>
        ))}
      </div>
    </div>
  );
};
