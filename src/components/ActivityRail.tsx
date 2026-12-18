import React from 'react';
import { ArrowDownUp, FolderTree, List, PanelLeft, Server, Settings } from 'lucide-react';

export type RailTab = 'files' | 'hosts' | 'transfers' | 'snippets';

interface Props {
  activeRail: RailTab;
  sidebarVisible: boolean;
  transferCount: number;
  activeTransferCount?: number;
  onSelectRail: (tab: RailTab) => void;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
}

export const ActivityRail: React.FC<Props> = ({
  activeRail,
  sidebarVisible,
  transferCount,
  activeTransferCount = 0,
  onSelectRail,
  onToggleSidebar,
  onOpenSettings
}) => {
  const items: Array<{ key: RailTab; label: string; icon: React.ReactNode; badge?: number; activeBadge?: boolean }> = [
    { key: 'files', label: '远程文件工作区 (SFTP / SCP / FTP)', icon: <FolderTree className="w-4 h-4" /> },
    { key: 'hosts', label: '服务器主机管理', icon: <Server className="w-4 h-4" /> },
    {
      key: 'transfers',
      label: activeTransferCount > 0 ? `文件传输队列（${activeTransferCount} 个后台传输中）` : '文件传输队列',
      icon: <ArrowDownUp className="w-4 h-4" />,
      badge: activeTransferCount > 0 ? activeTransferCount : transferCount,
      activeBadge: activeTransferCount > 0
    },
    { key: 'snippets', label: '快捷命令库', icon: <List className="w-4 h-4" /> }
  ];

  return (
    <aside className="w-[44px] shrink-0 bg-[#111215] border-r border-[#26282e] flex flex-col items-center justify-between py-2">
      <div className="flex flex-col items-center gap-1">
        {items.map((item) => {
          const active = item.key === activeRail && sidebarVisible;
          return (
            <button
              key={item.key}
              onClick={() => onSelectRail(item.key)}
              title={item.label}
              className={`w-8 h-8 rounded-md flex items-center justify-center relative transition-colors ${
                active
                  ? 'bg-[#22242a] text-[#eceef1]'
                  : 'text-[#7a808c] hover:text-[#eceef1] hover:bg-[#1b1c20]'
              }`}
            >
              {active && <span className="absolute -left-[6px] top-1.5 bottom-1.5 w-[2px] rounded-r bg-[#3b82f6]" />}
              {item.icon}
              {item.badge && item.badge > 0 ? (
                <span
                  className={`absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] leading-[14px] text-center font-semibold tabular-nums ${
                    item.activeBadge
                      ? 'bg-[#3b82f6] text-white ring-2 ring-[#3b82f6]/40 animate-pulse'
                      : 'bg-[#2a2d36] text-[#d4d7de]'
                  }`}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <button
          onClick={onToggleSidebar}
          title="折叠/展开左侧栏"
          className="w-8 h-8 rounded-md text-[#7a808c] hover:text-[#eceef1] hover:bg-[#1b1c20] flex items-center justify-center transition-colors"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenSettings}
          title="AI 模型与 API 设置"
          className="w-8 h-8 rounded-md text-[#7a808c] hover:text-[#eceef1] hover:bg-[#1b1c20] flex items-center justify-center transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
