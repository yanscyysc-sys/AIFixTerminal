export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  triggerMode: 'auto' | 'prefix';
  requireConfirm: boolean;
  highlightDanger: boolean;
  contextLines: number;
}

export type ConnectionType = 'ssh' | 'serial' | 'local';
export type FileProtocol = 'sftp' | 'scp' | 'ftp' | 'local';
export type LocalShellKind = 'posix' | 'powershell' | 'cmd';

export interface LocalShellInfo {
  /** Stable id, e.g. 'zsh', 'bash', 'pwsh', 'powershell', 'cmd', 'gitbash', 'wsl' */
  id: string;
  name: string;
  /** Absolute executable path */
  path: string;
  kind: LocalShellKind;
  isDefault?: boolean;
}

export interface LocalConnectResult {
  sessionId: string;
  /** Initial cwd. Always forward-slash form, e.g. '/Users/me' or 'C:/Users/me' */
  cwd: string;
  osName: string;
  osDetail: string;
  timezone: string;
  utf8Pty: boolean;
  fileProtocol: 'local';
  shell: string;
  shellKind: LocalShellKind;
  remoteBins: string[];
  remoteHistory: string[];
}
export type SessionStatus = 'connecting' | 'connected' | 'reconnecting' | 'stopped';

export interface SerialPortInfo {
  path: string;
  friendlyName: string;
}

export interface HostFolder {
  id: string;
  name: string;
  parentId?: string | null;
  deleted?: boolean;
}

export interface SavedHost {
  id: string;
  name: string;
  connectionType?: ConnectionType;
  host: string;
  port: number;
  connectTimeoutSec?: number;
  autoReconnectSec?: number;
  username: string;
  authType: 'password' | 'privateKey';
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  defaultPath?: string;
  fileProtocol?: FileProtocol;
  ftpPort?: number;
  ftpSameAsSsh?: boolean;
  ftpUsername?: string;
  ftpPassword?: string;
  ftpSecure?: boolean;
  serialPort?: string;
  baudRate?: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: '1' | '1.5' | '2';
  parity?: 'none' | 'odd' | 'even' | 'mark' | 'space';
  flowControl?: 'none' | 'rtscts' | 'xonxoff' | 'both';
  localShell?: string;
  localCwd?: string;
  folderId?: string | null;
  deleted?: boolean;
}

export interface QuickCommand {
  id: string;
  name: string;
  cmd: string;
  desc: string;
  autoExec: boolean;
}

export interface CommandHistoryItem {
  cmd: string;
  desc: string;
  ts: number;
}

export interface TerminalAppearance {
  backgroundColor?: string;
  aiCardBg?: string;
  backgroundImage: string;
  backgroundOpacity: number;
  defaultAutoReconnectSec?: number;
}

export interface PasswordTemplate {
  id: string;
  name: string;
  username?: string;
  authType: 'password' | 'privateKey';
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  note?: string;
}

export interface AppConfig {
  ai: AiConfig;
  hosts: SavedHost[];
  hostFolders?: HostFolder[];
  passwordTemplates?: PasswordTemplate[];
  quickCommands: QuickCommand[];
  cmdHistory: CommandHistoryItem[];
  favorites: Record<string, string[]>;
  terminalAppearance?: TerminalAppearance;
}

export interface SftpEntry {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size: number;
  perm: string;
  mode: number;
  mtime: number;
  symlink?: string;
}

export interface TransferItem {
  id: string;
  sessionId: string;
  name: string;
  dir: 'upload' | 'download';
  protocol?: FileProtocol;
  size: number;
  progress: number;
  status: string;
}

export interface TelemetrySnapshot {
  osName: string;
  osDetail: string;
  timezone: string;
  uptimeDays: number;
  uptimeText: string;
  cpuTotal: number;
  cpuCores: number[];
  memTotalBytes: number;
  memUsedBytes: number;
  memCacheBytes: number;
  memFreeBytes: number;
  netUpBps: number;
  netDownBps: number;
  netTxTotalBytes: number;
  netRxTotalBytes: number;
  disks: Array<{
    mount: string;
    fsType: string;
    device: string;
    totalBytes: number;
    availBytes: number;
    usedPct: number;
    readBps: number;
    writeBps: number;
  }>;
  topProcesses: Array<{
    pid: number;
    user: string;
    cpu: number;
    memPct: number;
    cmd: string;
  }>;
}

export interface ProcessItem {
  pid: number;
  user: string;
  stat: string;
  cpu: number;
  memMb: number;
  memPct: number;
  start: string;
  cmd: string;
}

export interface OpenEditorFile {
  sessionId: string;
  path: string;
  name: string;
  content: string;
  savedContent: string;
  encoding: string;
  eol: 'LF' | 'CRLF';
  language: string;
  dirty: boolean;
}

export interface ActiveSession {
  id: string;
  name: string;
  connectionType: ConnectionType;
  host: string;
  port: number;
  username: string;
  cwd: string;
  osName: string;
  osDetail: string;
  timezone: string;
  connected: boolean;
  status: SessionStatus;
  connectStartedAt?: number;
  connectTimeoutSec?: number;
  reconnectTimeoutSec?: number;
  reconnectStartedAt?: number;
  reconnectDeadlineAt?: number;
  reconnectAttempt?: number;
  statusMessage?: string;
  stoppedSeq?: number;
  utf8Pty?: boolean;
  fileProtocol: FileProtocol;
  fileProtocolWarning?: string;
  serialConfig?: {
    serialPort: string;
    baudRate: number;
    dataBits: number;
    stopBits: string;
    parity: string;
    flowControl: string;
  };
  localConfig?: {
    shell: string;
    cwd: string;
    shellKind?: LocalShellKind;
  };
  remoteBins: string[];
  remoteHistory: string[];
}

