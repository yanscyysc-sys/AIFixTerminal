import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ActiveSession,
  AiConfig,
  AppConfig,
  ConnectionType,
  OpenEditorFile,
  PasswordTemplate,
  QuickCommand,
  SavedHost,
  SftpEntry,
  TelemetrySnapshot,
  TerminalAppearance,
  TransferItem
} from './types';
import { detectMonacoLanguage } from './monacoSetup';
import { TitleBar } from './components/TitleBar';
import { ActivityRail, RailTab } from './components/ActivityRail';
import { SftpSidebar } from './components/SftpSidebar';
import { HostsPanel } from './components/HostsPanel';
import { TransfersPanel } from './components/TransfersPanel';
import { SnippetsPanel } from './components/SnippetsPanel';
import { MonacoEditorPane } from './components/MonacoEditorPane';
import { TerminalPane, TerminalPaneHandle } from './components/TerminalPane';
import { MonitorSidebar } from './components/MonitorSidebar';
import { ProcessModal } from './components/ProcessModal';
import { ApiSettingsModal, SettingsTab } from './components/ApiSettingsModal';
import { NewSshModal } from './components/NewSshModal';
import { ConnectionManagerModal } from './components/ConnectionManagerModal';

interface ToastItem {
  id: number;
  msg: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

const DEFAULT_AI: AiConfig = {
  provider: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  triggerMode: 'auto',
  requireConfirm: true,
  highlightDanger: true,
  contextLines: 30
};

export default function App() {
  const [config, setConfig] = useState<AppConfig>({
    ai: DEFAULT_AI,
    hosts: [],
    quickCommands: [],
    cmdHistory: [],
    favorites: {}
  });
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeRail, setActiveRail] = useState<RailTab>('files');
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('aiterm_sidebar_width'));
      if (Number.isFinite(saved) && saved >= 180 && saved <= 560) return saved;
    } catch {
      // ignore
    }
    return 272;
  });
  const [sidebarDragging, setSidebarDragging] = useState(false);
  const [monitorVisible, setMonitorVisible] = useState(true);
  const [followCwd, setFollowCwd] = useState(true);
  const [sftpRefreshSignal, setSftpRefreshSignal] = useState(0);
  const [currentDirEntries, setCurrentDirEntries] = useState<SftpEntry[]>([]);

  // Editor state
  const [openFiles, setOpenFiles] = useState<OpenEditorFile[]>([]);
  const [activeEditorPath, setActiveEditorPath] = useState<string | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [editorMaximized, setEditorMaximized] = useState(false);
  const [editorHeightPct, setEditorHeightPct] = useState(50);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<TerminalPaneHandle | null>(null);
  const sessionHostMapRef = useRef<Map<string, SavedHost>>(new Map());

  // Transfers & Telemetry
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([0, 0, 0, 0, 0, 0, 0, 0]);
  const [netDownHistory, setNetDownHistory] = useState<number[]>([0, 0, 0, 0, 0, 0, 0, 0]);

  // Modals & Floating Tool
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('ai');
  const [configMeta, setConfigMeta] = useState<{ configPath: string; isPortable: boolean } | null>(null);
  const [connManagerOpen, setConnManagerOpen] = useState(false);
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [sshModalHost, setSshModalHost] = useState<SavedHost | null>(null);
  const [sshModalEditOnly, setSshModalEditOnly] = useState(false);
  const [sshModalDefaultFolder, setSshModalDefaultFolder] = useState<string | null>(null);
  const [sshModalDefaultConnType, setSshModalDefaultConnType] = useState<ConnectionType>('ssh');
  const [sshConnecting, setSshConnecting] = useState(false);
  const [sshError, setSshError] = useState<string | null>(null);
  const [connectingOverlay, setConnectingOverlay] = useState<{
    sessionId: string;
    name: string;
    target: string;
    protocolLabel: string;
    timeoutSec: number;
    startedAt: number;
  } | null>(null);
  const [connectElapsedSec, setConnectElapsedSec] = useState(0);
  const cancelledSessionIdsRef = useRef<Set<string>>(new Set());
  const [procModalOpen, setProcModalOpen] = useState(false);
  const [cmdToolOpen, setCmdToolOpen] = useState(false);
  const [cmdToolTab, setCmdToolTab] = useState<'input' | 'saved'>('input');
  const [externalFill, setExternalFill] = useState<{ text: string; seq: number } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((msg: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, msg, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const activeSessionFiles = openFiles.filter((f) => f.sessionId === activeSessionId);

  // Load persisted config on mount
  useEffect(() => {
    window.aiterm
      .getConfig()
      .then((cfg) => {
        setConfig(cfg);
      })
      .catch(() => {});
    window.aiterm
      .getConfigMeta()
      .then((meta) => {
        setConfigMeta(meta);
      })
      .catch(() => {});

    const offCwd = window.aiterm.onSshCwd(({ sessionId, cwd }) => {
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, cwd } : s)));
    });

    const offClosed = window.aiterm.onSshClosed(({ sessionId }) => {
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, connected: false } : s)));
      toast('SSH 会话已断开', 'warning');
    });

    const offTransfer = window.aiterm.onSftpTransfer((item) => {
      setTransfers((prev) => {
        const exists = prev.some((t) => t.id === item.id);
        if (exists) return prev.map((t) => (t.id === item.id ? item : t));
        return [item, ...prev].slice(0, 50);
      });
    });

    return () => {
      offCwd();
      offClosed();
      offTransfer();
    };
  }, [toast]);

  // Live elapsed timer for the "Connecting..." overlay modal
  useEffect(() => {
    if (!connectingOverlay) {
      setConnectElapsedSec(0);
      return;
    }
    setConnectElapsedSec(0);
    const t = window.setInterval(() => {
      setConnectElapsedSec(Math.floor((Date.now() - connectingOverlay.startedAt) / 1000));
    }, 300);
    return () => window.clearInterval(t);
  }, [connectingOverlay]);

  // Telemetry polling every 2.5s when monitor visible & SSH connected (skip for serial sessions)
  useEffect(() => {
    if (!activeSession || !activeSession.connected || activeSession.connectionType === 'serial' || !monitorVisible) {
      if (!activeSession || activeSession.connectionType === 'serial') setTelemetry(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const snap = await window.aiterm.telemetryGet(activeSession.id);
        if (cancelled) return;
        setTelemetry(snap);
        setCpuHistory((prev) => [...prev.slice(-11), snap.cpuTotal]);
        setNetDownHistory((prev) => [...prev.slice(-11), snap.netDownBps]);
      } catch {
        // ignore transient poll error
      }
    };
    poll();
    const timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeSession?.id, activeSession?.connected, monitorVisible]);

  // Connect SSH or Serial Port handler
  const handleConnectSsh = async (host: SavedHost, saveToHosts: boolean) => {
    setSshConnecting(true);
    setSshError(null);
    const sessionId = `sess-${Date.now()}`;
    const isSerial = host.connectionType === 'serial';
    const timeoutSec = Math.max(5, Math.min(300, Number(host.connectTimeoutSec) || 60));
    const protoLabel = isSerial
      ? 'SERIAL'
      : (host.fileProtocol === 'ftp' ? 'FTP' : host.fileProtocol === 'scp' ? 'SCP' : 'SFTP');

    setConnectingOverlay({
      sessionId,
      name: host.name || host.host,
      target: isSerial
        ? `${host.serialPort || host.host} @ ${host.baudRate || host.port || 115200} bps`
        : `${host.username}@${host.host}:${host.port}`,
      protocolLabel: protoLabel,
      timeoutSec: isSerial ? 15 : timeoutSec,
      startedAt: Date.now()
    });

    try {
      if (isSerial) {
        const com = host.serialPort || host.host || 'COM1';
        const baud = Number(host.baudRate) || Number(host.port) || 115200;
        const dataBits = host.dataBits || 8;
        const stopBits = host.stopBits || '1';
        const parity = host.parity || 'none';
        const flowControl = host.flowControl || 'none';

        const res = await window.aiterm.serialConnect({
          sessionId,
          name: host.name,
          serialPort: com,
          baudRate: baud,
          dataBits,
          stopBits,
          parity,
          flowControl
        });
        if (cancelledSessionIdsRef.current.has(sessionId)) {
          await window.aiterm.sshDisconnect(sessionId).catch(() => {});
          return;
        }

        const newSession: ActiveSession = {
          id: sessionId,
          name: host.name,
          connectionType: 'serial',
          host: res.serialPort,
          port: res.baudRate,
          username: 'serial',
          cwd: '~',
          osName: 'Serial',
          osDetail: `${res.serialPort} @ ${res.baudRate} bps`,
          timezone: 'LOCAL',
          connected: true,
          utf8Pty: false,
          fileProtocol: 'sftp',
          serialConfig: {
            serialPort: res.serialPort,
            baudRate: res.baudRate,
            dataBits,
            stopBits,
            parity,
            flowControl
          },
          remoteBins: [],
          remoteHistory: []
        };

        setSessions((prev) => [...prev, newSession]);
        sessionHostMapRef.current.set(sessionId, { ...host });
        setActiveSessionId(sessionId);
        setSshModalOpen(false);
        toast(`已打开串口 ${res.serialPort} (${res.baudRate} bps)`, 'success');
      } else {
        const proto = host.fileProtocol === 'ftp' ? 'ftp' : host.fileProtocol === 'scp' ? 'scp' : 'sftp';
        const res = await window.aiterm.sshConnect({
          sessionId,
          name: host.name,
          host: host.host,
          port: host.port,
          connectTimeoutSec: timeoutSec,
          username: host.username,
          authType: host.authType,
          password: host.password,
          privateKeyPath: host.privateKeyPath,
          passphrase: host.passphrase,
          fileProtocol: proto,
          ftpPort: host.ftpPort || 21,
          ftpSameAsSsh: host.ftpSameAsSsh !== false,
          ftpUsername: host.ftpUsername,
          ftpPassword: host.ftpPassword,
          ftpSecure: host.ftpSecure
        });
        if (cancelledSessionIdsRef.current.has(sessionId)) {
          await window.aiterm.sshDisconnect(sessionId).catch(() => {});
          return;
        }

        const newSession: ActiveSession = {
          id: sessionId,
          name: host.name,
          connectionType: 'ssh',
          host: host.host,
          port: host.port,
          username: host.username,
          cwd: res.cwd,
          osName: res.osName,
          osDetail: res.osDetail,
          timezone: res.timezone,
          connected: true,
          utf8Pty: res.utf8Pty !== false,
          fileProtocol: res.fileProtocol || proto,
          fileProtocolWarning: res.fileProtocolWarning,
          remoteBins: res.remoteBins,
          remoteHistory: res.remoteHistory
        };

        setSessions((prev) => [...prev, newSession]);
        sessionHostMapRef.current.set(sessionId, { ...host });
        setActiveSessionId(sessionId);
        setSshModalOpen(false);
        setActiveRail('files');
        setSidebarVisible(true);
        if (res.fileProtocolWarning) {
          toast(`SSH 已连接，但 ${res.fileProtocolWarning}`, 'warning');
        } else {
          toast(`已连接 ${host.username}@${host.host}:${host.port} (${proto.toUpperCase()})`, 'success');
        }
      }

      if (saveToHosts) {
        const exists = config.hosts.some((h) => h.id === host.id);
        const nextHosts = exists
          ? config.hosts.map((h) => (h.id === host.id ? host : h))
          : [host, ...config.hosts];
        const saved = await window.aiterm.saveHosts(nextHosts);
        setConfig((prev) => ({ ...prev, hosts: saved }));
      }
    } catch (err: any) {
      const rawMsg = String(err?.message || err || '');
      if (cancelledSessionIdsRef.current.has(sessionId) || rawMsg.includes('USER_CANCELLED')) {
        return;
      }
      const cleanMsg = rawMsg
        .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
        .trim();
      const finalMsg =
        cleanMsg || (isSerial ? '打开串口失败，请检查端口号或是否被占用' : 'SSH 连接失败，请检查地址、端口及凭据');
      setSshError(finalMsg);
      toast(`连接失败：${finalMsg}`, 'error');
      // If triggered via 1-click quick-connect (modal closed), pop open the modal so user sees the error & can fix credentials
      setSshModalHost(host);
      setSshModalEditOnly(false);
      setSshModalDefaultConnType(isSerial ? 'serial' : 'ssh');
      setSshModalOpen(true);
    } finally {
      cancelledSessionIdsRef.current.delete(sessionId);
      setConnectingOverlay((cur) => (cur?.sessionId === sessionId ? null : cur));
      setSshConnecting(false);
    }
  };

  const handleCancelConnecting = async () => {
    if (!connectingOverlay) return;
    const { sessionId, name } = connectingOverlay;
    cancelledSessionIdsRef.current.add(sessionId);
    setConnectingOverlay(null);
    setSshConnecting(false);
    try {
      await window.aiterm.sshCancelConnect(sessionId);
    } catch {
      // ignore
    }
    toast(`已停止连接：${name}`, 'info');
  };

  const handleCloseSession = async (id: string) => {
    await window.aiterm.sshDisconnect(id);
    sessionHostMapRef.current.delete(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSessionId === id) {
        setActiveSessionId(next.length ? next[next.length - 1].id : null);
      }
      return next;
    });
    setOpenFiles((prev) => prev.filter((f) => f.sessionId !== id));
  };

  const handleCloseOtherSessions = async (keepId: string) => {
    const toClose = sessions.filter((s) => s.id !== keepId);
    for (const s of toClose) {
      await window.aiterm.sshDisconnect(s.id);
      sessionHostMapRef.current.delete(s.id);
    }
    setSessions((prev) => prev.filter((s) => s.id === keepId));
    setActiveSessionId(keepId);
    setOpenFiles((prev) => prev.filter((f) => f.sessionId === keepId));
  };

  const handleDuplicateSession = async (sourceId: string) => {
    const savedHost = sessionHostMapRef.current.get(sourceId);
    if (!savedHost) {
      toast('未找到原会话连接凭据，请重新创建连接', 'warning');
      return;
    }
    toast(`正在复制会话：${savedHost.name}...`, 'info');
    await handleConnectSsh(savedHost, false);
  };

  const handleUpdateTerminalAppearance = async (patch: Partial<TerminalAppearance>) => {
    const saved = await window.aiterm.saveTerminalAppearance(patch);
    setConfig((prev) => ({ ...prev, terminalAppearance: saved }));
  };

  const handleSaveHostOnly = async (host: SavedHost) => {
    const exists = config.hosts.some((h) => h.id === host.id);
    const nextHosts = exists
      ? config.hosts.map((h) => (h.id === host.id ? host : h))
      : [host, ...config.hosts];
    const saved = await window.aiterm.saveHosts(nextHosts);
    setConfig((prev) => ({ ...prev, hosts: saved }));
    toast(`已保存主机配置：${host.name}`, 'success');
  };

  const handleQuickConnectFromManager = (h: SavedHost) => {
    // Serial or already-credentialed SSH connects immediately; otherwise open modal to enter password
    if (
      h.connectionType === 'serial' ||
      (h.authType === 'password' && h.password) ||
      (h.authType === 'privateKey' && h.privateKeyPath)
    ) {
      toast(`正在连接 ${h.name}...`, 'info');
      handleConnectSsh(h, false);
    } else {
      setSshModalHost(h);
      setSshModalEditOnly(false);
      setSshModalDefaultFolder(h.folderId || null);
      setSshModalDefaultConnType('ssh');
      setSshError(null);
      setSshModalOpen(true);
    }
  };

  // Remote File Open & Monaco Editor Operations
  const handleOpenRemoteFile = async (filePath: string, encoding = 'UTF-8') => {
    if (!activeSession) return;
    const existing = openFiles.find((f) => f.sessionId === activeSession.id && f.path === filePath);
    if (existing && existing.encoding === encoding) {
      setActiveEditorPath(filePath);
      setEditorVisible(true);
      return;
    }
    try {
      const { content, eol } = await window.aiterm.sftpReadFile(activeSession.id, filePath, encoding);
      const name = filePath.split('/').pop() || filePath;
      const fileObj: OpenEditorFile = {
        sessionId: activeSession.id,
        path: filePath,
        name,
        content,
        savedContent: content,
        encoding,
        eol,
        language: detectMonacoLanguage(name, content),
        dirty: false
      };
      setOpenFiles((prev) => {
        const idx = prev.findIndex((f) => f.sessionId === activeSession.id && f.path === filePath);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = fileObj;
          return copy;
        }
        return [...prev, fileObj];
      });
      setActiveEditorPath(filePath);
      setEditorVisible(true);
    } catch (err: any) {
      toast(`打开远程文件失败：${err?.message || err}`, 'error');
    }
  };

  const handleSaveRemoteFile = async (filePath: string) => {
    if (!activeSession) return;
    const file = openFiles.find((f) => f.sessionId === activeSession.id && f.path === filePath);
    if (!file) return;
    try {
      await window.aiterm.sftpWriteFile(activeSession.id, file.path, file.content, file.encoding, file.eol);
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.sessionId === activeSession.id && f.path === filePath
            ? { ...f, savedContent: f.content, dirty: false }
            : f
        )
      );
      toast(`已保存回服务器：${file.path}`, 'success');
    } catch (err: any) {
      toast(`保存失败：${err?.message || err}`, 'error');
    }
  };

  const handleReloadRemoteFile = async (filePath: string) => {
    const file = openFiles.find((f) => f.sessionId === activeSessionId && f.path === filePath);
    if (!activeSession || !file) return;
    try {
      const { content, eol } = await window.aiterm.sftpReadFile(activeSession.id, filePath, file.encoding);
      setOpenFiles((prev) =>
        prev.map((f) =>
          f.sessionId === activeSession.id && f.path === filePath
            ? { ...f, content, savedContent: content, eol, language: detectMonacoLanguage(f.name, content), dirty: false }
            : f
        )
      );
      toast(`已从服务器重新加载 ${file.name}`);
    } catch (err: any) {
      toast(`重新加载失败：${err?.message || err}`, 'error');
    }
  };

  const handleDownloadEditorFile = async (filePath: string) => {
    if (!activeSession) return;
    const name = filePath.split('/').pop() || 'file.txt';
    const savePath = await window.aiterm.pickDownloadPath(name);
    if (!savePath) return;
    try {
      await window.aiterm.sftpDownload(activeSession.id, filePath, savePath);
      toast(`已下载到本地：${name}`, 'success');
    } catch (err: any) {
      toast(`下载失败：${err?.message || err}`, 'error');
    }
  };

  // Horizontal left sidebar resizer drag
  const handleStartSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    setSidebarDragging(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    let latestW = startW;
    const onMove = (ev: MouseEvent) => {
      latestW = Math.min(560, Math.max(180, startW + (ev.clientX - startX)));
      setSidebarWidth(latestW);
    };
    const onUp = () => {
      setSidebarDragging(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        localStorage.setItem('aiterm_sidebar_width', String(Math.round(latestW)));
      } catch {
        // ignore
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleSavePasswordTemplates = useCallback(async (list: PasswordTemplate[]) => {
    const saved = await window.aiterm.savePasswordTemplates(list);
    setConfig((prev) => ({ ...prev, passwordTemplates: saved }));
  }, []);

  const openSettingsModal = useCallback((initialTab: SettingsTab = 'ai') => {
    setSettingsTab(initialTab);
    setApiModalOpen(true);
  }, []);

  // Vertical resizer drag
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = centerRef.current;
    if (!container) return;
    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const pct = Math.min(82, Math.max(18, ((ev.clientY - rect.top) / rect.height) * 100));
      setEditorHeightPct(pct);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const hostFavKey = activeSession ? `${activeSession.username}@${activeSession.host}:${activeSession.port}` : '';
  const currentFavorites = (hostFavKey && config.favorites[hostFavKey]) || [];
  const showEditor = editorVisible && activeSessionFiles.length > 0;

  return (
    <div className="flex flex-col h-full w-full bg-[#0c0d0f] text-[#eceef1] overflow-hidden">
      {/* 1. Custom Electron Titlebar */}
      <TitleBar
        sessions={sessions}
        activeSessionId={activeSessionId}
        aiConfig={config.ai}
        monitorVisible={monitorVisible}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          const sessionFile = openFiles.find((f) => f.sessionId === id);
          setActiveEditorPath(sessionFile ? sessionFile.path : null);
        }}
        onCloseSession={handleCloseSession}
        onCloseOtherSessions={handleCloseOtherSessions}
        onDuplicateSession={handleDuplicateSession}
        onSaveSessionOutput={(id) => terminalRef.current?.saveOutput(id)}
        onSearchSession={(id) => {
          setActiveSessionId(id);
          setTimeout(() => terminalRef.current?.openSearch(), 40);
        }}
        onClearSession={(id) => terminalRef.current?.clearBuffer(id)}
        onOpenConnManager={() => setConnManagerOpen(true)}
        onOpenNewSsh={() => {
          setSshModalHost(null);
          setSshModalEditOnly(false);
          setSshModalDefaultFolder(null);
          setSshModalDefaultConnType('ssh');
          setSshError(null);
          setSshModalOpen(true);
        }}
        onToggleTriggerMode={async () => {
          const nextMode = config.ai.triggerMode === 'auto' ? 'prefix' : 'auto';
          const saved = await window.aiterm.saveAiConfig({ triggerMode: nextMode });
          setConfig((prev) => ({ ...prev, ai: saved }));
          toast(nextMode === 'auto' ? '已切换：智能自动识别自然语言' : '已切换：# / ? 前缀触发 AI');
        }}
        onOpenApiModal={() => openSettingsModal('ai')}
        onToggleMonitor={() => setMonitorVisible((v) => !v)}
      />

      {/* 2. Main 3-Column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* 2A. Far-left Rail */}
        <ActivityRail
          activeRail={activeRail}
          sidebarVisible={sidebarVisible}
          transferCount={transfers.length}
          onSelectRail={(tab) => {
            if (activeRail === tab && sidebarVisible) setSidebarVisible(false);
            else {
              setActiveRail(tab);
              setSidebarVisible(true);
            }
          }}
          onToggleSidebar={() => setSidebarVisible((v) => !v)}
          onOpenSettings={() => openSettingsModal('ai')}
        />

        {/* 2B. Left Sidebar (Resizable width via draggable border handle) */}
        {sidebarVisible && (
          <>
            <section
              style={{ width: sidebarWidth }}
              className="shrink-0 bg-[#141518] border-r border-[#26282e] flex flex-col min-h-0"
            >
            {activeRail === 'files' && (
              <SftpSidebar
                session={activeSession}
                activeEditorPath={showEditor ? activeEditorPath : null}
                followCwd={followCwd}
                favorites={currentFavorites}
                refreshSignal={sftpRefreshSignal}
                onToggleFollowCwd={() => {
                  const next = !followCwd;
                  setFollowCwd(next);
                  toast(
                    next
                      ? `已开启跟随终端目录，立即同步至 ${activeSession?.cwd || '终端目录'}`
                      : '已取消跟随终端目录，可自由浏览任意文件夹'
                  );
                }}
                onOpenFile={(p) => handleOpenRemoteFile(p)}
                onCdInTerminal={(dir) => {
                  if (activeSession) {
                    window.aiterm.sshWrite(activeSession.id, `cd '${dir.replace(/'/g, `'\\''`)}'\r`);
                    toast(`终端已切换到 ${dir}`, 'success');
                  }
                }}
                onUpdateFavorites={async (paths) => {
                  if (!hostFavKey) return;
                  const favs = await window.aiterm.saveFavorites(hostFavKey, paths);
                  setConfig((prev) => ({ ...prev, favorites: favs }));
                }}
                onDirEntriesLoaded={(_dir, entries) => setCurrentDirEntries(entries)}
                onToast={toast}
              />
            )}
            {activeRail === 'hosts' && (
              <HostsPanel
                hosts={config.hosts}
                folders={config.hostFolders || []}
                onConnectHost={(h) => handleQuickConnectFromManager(h)}
                onAddHost={() => {
                  setSshModalHost(null);
                  setSshModalEditOnly(false);
                  setSshModalDefaultFolder(null);
                  setSshError(null);
                  setSshModalOpen(true);
                }}
                onOpenManager={() => setConnManagerOpen(true)}
                onDeleteHost={async (id) => {
                  const next = config.hosts.map((h) => (h.id === id ? { ...h, deleted: true } : h));
                  const saved = await window.aiterm.saveHosts(next);
                  setConfig((prev) => ({ ...prev, hosts: saved }));
                  toast('已移入回收站（在连接管理器中可恢复）', 'warning');
                }}
              />
            )}
            {activeRail === 'transfers' && (
              <TransfersPanel transfers={transfers} onClear={() => setTransfers([])} />
            )}
            {activeRail === 'snippets' && (
              <SnippetsPanel
                commands={config.quickCommands}
                onRunCommand={(qc: QuickCommand) => {
                  if (!activeSession?.connected) {
                    toast('请先连接 SSH 服务器', 'warning');
                    return;
                  }
                  window.aiterm.sshWrite(activeSession.id, qc.cmd + '\r');
                  toast(`已执行：${qc.name}`, 'success');
                }}
                onFillCommand={(cmd) => setExternalFill({ text: cmd, seq: Date.now() })}
                onOpenCmdTool={() => {
                  setCmdToolTab('saved');
                  setCmdToolOpen(true);
                }}
              />
            )}
            </section>
            <div
              onMouseDown={handleStartSidebarResize}
              onDoubleClick={() => {
                setSidebarWidth(272);
                try {
                  localStorage.setItem('aiterm_sidebar_width', '272');
                } catch {
                  // ignore
                }
              }}
              className={`sidebar-resizer shrink-0 ${sidebarDragging ? 'dragging' : ''}`}
              title="左右拖动调整文件侧边栏宽度（双击恢复默认）"
            />
          </>
        )}

        {/* 2C. Center Vertical Split: Top Monaco Editor + Bottom Unified AI Terminal */}
        <main ref={centerRef} className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0c0d0f] overflow-hidden">
          {showEditor && (
            <MonacoEditorPane
              files={activeSessionFiles}
              activePath={activeEditorPath}
              heightPct={editorHeightPct}
              maximized={editorMaximized}
              onSelectFile={(p) => setActiveEditorPath(p)}
              onCloseFile={(p) => {
                setOpenFiles((prev) => {
                  const next = prev.filter((f) => !(f.sessionId === activeSessionId && f.path === p));
                  const remForSession = next.filter((f) => f.sessionId === activeSessionId);
                  if (activeEditorPath === p) {
                    setActiveEditorPath(remForSession.length ? remForSession[remForSession.length - 1].path : null);
                    if (!remForSession.length) {
                      setEditorVisible(false);
                      setEditorMaximized(false);
                    }
                  }
                  return next;
                });
              }}
              onChangeContent={(p, content) => {
                setOpenFiles((prev) =>
                  prev.map((f) =>
                    f.sessionId === activeSessionId && f.path === p
                      ? { ...f, content, dirty: content !== f.savedContent }
                      : f
                  )
                );
              }}
              onChangeEncoding={(p, enc) => handleOpenRemoteFile(p, enc)}
              onChangeLanguage={(p, lang) => {
                setOpenFiles((prev) =>
                  prev.map((f) => (f.sessionId === activeSessionId && f.path === p ? { ...f, language: lang } : f))
                );
              }}
              onToggleEol={(p) => {
                setOpenFiles((prev) =>
                  prev.map((f) =>
                    f.sessionId === activeSessionId && f.path === p
                      ? { ...f, eol: f.eol === 'LF' ? 'CRLF' : 'LF', dirty: true }
                      : f
                  )
                );
              }}
              onSaveFile={handleSaveRemoteFile}
              onReloadFile={handleReloadRemoteFile}
              onDownloadFile={handleDownloadEditorFile}
              onToggleMaximize={() => setEditorMaximized((v) => !v)}
              onHidePane={() => {
                setEditorVisible(false);
                setEditorMaximized(false);
              }}
            />
          )}

          {showEditor && !editorMaximized && (
            <div onMouseDown={handleStartResize} className="split-resizer shrink-0" title="拖动调整编辑器与终端高度" />
          )}

          <div className={showEditor && editorMaximized ? 'hidden' : 'flex-1 flex flex-col min-h-0 min-w-0'}>
            <TerminalPane
              ref={terminalRef}
              session={activeSession}
              openSessionIds={sessions.map((s) => s.id)}
              aiConfig={config.ai}
              terminalAppearance={config.terminalAppearance}
              quickCommands={config.quickCommands}
              cmdHistory={config.cmdHistory}
              currentDirEntries={currentDirEntries}
              editorVisible={editorVisible}
              hasOpenFiles={activeSessionFiles.length > 0}
              cmdToolOpen={cmdToolOpen}
              cmdToolTab={cmdToolTab}
              onToggleCmdTool={(open, tab) => {
                if (tab) setCmdToolTab(tab);
                setCmdToolOpen(open);
              }}
              onToggleEditorVisible={() => {
                setEditorVisible((v) => !v);
                setEditorMaximized(false);
              }}
              onOpenNewSsh={() => {
                setSshModalHost(config.hosts.find((h) => !h.deleted && h.connectionType !== 'serial') || null);
                setSshModalEditOnly(false);
                setSshModalDefaultFolder(null);
                setSshModalDefaultConnType('ssh');
                setSshError(null);
                setSshModalOpen(true);
              }}
              onRecordHistory={async (cmd, desc) => {
                const updated = await window.aiterm.addCommandHistory(cmd, desc);
                setConfig((prev) => ({ ...prev, cmdHistory: updated }));
              }}
              onSaveQuickCommands={async (list) => {
                const saved = await window.aiterm.saveQuickCommands(list);
                setConfig((prev) => ({ ...prev, quickCommands: saved }));
              }}
              onUpdateTerminalAppearance={handleUpdateTerminalAppearance}
              onOpenAppearanceSettings={() => openSettingsModal('appearance')}
              onAfterCommandExecuted={() => setSftpRefreshSignal((n) => n + 1)}
              onToast={toast}
              externalFillText={externalFill}
            />
          </div>
        </main>

        {/* 2D. Right Server Telemetry Monitor */}
        {monitorVisible && (
          <MonitorSidebar
            session={activeSession}
            telemetry={telemetry}
            cpuHistory={cpuHistory}
            netDownHistory={netDownHistory}
            onClose={() => setMonitorVisible(false)}
            onOpenProcessModal={() => setProcModalOpen(true)}
            onCopyIp={(ip) => {
              navigator.clipboard?.writeText(ip);
              toast(`已复制服务器 IP: ${ip}`, 'success');
            }}
          />
        )}
      </div>

      {/* 3. Status Bar */}
      <footer className="h-[24px] shrink-0 bg-[#141518] border-t border-[#26282e] px-3 flex items-center justify-between text-[11px] text-[#7a808c]">
        <div className="flex items-center gap-3 min-w-0 overflow-hidden">
          {activeSession?.connected ? (
            <span className="flex items-center gap-1.5 text-[#9a9fa8] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />
              <span className="font-mono">
                {activeSession.connectionType === 'serial'
                  ? `${activeSession.host} · ${activeSession.port} bps`
                  : `${activeSession.username}@${activeSession.host}:${activeSession.port}`}
              </span>
              <span
                className={`px-1 rounded bg-[#1b1c20] text-[10px] font-mono ${
                  activeSession.connectionType === 'serial' ? 'text-[#d8b4fe]' : 'text-[#7a808c]'
                }`}
              >
                {activeSession.connectionType === 'serial' ? 'SERIAL' : activeSession.fileProtocol.toUpperCase()}
              </span>
            </span>
          ) : (
            <span>未连接服务器</span>
          )}
          {telemetry && (
            <span className="hidden md:inline font-mono tabular-nums text-[#7a808c]">
              CPU {telemetry.cpuTotal.toFixed(1)}% · MEM {(telemetry.memUsedBytes / 1024 ** 3).toFixed(1)}/
              {(telemetry.memTotalBytes / 1024 ** 3).toFixed(1)}G
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0 font-mono">
          <span>{config.ai.model}</span>
          <span className="text-[#4ade80]">Inline AI Ready</span>
        </div>
      </footer>

      {/* 4. Modals */}
      <ApiSettingsModal
        open={apiModalOpen}
        initialTab={settingsTab}
        config={config.ai}
        terminalAppearance={config.terminalAppearance}
        passwordTemplates={config.passwordTemplates || []}
        configMeta={configMeta}
        onClose={() => setApiModalOpen(false)}
        onSave={async (ai) => {
          const saved = await window.aiterm.saveAiConfig(ai);
          setConfig((prev) => ({ ...prev, ai: saved }));
          toast(`已保存 AI 模型配置：${saved.model}`, 'success');
        }}
        onUpdateTerminalAppearance={handleUpdateTerminalAppearance}
        onSavePasswordTemplates={handleSavePasswordTemplates}
        onToast={toast}
      />

      <ConnectionManagerModal
        open={connManagerOpen}
        hosts={config.hosts}
        folders={config.hostFolders || []}
        onClose={() => setConnManagerOpen(false)}
        onConnectHost={handleQuickConnectFromManager}
        onEditHost={(h) => {
          setSshModalHost(h);
          setSshModalEditOnly(true);
          setSshModalDefaultFolder(h.folderId || null);
          setSshError(null);
          setSshModalOpen(true);
        }}
        onCreateHost={(fid, ct) => {
          setSshModalHost(null);
          setSshModalEditOnly(false);
          setSshModalDefaultFolder(fid || null);
          setSshModalDefaultConnType(ct || 'ssh');
          setSshError(null);
          setSshModalOpen(true);
        }}
        onSaveHosts={async (list) => {
          const saved = await window.aiterm.saveHosts(list);
          setConfig((prev) => ({ ...prev, hosts: saved }));
        }}
        onSaveFolders={async (list) => {
          const saved = await window.aiterm.saveHostFolders(list);
          setConfig((prev) => ({ ...prev, hostFolders: saved }));
        }}
        onToast={toast}
      />

      <NewSshModal
        open={sshModalOpen}
        initialHost={sshModalHost}
        folders={config.hostFolders || []}
        passwordTemplates={config.passwordTemplates || []}
        defaultFolderId={sshModalDefaultFolder}
        defaultConnectionType={sshModalDefaultConnType}
        editOnly={sshModalEditOnly}
        connecting={sshConnecting}
        errorMsg={sshError}
        onClose={() => setSshModalOpen(false)}
        onConnect={handleConnectSsh}
        onSaveOnly={handleSaveHostOnly}
        onSavePasswordTemplates={handleSavePasswordTemplates}
        onOpenTemplateManager={() => {
          setSshModalOpen(false);
          openSettingsModal('templates');
        }}
        onToast={toast}
      />

      <ProcessModal
        open={procModalOpen}
        sessionId={activeSession?.connected ? activeSession.id : null}
        onClose={() => setProcModalOpen(false)}
        onToast={toast}
      />

      {/* Active Connecting Progress Modal with Stop/Cancel Button */}
      {connectingOverlay && (
        <div
          data-testid="connecting-modal"
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-[#1b1d23] border border-[#323642] shadow-[0_20px_60px_rgba(0,0,0,0.85)] p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#3b82f6]/15 border border-[#3b82f6]/40 flex items-center justify-center shrink-0">
                <svg className="w-4 h-4 text-[#60a5fa] animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                  <path
                    className="opacity-90"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                  />
                </svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#eceef1] truncate">
                  正在连接 · {connectingOverlay.name}
                </div>
                <div className="text-[11px] font-mono text-[#9a9fa8] mt-0.5 truncate">
                  {connectingOverlay.target}
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[11px] text-[#7a808c]">
                  <span className="px-1.5 py-0.5 rounded bg-[#141518] border border-[#26282e] font-mono text-[10px] text-[#93c5fd]">
                    {connectingOverlay.protocolLabel}
                  </span>
                  <span className="font-mono tabular-nums">
                    已耗时 {connectElapsedSec}s / 超时上限 {connectingOverlay.timeoutSec}s
                  </span>
                </div>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#121317] overflow-hidden border border-[#26282e]">
              <div
                className="h-full bg-[#3b82f6] transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(8, (connectElapsedSec / Math.max(1, connectingOverlay.timeoutSec)) * 100))}%`
                }}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-[#7a808c]">正在进行握手与认证，可随时中断</span>
              <button
                type="button"
                onClick={handleCancelConnecting}
                className="px-3.5 py-1.5 rounded-lg border border-[#ef4444]/60 bg-[#ef4444]/15 hover:bg-[#ef4444]/25 text-[#fca5a5] hover:text-white text-xs font-medium transition-colors"
              >
                停止连接
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Toasts */}
      <div className="fixed bottom-8 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-3 py-2 rounded-lg bg-[#18191d] border shadow-xl text-xs text-[#eceef1] ${
              t.tone === 'success'
                ? 'border-[#22c55e]/60'
                : t.tone === 'warning'
                  ? 'border-[#f59e0b]/60'
                  : t.tone === 'error'
                    ? 'border-[#ef4444]/60'
                    : 'border-[#3b82f6]/60'
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
