import React from 'react';
import { HostFolder, SavedHost } from '../types';
import { Folder, Play, Plus, Trash2 } from 'lucide-react';

interface Props {
  hosts: SavedHost[];
  folders?: HostFolder[];
  onConnectHost: (host: SavedHost) => void;
  onAddHost: () => void;
  onOpenManager: () => void;
  onDeleteHost: (id: string) => void;
}

export const HostsPanel: React.FC<Props> = ({
  hosts,
  folders = [],
  onConnectHost,
  onAddHost,
  onOpenManager,
  onDeleteHost
}) => {
  const activeHosts = hosts.filter((h) => !h.deleted);
  const folderNameMap = new Map(folders.filter((f) => !f.deleted).map((f) => [f.id, f.name]));

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#141518]">
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between gap-1 shrink-0">
        <span className="text-xs font-semibold text-[#eceef1] tracking-tight">设备管理</span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onOpenManager}
            title="打开完整连接管理器（分组 / 搜索 / 路由追踪 / 导入导出）"
            className="px-1.5 py-0.5 rounded bg-[#1b1c20] border border-[#26282e] hover:border-[#3b82f6]/60 text-[11px] text-[#9a9fa8] hover:text-[#eceef1] flex items-center gap-1 transition-colors"
          >
            <Folder className="w-3 h-3 text-[#dcb054]" />
            <span>管理器</span>
          </button>
          <button
            onClick={onAddHost}
            className="text-xs text-[#60a5fa] hover:underline flex items-center gap-0.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增</span>
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {activeHosts.length === 0 ? (
          <div className="text-xs text-[#636873] text-center py-8 space-y-2">
            <div>暂无保存的主机</div>
            <button onClick={onOpenManager} className="text-[#60a5fa] hover:underline">
              打开连接管理器
            </button>
          </div>
        ) : (
          activeHosts.map((h) => {
            const groupName = h.folderId ? folderNameMap.get(h.folderId) : null;
            return (
              <div
                key={h.id}
                onClick={() => onConnectHost(h)}
                className="group p-2.5 rounded-lg border border-[#26282e] bg-[#18191d] hover:border-[#3b82f6]/60 cursor-pointer transition-colors space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#eceef1] truncate">{h.name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded bg-[#101114] text-[10px] font-mono ${
                        h.connectionType === 'serial'
                          ? 'text-[#d8b4fe]'
                          : h.connectionType === 'local'
                            ? 'text-[#86efac]'
                            : 'text-[#7a808c]'
                      }`}
                    >
                      {h.connectionType === 'serial'
                        ? 'SERIAL'
                        : h.connectionType === 'local'
                          ? 'LOCAL'
                          : (h.fileProtocol || 'sftp').toUpperCase()}
                    </span>
                    <span className="p-1 rounded bg-[#3b82f6]/15 text-[#60a5fa]" title="连接">
                      <Play className="w-3 h-3" />
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteHost(h.id);
                      }}
                      title="删除主机"
                      className="p-1 rounded text-[#7a808c] hover:text-[#f87171] opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[#7a808c]">
                  <span className="truncate">
                    {h.connectionType === 'local'
                      ? `${
                          h.localShell
                            ? h.localShell.split(/[\\/]/).filter(Boolean).pop() || '默认 Shell'
                            : '默认 Shell'
                        } · ${h.localCwd || '~'}`
                      : h.connectionType === 'serial'
                        ? `${h.serialPort || h.host} @ ${h.baudRate || h.port}`
                        : `${h.username}@${h.host}:${h.port}`}
                  </span>
                  {groupName && (
                    <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-[#101114] text-[#dcb054] shrink-0">
                      {groupName}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
