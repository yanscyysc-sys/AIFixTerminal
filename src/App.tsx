import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Loader2 } from 'lucide-react';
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
import { QuickCommandPicker, isQuickCommandShortcut } from './components/QuickCommandPicker';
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

function cleanConnectError(err: any, fallback: string): string {
  const raw = String(err?.message || err || '');
  const clean = raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim();
  return clean || fallback;
}

function buildStoppedPrompt(reason?: string): string {
  const cleanReason = (reason || 'Software caused connection abort').trim();
  return (
    `\r\n\x1b[31mNetwork error: ${cleanReason}\x1b[0m\r\n` +
    `\r\n\x1b[31mSession stopped\x1b[0m\r\n` +
    `    - Press \x1b[35m<Return>\x1b[0m to exit tab\r\n` +
    `    - Press \x1b[35mR\x1b[0m to restart session\r\n` +
    `    - Press \x1b[35mS\x1b[0m to save terminal output to file\r\n`
  );
}

// Build the shell command that changes the terminal's directory, per session/shell kind.
function buildCdCommand(session: ActiveSession, dir: string): string {
  const kind = session.connectionType === 'local' ? session.localConfig?.shellKind || 'posix' : 'posix';
  if (kind === 'powershell') {
    return `Set-Location -LiteralPath '${dir.replace(/'/g, "''")}'\r`;
  }
  if (kind === 'cmd') {
    const winDir = dir.replace(/\//g, '\\').replace(/"/g, '');
    return `cd /d "${winDir}"\r`;
  }
  return `cd '${dir.replace(/'/g, `'\\''`)}'\r`;
}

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
  const [sftpUploadRefresh, setSftpUploadRefresh] = useState<{ sessionId: string; dir: string; seq: number } | null>(null);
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
  const [sshError, setSshError] = useState<string | null>(null);
  const sessionsRef = useRef<ActiveSession[]>(sessions);
  const configRef = useRef<AppConfig>(config);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  const manualClosingIdsRef = useRef<Set<string>>(new Set());
  const restartingIdsRef = useRef<Set<string>>(new Set());
  const sessionGenRef = useRef<Map<string, number>>(new Map());
  const reconnectWaitersRef = useRef<Map<string, { timer: number; wake: () => void }>>(new Map());
  const editingSessionIdRef = useRef<string | null>(null);
  const [procModalOpen, setProcModalOpen] = useState(false);

  sessionsRef.current = sessions;
  configRef.current = config;
  activeSessionIdRef.current = activeSessionId;
  const [cmdToolOpen, setCmdToolOpen] = useState(false);
  const [cmdToolTab, setCmdToolTab] = useState<'input' | 'saved'>('input');
  const [quickPickerOpen, setQuickPickerOpen] = useState(false);
  const [externalFill, setExternalFill] = useState<{ text: string; seq: number } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((msg: string, tone: ToastItem['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, msg, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  // Global shortcut to open Quick Command Picker:
  // Windows/Linux: Alt + Space | macOS: Cmd + Shift + P
  useEffect(() => {
    const platform = window.aiterm?.platform || '';
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isQuickCommandShortcut(e, platform)) return;
      if (e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (apiModalOpen || connManagerOpen || sshModalOpen || procModalOpen) return;
      e.preventDefault();
      e.stopPropagation();
      setQuickPickerOpen((open) => {
        if (open) {
          requestAnimationFrame(() => terminalRef.current?.focus());
        }
        return !open;
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [apiModalOpen, connManagerOpen, sshModalOpen, procModalOpen]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const activeSessionFiles = openFiles.filter((f) => f.sessionId === activeSessionId);

  const getEffectiveAutoReconnectSec = useCallback((host?: SavedHost | null): number => {
    if (host?.connectionType === 'local') return 0; // local shells never auto-reconnect
    if (host && typeof host.autoReconnectSec === 'number' && Number.isFinite(host.autoReconnectSec)) {
      return Math.max(0, Math.min(300, Math.round(host.autoReconnectSec)));
    }
    const globalVal = configRef.current.terminalAppearance?.defaultAutoReconnectSec;
    if (typeof globalVal === 'number' && Number.isFinite(globalVal)) {
      return Math.max(0, Math.min(300, Math.round(globalVal)));
    }
    return 30;
  }, []);

  const bumpSessionGen = useCallback((sessionId: string): number => {
    const next = (sessionGenRef.current.get(sessionId) || 0) + 1;
    sessionGenRef.current.set(sessionId, next);
    const waiter = reconnectWaitersRef.current.get(sessionId);
    if (waiter) {
      window.clearTimeout(waiter.timer);
      reconnectWaitersRef.current.delete(sessionId);
      waiter.wake();
    }
    return next;
  }, []);

  const transitionSessionToStopped = useCallback((sessionId: string, reason: string) => {
    const cleanReason = (reason || 'Software caused connection abort').trim();
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              status: 'stopped',
              connected: false,
              statusMessage: cleanReason,
              stoppedSeq: (s.stoppedSeq || 0) + 1,
              connectStartedAt: undefined,
              reconnectStartedAt: undefined,
              reconnectDeadlineAt: undefined,
              reconnectAttempt: undefined
            }
          : s
      )
    );
    terminalRef.current?.writeLocal(sessionId, buildStoppedPrompt(cleanReason));
  }, []);

  const connectBackendForHost = useCallback(async (sessionId: string, host: SavedHost, timeoutSec: number) => {
    if (host.connectionType === 'local') {
      const prevCfg = sessionsRef.current.find((s) => s.id === sessionId)?.localConfig;
      const res = await window.aiterm.localConnect({
        sessionId,
        name: host.name,
        shell: host.localShell || prevCfg?.shell || '',
        cwd: host.localCwd || '',
        cols: 120,
        rows: 30
      });
      return {
        isLocal: true as const,
        isSerial: false as const,
        localRes: res
      };
    }
    const isSerial = host.connectionType === 'serial';
    if (isSerial) {
      const com = host.serialPort || host.host || (window.aiterm?.platform === 'darwin' ? '' : 'COM1');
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
      return {
        isLocal: false as const,
        isSerial: true as const,
        serialRes: res,
        serialConfig: {
          serialPort: res.serialPort,
          baudRate: res.baudRate,
          dataBits,
          stopBits,
          parity,
          flowControl
        }
      };
    }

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
    return {
      isLocal: false as const,
      isSerial: false as const,
      proto,
      sshRes: res
    };
  }, []);

  const applyConnectedToSession = useCallback(
    (
      sessionId: string,
      host: SavedHost,
      result: Awaited<ReturnType<typeof connectBackendForHost>>,
      isReconnect: boolean
    ) => {
      if (result.isLocal) {
        const { localRes } = result;
        const shellName = (localRes.shell || '').split(/[\\/]/).pop() || 'shell';
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  name: host.name || s.name || '本机终端',
                  connectionType: 'local',
                  host: 'localhost',
                  port: 0,
                  username: '',
                  cwd: localRes.cwd,
                  osName: localRes.osName,
                  osDetail: localRes.osDetail,
                  timezone: localRes.timezone,
                  connected: true,
                  status: 'connected',
                  utf8Pty: localRes.utf8Pty !== false,
                  fileProtocol: 'local',
                  fileProtocolWarning: undefined,
                  localConfig: {
                    shell: localRes.shell,
                    cwd: host.localCwd || localRes.cwd,
                    shellKind: localRes.shellKind
                  },
                  remoteBins: localRes.remoteBins,
                  remoteHistory: localRes.remoteHistory,
                  reconnectTimeoutSec: 0,
                  connectStartedAt: undefined,
                  reconnectStartedAt: undefined,
                  reconnectDeadlineAt: undefined,
                  reconnectAttempt: undefined,
                  statusMessage: undefined
                }
              : s
          )
        );
        if (!isReconnect && activeSessionIdRef.current === sessionId) {
          setActiveRail('files');
          setSidebarVisible(true);
        }
        if (isReconnect) {
          setSftpRefreshSignal((n) => n + 1);
          toast(`本机终端已重新启动：${shellName}`, 'success');
        }
        return;
      }
      if (result.isSerial) {
        const { serialRes, serialConfig } = result;
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  name: host.name || serialRes.serialPort,
                  connectionType: 'serial',
                  host: serialRes.serialPort,
                  port: serialRes.baudRate,
                  username: 'serial',
                  cwd: '~',
                  osName: 'Serial',
                  osDetail: `${serialRes.serialPort} @ ${serialRes.baudRate} bps`,
                  timezone: 'LOCAL',
                  connected: true,
                  status: 'connected',
                  utf8Pty: false,
                  fileProtocol: 'sftp',
                  serialConfig,
                  connectStartedAt: undefined,
                  reconnectStartedAt: undefined,
                  reconnectDeadlineAt: undefined,
                  reconnectAttempt: undefined,
                  statusMessage: undefined
                }
              : s
          )
        );
        toast(
          isReconnect
            ? `串口已重新连接：${serialRes.serialPort}`
            : `已打开串口 ${serialRes.serialPort} (${serialRes.baudRate} bps)`,
          'success'
        );
      } else {
        const { sshRes, proto } = result;
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  name: host.name || `${host.username}@${host.host}`,
                  connectionType: 'ssh',
                  host: host.host,
                  port: host.port,
                  username: host.username,
                  cwd: sshRes.cwd,
                  osName: sshRes.osName,
                  osDetail: sshRes.osDetail,
                  timezone: sshRes.timezone,
                  connected: true,
                  status: 'connected',
                  utf8Pty: sshRes.utf8Pty !== false,
                  fileProtocol: sshRes.fileProtocol || proto,
                  fileProtocolWarning: sshRes.fileProtocolWarning,
                  remoteBins: sshRes.remoteBins,
                  remoteHistory: sshRes.remoteHistory,
                  connectStartedAt: undefined,
                  reconnectStartedAt: undefined,
                  reconnectDeadlineAt: undefined,
                  reconnectAttempt: undefined,
                  statusMessage: undefined
                }
              : s
          )
        );
        if (!isReconnect && activeSessionIdRef.current === sessionId) {
          setActiveRail('files');
          setSidebarVisible(true);
        }
        if (isReconnect) {
          setSftpRefreshSignal((n) => n + 1);
          toast(`已恢复连接：${host.name || host.host}`, 'success');
        } else if (sshRes.fileProtocolWarning) {
          toast(`SSH 已连接，但 ${sshRes.fileProtocolWarning}`, 'warning');
        } else {
          toast(`已连接 ${host.username}@${host.host}:${host.port} (${proto.toUpperCase()})`, 'success');
        }
      }
    },
    [toast]
  );

  const runAutoReconnectLoop = useCallback(
    async (sessionId: string, host: SavedHost, autoSec: number, initialReason: string) => {
      const myGen = bumpSessionGen(sessionId);
      const startedAt = Date.now();
      const deadlineAt = startedAt + autoSec * 1000;
      let lastErr = initialReason || 'Connection lost';

      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                status: 'reconnecting',
                connected: false,
                reconnectStartedAt: startedAt,
                reconnectDeadlineAt: deadlineAt,
                reconnectTimeoutSec: autoSec,
                reconnectAttempt: 1,
                statusMessage: lastErr
              }
            : s
        )
      );

      // Ensure any half-dead client/socket on Electron main is completely destroyed before retry #1
      await window.aiterm.sshDisconnect(sessionId).catch(() => {});
      if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
        return;
      }

      // Brief settle delay (500ms, wakeable via "立即重试") so network/socket teardown settles and UI reflects reconnecting
      const initialWait = Math.min(500, Math.max(0, deadlineAt - Date.now()));
      if (initialWait > 0) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            reconnectWaitersRef.current.delete(sessionId);
            resolve();
          }, initialWait);
          reconnectWaitersRef.current.set(sessionId, { timer, wake: resolve });
        });
      }

      let attempt = 0;
      while (true) {
        if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
          return;
        }
        const remainingMs = deadlineAt - Date.now();
        if (remainingMs <= 0) break;

        attempt += 1;
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  status: 'reconnecting',
                  connected: false,
                  reconnectAttempt: attempt,
                  statusMessage: lastErr
                }
              : s
          )
        );

        const attemptTimeoutSec = Math.max(2, Math.ceil(remainingMs / 1000));
        try {
          const result = await connectBackendForHost(sessionId, host, attemptTimeoutSec);
          if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
            await window.aiterm.sshDisconnect(sessionId).catch(() => {});
            return;
          }
          applyConnectedToSession(sessionId, host, result, true);
          return;
        } catch (err: any) {
          if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
            return;
          }
          const raw = String(err?.message || err || '');
          if (raw.includes('USER_CANCELLED')) return;
          lastErr = cleanConnectError(err, lastErr || 'Network error');
        }

        const leftAfterFail = deadlineAt - Date.now();
        if (leftAfterFail <= 0) break;

        const waitMs = Math.min(2000, leftAfterFail);
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            reconnectWaitersRef.current.delete(sessionId);
            resolve();
          }, waitMs);
          reconnectWaitersRef.current.set(sessionId, { timer, wake: resolve });
        });
      }

      if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
        return;
      }
      const stopMsg = lastErr
        ? `${lastErr}（自动重连 ${autoSec}s 超时）`
        : `连接已断开（自动重连 ${autoSec}s 超时）`;
      transitionSessionToStopped(sessionId, stopMsg);
    },
    [bumpSessionGen, connectBackendForHost, applyConnectedToSession, transitionSessionToStopped]
  );

  const runSingleConnect = useCallback(
    async (sessionId: string, host: SavedHost, mode: 'initial' | 'restart') => {
      const myGen = bumpSessionGen(sessionId);
      const isSerial = host.connectionType === 'serial';
      const isLocal = host.connectionType === 'local';
      const timeoutSec = isSerial || isLocal ? 15 : Math.max(5, Math.min(300, Number(host.connectTimeoutSec) || 60));

      if (mode === 'restart') {
        const now = Date.now();
        terminalRef.current?.writeLocal(sessionId, '\r\n\x1b[36mRestarting session...\x1b[0m\r\n');
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  name: host.name || s.name,
                  host: isLocal ? 'localhost' : isSerial ? (host.serialPort || host.host || '') : host.host,
                  port: isLocal ? 0 : isSerial ? (Number(host.baudRate) || Number(host.port) || 115200) : (host.port || 22),
                  username: isLocal ? '' : isSerial ? 'serial' : host.username,
                  status: 'reconnecting',
                  connected: false,
                  connectTimeoutSec: timeoutSec,
                  reconnectTimeoutSec: getEffectiveAutoReconnectSec(host),
                  reconnectStartedAt: now,
                  reconnectDeadlineAt: now + timeoutSec * 1000,
                  reconnectAttempt: 1,
                  statusMessage: undefined
                }
              : s
          )
        );
      }

      try {
        if (mode === 'restart') {
          await window.aiterm.sshCancelConnect(sessionId).catch(() => {});
          await window.aiterm.sshDisconnect(sessionId).catch(() => {});
          if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
            return;
          }
        }
        const result = await connectBackendForHost(sessionId, host, timeoutSec);
        if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
          await window.aiterm.sshDisconnect(sessionId).catch(() => {});
          return;
        }
        applyConnectedToSession(sessionId, host, result, mode === 'restart');
      } catch (err: any) {
        if (sessionGenRef.current.get(sessionId) !== myGen || manualClosingIdsRef.current.has(sessionId)) {
          return;
        }
        const rawMsg = String(err?.message || err || '');
        if (rawMsg.includes('USER_CANCELLED')) return;
        const finalMsg = cleanConnectError(
          err,
          isLocal
            ? '启动本机终端失败，请检查 Shell 路径与工作目录'
            : isSerial
              ? '打开串口失败，请检查端口号或是否被占用'
              : 'SSH 连接失败，请检查地址、端口及凭据'
        );
        transitionSessionToStopped(sessionId, finalMsg);
        toast(`${host.name || host.host} 连接失败：${finalMsg}`, 'error');
      } finally {
        if (sessionGenRef.current.get(sessionId) === myGen) {
          restartingIdsRef.current.delete(sessionId);
        }
      }
    },
    [bumpSessionGen, connectBackendForHost, applyConnectedToSession, getEffectiveAutoReconnectSec, transitionSessionToStopped, toast]
  );

  // Load persisted config on mount & subscribe to SSH/SFTP events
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

    const offClosed = window.aiterm.onSshClosed(({ sessionId, reason }) => {
      if (manualClosingIdsRef.current.has(sessionId)) return;
      const cur = sessionsRef.current.find((s) => s.id === sessionId);
      if (!cur || cur.status !== 'connected') return;

      const host = sessionHostMapRef.current.get(sessionId);
      const autoSec = getEffectiveAutoReconnectSec(host);
      if (autoSec > 0 && host) {
        void runAutoReconnectLoop(sessionId, host, autoSec, reason || 'Software caused connection abort');
      } else {
        transitionSessionToStopped(sessionId, reason || 'Software caused connection abort');
      }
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
  }, [getEffectiveAutoReconnectSec, runAutoReconnectLoop, transitionSessionToStopped]);

  // Telemetry polling every 2.5s when monitor visible & SSH connected (skip for serial sessions)
  useEffect(() => {
    if (!activeSession || !activeSession.connected || activeSession.connectionType === 'serial' || !monitorVisible) {
      // (local sessions DO poll telemetry; only serial is skipped)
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

  // Non-blocking per-tab SSH or Serial Port connection handler
  const handleConnectSsh = async (host: SavedHost, saveToHosts: boolean) => {
    setSshError(null);
    setSshModalOpen(false);
    setConnManagerOpen(false);

    if (saveToHosts) {
      const curHosts = configRef.current.hosts;
      const exists = curHosts.some((h) => h.id === host.id);
      const nextHosts = exists ? curHosts.map((h) => (h.id === host.id ? host : h)) : [host, ...curHosts];
      window.aiterm
        .saveHosts(nextHosts)
        .then((saved) => setConfig((prev) => ({ ...prev, hosts: saved })))
        .catch(() => {});
    }

    const reuseId = editingSessionIdRef.current;
    editingSessionIdRef.current = null;
    if (reuseId && sessionsRef.current.some((s) => s.id === reuseId)) {
      sessionHostMapRef.current.set(reuseId, { ...host });
      setActiveSessionId(reuseId);
      void runSingleConnect(reuseId, host, 'restart');
      return;
    }

    const sessionId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isSerial = host.connectionType === 'serial';
    const isLocal = host.connectionType === 'local';
    const timeoutSec = isSerial || isLocal ? 15 : Math.max(5, Math.min(300, Number(host.connectTimeoutSec) || 60));
    const reconnectSec = getEffectiveAutoReconnectSec(host);
    const proto = host.fileProtocol === 'ftp' ? 'ftp' : host.fileProtocol === 'scp' ? 'scp' : 'sftp';
    const defaultHome = host.defaultPath || (host.username === 'root' ? '/root' : `/home/${host.username || 'user'}`);

    const pendingSession: ActiveSession = {
      id: sessionId,
      name: host.name || (isLocal ? '本机终端' : isSerial ? host.serialPort || host.host : `${host.username}@${host.host}`),
      connectionType: isLocal ? 'local' : isSerial ? 'serial' : 'ssh',
      host: isLocal ? 'localhost' : isSerial ? (host.serialPort || host.host || '') : host.host,
      port: isLocal ? 0 : isSerial ? (Number(host.baudRate) || Number(host.port) || 115200) : (host.port || 22),
      username: isLocal ? '' : isSerial ? 'serial' : host.username,
      cwd: isLocal ? host.localCwd || '~' : isSerial ? '~' : defaultHome,
      osName: isLocal ? 'Local' : isSerial ? 'Serial' : 'Linux',
      osDetail: isSerial
        ? `${host.serialPort || host.host || ''} @ ${host.baudRate || host.port || 115200} bps`
        : isLocal
          ? 'Local'
          : 'Connecting...',
      timezone: isSerial || isLocal ? 'LOCAL' : 'UTC',
      connected: false,
      status: 'connecting',
      connectStartedAt: Date.now(),
      connectTimeoutSec: timeoutSec,
      reconnectTimeoutSec: reconnectSec,
      utf8Pty: !isSerial,
      fileProtocol: isLocal ? 'local' : isSerial ? 'sftp' : proto,
      localConfig: isLocal
        ? { shell: host.localShell || '', cwd: host.localCwd || '' }
        : undefined,
      serialConfig: isSerial
        ? {
            serialPort: host.serialPort || host.host || '',
            baudRate: Number(host.baudRate) || Number(host.port) || 115200,
            dataBits: host.dataBits || 8,
            stopBits: host.stopBits || '1',
            parity: host.parity || 'none',
            flowControl: host.flowControl || 'none'
          }
        : undefined,
      remoteBins: [],
      remoteHistory: []
    };

    sessionHostMapRef.current.set(sessionId, { ...host });
    setSessions((prev) => [...prev, pendingSession]);
    setActiveSessionId(sessionId);

    void runSingleConnect(sessionId, host, 'initial');
  };

  // Open a default local terminal in one click (transient host, not persisted)
  const handleOpenLocalTerminal = () => {
    const base = '本机终端';
    const names = new Set(sessionsRef.current.map((s) => s.name));
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base} (${i})`;
    const host: SavedHost = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      connectionType: 'local',
      host: 'localhost',
      port: 0,
      username: '',
      authType: 'password',
      localShell: '',
      localCwd: ''
    };
    void handleConnectSsh(host, false);
  };

  const handleStopConnect = useCallback(
    async (sessionId: string) => {
      const cur = sessionsRef.current.find((s) => s.id === sessionId);
      const wasReconnecting = cur?.status === 'reconnecting';
      restartingIdsRef.current.delete(sessionId);
      bumpSessionGen(sessionId);
      try {
        await window.aiterm.sshCancelConnect(sessionId);
      } catch {
        // ignore
      }
      try {
        await window.aiterm.sshDisconnect(sessionId);
      } catch {
        // ignore
      }
      transitionSessionToStopped(sessionId, wasReconnecting ? '用户已停止自动重连' : '用户已停止连接');
      if (cur) {
        toast(`${wasReconnecting ? '已停止自动重连' : '已停止连接'}：${cur.name}`, 'info');
      }
    },
    [bumpSessionGen, transitionSessionToStopped, toast]
  );

  const handleRetryReconnectNow = useCallback(
    (sessionId: string) => {
      const waiter = reconnectWaitersRef.current.get(sessionId);
      if (waiter) {
        window.clearTimeout(waiter.timer);
        reconnectWaitersRef.current.delete(sessionId);
        waiter.wake();
        return;
      }
      const cur = sessionsRef.current.find((s) => s.id === sessionId);
      if (cur?.status === 'stopped') {
        const host = sessionHostMapRef.current.get(sessionId);
        if (host) void runSingleConnect(sessionId, host, 'restart');
      }
    },
    [runSingleConnect]
  );

  const handleRestartSession = useCallback(
    (sessionId: string) => {
      const cur = sessionsRef.current.find((s) => s.id === sessionId);
      if (
        !cur ||
        cur.status === 'connecting' ||
        cur.status === 'reconnecting' ||
        restartingIdsRef.current.has(sessionId)
      ) {
        return;
      }
      const host = sessionHostMapRef.current.get(sessionId);
      if (!host) {
        editingSessionIdRef.current = sessionId;
        setSshModalHost(null);
        setSshModalEditOnly(false);
        setSshError(null);
        setSshModalOpen(true);
        return;
      }
      restartingIdsRef.current.add(sessionId);
      void runSingleConnect(sessionId, host, 'restart');
    },
    [runSingleConnect]
  );

  const handleEditSessionConfig = useCallback((sessionId: string) => {
    const host = sessionHostMapRef.current.get(sessionId) || null;
    editingSessionIdRef.current = sessionId;
    setSshModalHost(host);
    setSshModalEditOnly(false);
    setSshModalDefaultFolder(host?.folderId || null);
    setSshModalDefaultConnType(
      host?.connectionType === 'serial' ? 'serial' : host?.connectionType === 'local' ? 'local' : 'ssh'
    );
    setSshError(null);
    setSshModalOpen(true);
  }, []);

  const handleCloseSession = async (id: string) => {
    manualClosingIdsRef.current.add(id);
    restartingIdsRef.current.delete(id);
    bumpSessionGen(id);
    try {
      await window.aiterm.sshCancelConnect(id);
    } catch {
      // ignore
    }
    try {
      await window.aiterm.sshDisconnect(id);
    } catch {
      // ignore
    }
    sessionHostMapRef.current.delete(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeSessionIdRef.current === id) {
        setActiveSessionId(next.length ? next[next.length - 1].id : null);
      }
      return next;
    });
    setOpenFiles((prev) => prev.filter((f) => f.sessionId !== id));
    window.setTimeout(() => manualClosingIdsRef.current.delete(id), 2500);
  };

  const handleCloseOtherSessions = async (keepId: string) => {
    const toClose = sessionsRef.current.filter((s) => s.id !== keepId);
    for (const s of toClose) {
      manualClosingIdsRef.current.add(s.id);
      bumpSessionGen(s.id);
      await window.aiterm.sshCancelConnect(s.id).catch(() => {});
      await window.aiterm.sshDisconnect(s.id).catch(() => {});
      sessionHostMapRef.current.delete(s.id);
      window.setTimeout(() => manualClosingIdsRef.current.delete(s.id), 2500);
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
      h.connectionType === 'local' ||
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

  const handleStartBackgroundUpload = useCallback(
    (sessionId: string, localPaths: string[], targetDir: string) => {
      if (!localPaths.length) return;
      const cleanTargetDir = targetDir.trim().replace(/\/+$/, '') || '/';
      if (localPaths.length === 1) {
        const name = localPaths[0].split(/[\\/]/).pop() || localPaths[0];
        toast(`已加入后台上传：${name} → ${cleanTargetDir}`, 'info');
      } else {
        toast(`已加入后台上传（${localPaths.length} 个文件）→ ${cleanTargetDir}`, 'info');
      }

      void (async () => {
        let anySuccess = false;
        for (const localPath of localPaths) {
          const fileName = localPath.split(/[\\/]/).pop() || localPath;
          try {
            await window.aiterm.sftpUpload(sessionId, localPath, cleanTargetDir);
            anySuccess = true;
            toast(`上传成功：${fileName}`, 'success');
          } catch (err: any) {
            const msg = cleanConnectError(err, '未知错误');
            toast(`上传失败 ${fileName}: ${msg}`, 'error');
          }
        }
        if (anySuccess) {
          setSftpUploadRefresh((prev) => ({
            sessionId,
            dir: cleanTargetDir,
            seq: (prev?.seq || 0) + 1
          }));
        }
      })();
    },
    [toast]
  );

  const hostFavKey = activeSession
    ? activeSession.connectionType === 'local'
      ? 'local'
      : `${activeSession.username}@${activeSession.host}:${activeSession.port}`
    : '';
  const currentFavorites = (hostFavKey && config.favorites[hostFavKey]) || [];
  const showEditor = editorVisible && activeSessionFiles.length > 0;
  const activeTransfers = transfers.filter((t) => t.status === '上传中' || t.status === '下载中');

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
        onOpenLocalTerminal={handleOpenLocalTerminal}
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
          activeTransferCount={activeTransfers.length}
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
                uploadRefresh={sftpUploadRefresh}
                onStartUpload={handleStartBackgroundUpload}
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
                    window.aiterm.sshWrite(activeSession.id, buildCdCommand(activeSession, dir));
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
                setSshModalHost(
                  config.hosts.find((h) => !h.deleted && (!h.connectionType || h.connectionType === 'ssh')) || null
                );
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
              onStopConnect={handleStopConnect}
              onRetryReconnectNow={handleRetryReconnectNow}
              onRestartSession={handleRestartSession}
              onCloseSession={handleCloseSession}
              onEditSessionConfig={handleEditSessionConfig}
              hasOpenModal={apiModalOpen || connManagerOpen || sshModalOpen || procModalOpen || quickPickerOpen}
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
          {activeSession ? (
            <span className="flex items-center gap-1.5 text-[#9a9fa8] shrink-0">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  activeSession.status === 'connected'
                    ? 'bg-[#22c55e]'
                    : activeSession.status === 'connecting'
                      ? 'bg-[#3b82f6] animate-pulse'
                      : activeSession.status === 'reconnecting'
                        ? 'bg-[#f59e0b] animate-pulse'
                        : 'bg-[#ef4444]'
                }`}
              />
              <span className="font-mono">
                {activeSession.connectionType === 'local'
                  ? `${(activeSession.localConfig?.shell || '').split(/[\\/]/).pop() || 'shell'} · ${activeSession.cwd}`
                  : activeSession.connectionType === 'serial'
                    ? `${activeSession.host} · ${activeSession.port} bps`
                    : `${activeSession.username}@${activeSession.host}:${activeSession.port}`}
              </span>
              <span
                className={`px-1 rounded bg-[#1b1c20] text-[10px] font-mono ${
                  activeSession.connectionType === 'serial'
                    ? 'text-[#d8b4fe]'
                    : activeSession.connectionType === 'local'
                      ? 'text-[#86efac]'
                      : 'text-[#7a808c]'
                }`}
              >
                {activeSession.connectionType === 'serial'
                  ? 'SERIAL'
                  : activeSession.connectionType === 'local'
                    ? 'LOCAL'
                    : activeSession.fileProtocol.toUpperCase()}
              </span>
              {activeSession.status === 'connecting' && <span className="text-[#60a5fa]">连接中...</span>}
              {activeSession.status === 'reconnecting' && <span className="text-[#fbbf24]">自动重连中...</span>}
              {activeSession.status === 'stopped' && <span className="text-[#f87171]">已停止</span>}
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
          {activeTransfers.length > 0 && (() => {
            const first = activeTransfers[0];
            const pct = Math.max(0, Math.min(100, Math.round(first.progress || 0)));
            const label =
              activeTransfers.length > 1
                ? `后台传输中 (${activeTransfers.length}): ${first.name} (${pct}%)`
                : `${first.dir === 'upload' ? '后台上传中' : '后台下载中'}: ${first.name} (${pct}%)`;
            return (
              <button
                type="button"
                data-testid="statusbar-bg-transfer"
                onClick={() => {
                  setActiveRail('transfers');
                  setSidebarVisible(true);
                }}
                title="点击打开文件传输队列查看详细进度"
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#3b82f6]/15 hover:bg-[#3b82f6]/25 border border-[#3b82f6]/35 text-[#93c5fd] hover:text-white transition-colors shrink-0 max-w-[340px]"
              >
                <Loader2 className="w-3 h-3 text-[#60a5fa] animate-spin shrink-0" />
                <span className="truncate font-mono tabular-nums">{label}</span>
                <span className="w-12 h-1.5 rounded-full bg-[#1e2433] overflow-hidden shrink-0">
                  <span
                    className="block h-full bg-[#3b82f6] transition-all duration-150"
                    style={{ width: `${pct}%` }}
                  />
                </span>
              </button>
            );
          })()}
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
        defaultAutoReconnectSec={config.terminalAppearance?.defaultAutoReconnectSec ?? 30}
        editOnly={sshModalEditOnly}
        connecting={false}
        errorMsg={sshError}
        onClose={() => {
          editingSessionIdRef.current = null;
          setSshModalOpen(false);
        }}
        onConnect={handleConnectSsh}
        onSaveOnly={handleSaveHostOnly}
        onSavePasswordTemplates={handleSavePasswordTemplates}
        onOpenTemplateManager={() => {
          editingSessionIdRef.current = null;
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

      <QuickCommandPicker
        open={quickPickerOpen}
        commands={config.quickCommands}
        onClose={() => {
          setQuickPickerOpen(false);
          requestAnimationFrame(() => terminalRef.current?.focus());
        }}
        onRunCommand={async (qc: QuickCommand) => {
          if (!activeSession?.connected) {
            toast('请先连接 SSH 服务器', 'warning');
            return;
          }
          window.aiterm.sshWrite(activeSession.id, qc.cmd + '\r');
          const updated = await window.aiterm.addCommandHistory(qc.cmd, qc.desc ? `${qc.name}：${qc.desc}` : qc.name);
          setConfig((prev) => ({ ...prev, cmdHistory: updated }));
          toast(`已执行：${qc.name}`, 'success');
          setTimeout(() => setSftpRefreshSignal((n) => n + 1), 650);
          requestAnimationFrame(() => terminalRef.current?.focus());
        }}
        onFillCommand={(cmd) => {
          setExternalFill({ text: cmd, seq: Date.now() });
        }}
        onOpenManage={() => {
          setCmdToolTab('saved');
          setCmdToolOpen(true);
        }}
      />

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
