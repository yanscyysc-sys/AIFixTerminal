import React, { useEffect, useState } from 'react';
import { ActiveSession, AiConfig } from '../types';
import { Activity, Copy, Download, Folder, Loader2, Minus, Plus, Search, Sparkles, Square, Trash2, X } from 'lucide-react';

interface Props {
  sessions: ActiveSession[];
  activeSessionId: string | null;
  aiConfig: AiConfig;
  monitorVisible: boolean;
  onSelectSession: (id: string) => void;
  onCloseSession: (id: string) => void;
  onCloseOtherSessions: (keepId: string) => void;
  onDuplicateSession: (id: string) => void;
  onSaveSessionOutput: (id: string) => void;
  onSearchSession: (id: string) => void;
  onClearSession: (id: string) => void;
  onOpenConnManager: () => void;
  onOpenNewSsh: () => void;
  onToggleTriggerMode: () => void;
  onOpenApiModal: () => void;
  onToggleMonitor: () => void;
}

export const TitleBar: React.FC<Props> = ({
  sessions,
  activeSessionId,
  aiConfig,
  monitorVisible,
  onSelectSession,
  onCloseSession,
  onCloseOtherSessions,
  onDuplicateSession,
  onSaveSessionOutput,
  onSearchSession,
  onClearSession,
  onOpenConnManager,
  onOpenNewSsh,
  onToggleTriggerMode,
  onOpenApiModal,
  onToggleMonitor
}) => {
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; session: ActiveSession } | null>(null);

  useEffect(() => {
    const close = () => setTabMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, []);

  return (
    <header className="h-[38px] shrink-0 bg-[#141518] border-b border-[#26282e] flex items-center justify-between px-2.5 gap-2 app-drag relative select-none">
      {/* Left: Brand (draggable!) + Interactive Controls/Tabs (no-drag only on buttons/tabs) */}
      <div className="flex items-center gap-2 min-w-0 flex-1 h-full">
        <div className="flex items-center gap-2 pr-1 text-xs font-semibold shrink-0 text-[#eceef1] tracking-tight app-drag">
          <span className="w-[22px] h-[22px] rounded-md bg-[#3b82f6] text-white flex items-center justify-center font-mono text-[11px] font-bold">
            &gt;_
          </span>
          <span>AITerminal</span>
        </div>

        <div className="h-4 w-px bg-[#26282e] shrink-0" />

        <button
          onClick={onOpenConnManager}
          title="打开连接管理器（分组管理 / 搜索 / 路由追踪 / 导入导出）"
          className="flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-[#22242a] text-xs text-[#9a9fa8] hover:text-[#eceef1] shrink-0 transition-colors app-no-drag"
        >
          <Folder className="w-3.5 h-3.5 text-[#dcb054]" />
          <span className="hidden md:inline">连接管理器</span>
        </button>

        {sessions.length > 0 && (
          <div className="flex items-center gap-1 min-w-0 max-w-[60%] overflow-x-auto app-no-drag">
            {sessions.map((s) => {
              const active = s.id === activeSessionId;
              const status = s.status || (s.connected ? 'connected' : 'stopped');
              return (
                <div
                  key={s.id}
                  data-session-id={s.id}
                  data-session-status={status}
                  onClick={() => onSelectSession(s.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setTabMenu({
                      x: Math.min(window.innerWidth - 210, e.clientX),
                      y: Math.min(window.innerHeight - 240, e.clientY + 4),
                      session: s
                    });
                  }}
                  title={
                    s.connectionType === 'serial'
                      ? `${s.name} (${s.host} · ${s.port} bps) — 右键可复制会话、保存输出或搜索`
                      : `${s.name} (${s.username}@${s.host}:${s.port}) — 右键可复制会话、保存输出或搜索`
                  }
                  className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs cursor-pointer transition-colors shrink-0 max-w-[235px] ${
                    active
                      ? 'bg-[#252832] text-[#f3f4f6] font-medium border border-[#343846] shadow-sm'
                      : 'text-[#9a9fa8] hover:bg-[#1c1e24] hover:text-[#eceef1] border border-transparent'
                  }`}
                >
                  {status === 'connecting' ? (
                    <Loader2 className="w-3 h-3 text-[#3b82f6] animate-spin shrink-0" />
                  ) : status === 'reconnecting' ? (
                    <Loader2 className="w-3 h-3 text-[#f59e0b] animate-spin shrink-0" />
                  ) : (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        status === 'connected' ? 'bg-[#22c55e]' : 'bg-[#ef4444]'
                      }`}
                    />
                  )}
                  <span className="truncate">{s.name}</span>
                  {status === 'connecting' && (
                    <span className="text-[10px] font-medium text-[#60a5fa] bg-[#3b82f6]/15 px-1 py-0.2 rounded shrink-0">
                      连接中
                    </span>
                  )}
                  {status === 'reconnecting' && (
                    <span className="text-[10px] font-medium text-[#fbbf24] bg-[#f59e0b]/15 px-1 py-0.2 rounded shrink-0">
                      重连中
                    </span>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseSession(s.id);
                    }}
                    title="断开并关闭会话"
                    className="ml-0.5 p-0.5 rounded hover:bg-[#323642] text-[#7a808c] hover:text-[#eceef1] shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <button
          onClick={onOpenNewSsh}
          title="新建服务器 / 串口连接"
          className="w-6 h-6 rounded-md hover:bg-[#22242a] text-[#8e939e] hover:text-[#eceef1] flex items-center justify-center shrink-0 transition-colors app-no-drag"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        {/* Dedicated Draggable Blank Region (drag to move window, double-click to maximize/restore) */}
        <div
          onDoubleClick={() => window.aiterm.windowMaximize()}
          className="flex-1 h-full min-w-[32px] app-drag"
          title="按住拖动移动窗口，双击最大化/还原"
        />
      </div>

      {/* Right: AI Mode + Model Config + Monitor Toggle + Window Controls */}
      <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
        <button
          onClick={onToggleTriggerMode}
          title="切换终端内联 AI 触发方式"
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#26282e] bg-[#18191d] hover:bg-[#22242a] text-[11px] text-[#9a9fa8] hover:text-[#eceef1] transition-colors"
        >
          <Sparkles className="w-3 h-3 text-[#60a5fa]" />
          <span>{aiConfig.triggerMode === 'auto' ? 'AI 自动识别' : 'AI # 前缀'}</span>
        </button>

        <button
          onClick={onOpenApiModal}
          title="配置 AI 模型与 API 密钥"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#26282e] bg-[#18191d] hover:border-[#3b82f6]/60 text-[11px] transition-colors"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />
          <span className="font-mono text-[#d4d7de] max-w-[165px] truncate">{aiConfig.model || '配置模型'}</span>
        </button>

        <button
          onClick={onToggleMonitor}
          title="展开/收起右侧服务器监控面板"
          className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] transition-colors ${
            monitorVisible
              ? 'border-[#2e313a] bg-[#22242a] text-[#eceef1]'
              : 'border-[#26282e] bg-[#18191d] text-[#8e939e] hover:text-[#eceef1]'
          }`}
        >
          <Activity className={`w-3.5 h-3.5 ${monitorVisible ? 'text-[#22c55e]' : 'text-[#7a808c]'}`} />
          <span className="hidden lg:inline">监控</span>
        </button>

        <div className="flex items-center gap-0.5 ml-1 pl-2 border-l border-[#26282e] text-[#8e939e]">
          <button
            onClick={() => window.aiterm.windowMinimize()}
            className="w-7 h-7 rounded-md hover:bg-[#22242a] hover:text-[#eceef1] flex items-center justify-center transition-colors"
            title="最小化"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => window.aiterm.windowMaximize()}
            className="w-7 h-7 rounded-md hover:bg-[#22242a] hover:text-[#eceef1] flex items-center justify-center transition-colors"
            title="最大化/还原"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            onClick={() => window.aiterm.windowClose()}
            className="w-7 h-7 rounded-md hover:bg-[#ef4444] hover:text-white flex items-center justify-center transition-colors"
            title="关闭"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ left: tabMenu.x, top: tabMenu.y }}
          className="fixed z-50 w-48 rounded-lg bg-[#18191d] border border-[#2e313a] shadow-[0_12px_36px_rgba(0,0,0,0.75)] py-1 text-xs text-[#eceef1] app-no-drag"
        >
          <button
            onClick={() => {
              const sid = tabMenu.session.id;
              setTabMenu(null);
              onDuplicateSession(sid);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] flex items-center gap-2"
          >
            <Copy className="w-3.5 h-3.5 text-[#60a5fa]" />
            <span>复制此会话</span>
          </button>
          <button
            onClick={() => {
              const sid = tabMenu.session.id;
              setTabMenu(null);
              onSaveSessionOutput(sid);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] flex items-center gap-2"
          >
            <Download className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>保存终端输出</span>
          </button>
          <button
            onClick={() => {
              const sid = tabMenu.session.id;
              setTabMenu(null);
              onSearchSession(sid);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] flex items-center gap-2"
          >
            <Search className="w-3.5 h-3.5 text-[#9a9fa8]" />
            <span>在终端中搜索</span>
          </button>
          <button
            onClick={() => {
              const sid = tabMenu.session.id;
              setTabMenu(null);
              onClearSession(sid);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] flex items-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#9a9fa8]" />
            <span>清空缓存</span>
          </button>
          <div className="my-1 border-t border-[#26282e]" />
          {sessions.length > 1 && (
            <button
              onClick={() => {
                const sid = tabMenu.session.id;
                setTabMenu(null);
                onCloseOtherSessions(sid);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[#22242a] text-[#9a9fa8] hover:text-[#eceef1]"
            >
              关闭其他会话
            </button>
          )}
          <button
            onClick={() => {
              const sid = tabMenu.session.id;
              setTabMenu(null);
              onCloseSession(sid);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#ef4444]/15 text-[#f87171]"
          >
            关闭此会话
          </button>
        </div>
      )}
    </header>
  );
};