export interface AiCommandPlan {
  explanation: string;
  command: string;
  risk: 'safe' | 'warning' | 'danger';
  latencyMs: number;
  model: string;
}

export interface AiInlineCard {
  id: string;
  prompt: string;
  explanation: string;
  command: string;
  risk: 'safe' | 'warning' | 'danger';
  latencyMs: number;
  model: string;
  status: 'pending' | 'executed' | 'rejected';
  editing: boolean;
}

declare global {
  interface Window {
    aiterm: {
      platform: string;
      windowMinimize: () => Promise<void>;
      windowMaximize: () => Promise<void>;
      windowClose: () => Promise<void>;
      getConfig: () => Promise<AppConfig>;
      getConfigMeta: () => Promise<{ configPath: string; isPortable: boolean }>;
      saveAiConfig: (ai: Partial<AiConfig>) => Promise<AiConfig>;
      saveHosts: (hosts: SavedHost[]) => Promise<SavedHost[]>;
      saveHostFolders: (folders: HostFolder[]) => Promise<HostFolder[]>;
      savePasswordTemplates: (templates: PasswordTemplate[]) => Promise<PasswordTemplate[]>;
      saveQuickCommands: (commands: QuickCommand[]) => Promise<QuickCommand[]>;
      addCommandHistory: (cmd: string, desc?: string) => Promise<CommandHistoryItem[]>;
      saveFavorites: (hostKey: string, paths: string[]) => Promise<Record<string, string[]>>;
      saveTerminalAppearance: (patch: Partial<TerminalAppearance>) => Promise<TerminalAppearance>;
      clipboardReadText: () => Promise<string>;
      clipboardWriteText: (text: string) => Promise<void>;
      getPathForFile: (file: File) => string;
      pickUploadFiles: () => Promise<string[]>;
      pickPrivateKey: () => Promise<string>;
      pickDownloadPath: (defaultName: string) => Promise<string>;
      saveTextFile: (defaultName: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
      saveJsonFile: (defaultName: string, content: string) => Promise<{ saved: boolean; filePath?: string }>;
      pickJsonFile: () => Promise<string>;
      pickBackgroundImage: () => Promise<string>;
      pickFolder: (title?: string) => Promise<string>;
      localListShells: () => Promise<LocalShellInfo[]>;
      localHomeDir: () => Promise<string>;
      localConnect: (opts: {
        sessionId: string;
        name?: string;
        shell?: string;
        cwd?: string;
        cols?: number;
        rows?: number;
      }) => Promise<LocalConnectResult>;
      traceroute: (host: string) => Promise<string>;
      sshConnect: (opts: any) => Promise<{
        sessionId: string;
        cwd: string;
        osName: string;
        osDetail: string;
        timezone: string;
        utf8Pty?: boolean;
        fileProtocol: FileProtocol;
        fileProtocolWarning?: string;
        remoteBins: string[];
        remoteHistory: string[];
      }>;
      sshCancelConnect: (sessionId: string) => Promise<boolean>;
      serialListPorts: () => Promise<SerialPortInfo[]>;
      serialConnect: (opts: any) => Promise<{
        sessionId: string;
        serialPort: string;
        baudRate: number;
      }>;
      sshDisconnect: (sessionId: string) => Promise<void>;
      sshWrite: (sessionId: string, data: string) => void;
      sshResize: (sessionId: string, cols: number, rows: number) => void;
      sshExec: (sessionId: string, command: string) => Promise<string>;
      sftpList: (sessionId: string, dirPath: string) => Promise<SftpEntry[]>;
      sftpReadFile: (sessionId: string, filePath: string, encoding?: string) => Promise<{ content: string; size: number; eol: 'LF' | 'CRLF' }>;
      sftpWriteFile: (sessionId: string, filePath: string, content: string, encoding?: string, eol?: 'LF' | 'CRLF') => Promise<{ size: number }>;
      sftpMkdir: (sessionId: string, dirPath: string) => Promise<void>;
      sftpCreateFile: (sessionId: string, filePath: string) => Promise<void>;
      sftpRename: (sessionId: string, oldPath: string, newPath: string) => Promise<void>;
      sftpChmod: (sessionId: string, targetPath: string, octalMode: string) => Promise<void>;
      sftpDelete: (sessionId: string, targetPath: string, isDir: boolean) => Promise<void>;
      sftpUpload: (sessionId: string, localPath: string, remoteDir: string) => Promise<{ remotePath: string; size: number }>;
      sftpDownload: (sessionId: string, remotePath: string, localPath: string) => Promise<{ size: number }>;
      telemetryGet: (sessionId: string) => Promise<TelemetrySnapshot>;
      processList: (sessionId: string) => Promise<ProcessItem[]>;
      processKill: (sessionId: string, pid: number, signal: 'TERM' | 'KILL') => Promise<void>;
      aiTest: (cfg: AiConfig) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
      aiPlan: (sessionId: string, prompt: string) => Promise<AiCommandPlan>;
      aiReset: (sessionId: string) => Promise<void>;
      onSshData: (cb: (payload: { sessionId: string; data: string }) => void) => () => void;
      onSshCwd: (cb: (payload: { sessionId: string; cwd: string }) => void) => () => void;
      onSshClosed: (cb: (payload: { sessionId: string; reason?: string }) => void) => () => void;
      onSftpTransfer: (cb: (payload: TransferItem) => void) => () => void;
    };
  }
}
