import fs from 'fs';
import path from 'path';

function getElectronApp(): any {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('electron')?.app || null;
  } catch {
    return null;
  }
}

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

export interface HostFolder {
  id: string;
  name: string;
  parentId?: string | null;
  deleted?: boolean;
}

export interface SavedHost {
  id: string;
  name: string;
  connectionType?: 'ssh' | 'serial' | 'local';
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
  fileProtocol?: 'sftp' | 'scp' | 'ftp' | 'local';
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

export const DEFAULT_TERMINAL_BG = '#1e1f24';
export const DEFAULT_AI_CARD_BG = '#1f2229';

const DEFAULT_CONFIG: AppConfig = {
  ai: {
    provider: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    triggerMode: 'auto',
    requireConfirm: true,
    highlightDanger: true,
    contextLines: 30
  },
  hosts: [],
  hostFolders: [],
  passwordTemplates: [],
  quickCommands: [
    {
      id: 'qc-disk',
      name: '查看磁盘占用 Top10',
      cmd: 'du -h --max-depth=1 | sort -hr | head -n 10',
      desc: '按大小倒序统计当前目录空间占用',
      autoExec: true
    },
    {
      id: 'qc-ports',
      name: '查看监听端口与进程',
      cmd: 'ss -tulpn',
      desc: '列出所有 TCP/UDP 监听端口及对应进程',
      autoExec: true
    },
    {
      id: 'qc-mem',
      name: '查看内存与负载',
      cmd: 'free -h && uptime',
      desc: '快速检查系统内存余量与平均负载',
      autoExec: true
    },
    {
      id: 'qc-git',
      name: '查看 Git 精简状态',
      cmd: 'git status -sb && git log -n 5 --oneline',
      desc: '查看当前仓库改动及最近 5 条提交',
      autoExec: true
    }
  ],
  cmdHistory: [
    { cmd: 'ls -la', desc: '详细列出当前目录所有文件', ts: Date.now() },
    { cmd: 'df -h', desc: '查看磁盘分区挂载与使用率', ts: Date.now() },
    { cmd: 'free -h', desc: '查看内存使用情况', ts: Date.now() },
    { cmd: 'ss -tulpn', desc: '查看监听端口', ts: Date.now() }
  ],
  favorites: {},
  terminalAppearance: {
    backgroundImage: '',
    backgroundOpacity: 0.22,
    defaultAutoReconnectSec: 30
  }
};

export function normalizeBaseUrl(raw: string): string {
  let u = (raw || '').trim();
  if (!u) return 'https://api.openai.com/v1';
  // Handle missing slashes after scheme, e.g. "https:api.example.com/v1"
  u = u.replace(/^(https?):(?!\/\/)/i, '$1://');
  if (!/^https?:\/\//i.test(u)) {
    u = 'http://' + u;
  }
  return u.replace(/\/+$/, '');
}

function isDirWritable(dir: string): boolean {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.aiterm-rw-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveConfigLocation(): { filePath: string; isPortable: boolean } {
  const electronApp = getElectronApp();
  const userDataDir = electronApp ? electronApp.getPath('userData') : process.cwd();
  const userDataFile = path.join(userDataDir, 'aiterminal-config.json');

  // 1. Official electron-builder Portable .exe sets PORTABLE_EXECUTABLE_DIR to the exact .exe directory
  const portableEnvDir = (process.env.PORTABLE_EXECUTABLE_DIR || '').trim();
  if (portableEnvDir && isDirWritable(portableEnvDir)) {
    const portableFile = path.join(portableEnvDir, 'aiterminal-config.json');
    // Auto-migrate existing AppData config on first portable launch so user keeps all hosts/settings
    if (!fs.existsSync(portableFile) && fs.existsSync(userDataFile)) {
      try {
        fs.copyFileSync(userDataFile, portableFile);
      } catch {
        // ignore migration failure
      }
    }
    return { filePath: portableFile, isPortable: true };
  }

  // 2. Unpacked portable folder: if aiterminal-config.json or portable.flag sits next to the executable
  if (electronApp?.isPackaged) {
    const exeDir = path.dirname(process.execPath);
    const sideBySideFile = path.join(exeDir, 'aiterminal-config.json');
    const portableMarker = path.join(exeDir, 'portable.flag');
    if ((fs.existsSync(sideBySideFile) || fs.existsSync(portableMarker)) && isDirWritable(exeDir)) {
      return { filePath: sideBySideFile, isPortable: true };
    }
  }

  // 3. Standard installed NSIS app or dev mode -> Electron userData
  return { filePath: userDataFile, isPortable: false };
}

class ConfigStore {
  private filePath: string;
  private isPortable: boolean;
  private data: AppConfig;

  constructor() {
    const loc = resolveConfigLocation();
    this.filePath = loc.filePath;
    this.isPortable = loc.isPortable;
    const existed = fs.existsSync(this.filePath);
    this.data = this.load();
    // In portable mode, materialize aiterminal-config.json next to the .exe on first launch
    if (this.isPortable && !existed) {
      this.persist();
    }
  }

  getMeta(): { configPath: string; isPortable: boolean } {
    return { configPath: this.filePath, isPortable: this.isPortable };
  }

  private load(): AppConfig {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        const merged: AppConfig = {
          ai: {
            ...DEFAULT_CONFIG.ai,
            ...(raw.ai || {}),
            baseUrl: normalizeBaseUrl(raw.ai?.baseUrl || DEFAULT_CONFIG.ai.baseUrl)
          },
          hosts: Array.isArray(raw.hosts) ? raw.hosts : DEFAULT_CONFIG.hosts,
          hostFolders: Array.isArray(raw.hostFolders) ? raw.hostFolders : [],
          passwordTemplates: Array.isArray(raw.passwordTemplates) ? raw.passwordTemplates : [],
          quickCommands: Array.isArray(raw.quickCommands) ? raw.quickCommands : DEFAULT_CONFIG.quickCommands,
          cmdHistory: Array.isArray(raw.cmdHistory) ? raw.cmdHistory : DEFAULT_CONFIG.cmdHistory,
          favorites: raw.favorites && typeof raw.favorites === 'object' ? raw.favorites : {},
          terminalAppearance: {
            backgroundColor: raw.terminalAppearance?.backgroundColor || DEFAULT_TERMINAL_BG,
            aiCardBg: raw.terminalAppearance?.aiCardBg || DEFAULT_AI_CARD_BG,
            backgroundImage: raw.terminalAppearance?.backgroundImage || '',
            backgroundOpacity:
              typeof raw.terminalAppearance?.backgroundOpacity === 'number'
                ? raw.terminalAppearance.backgroundOpacity
                : 0.22,
            defaultAutoReconnectSec:
              typeof raw.terminalAppearance?.defaultAutoReconnectSec === 'number' &&
              Number.isFinite(raw.terminalAppearance.defaultAutoReconnectSec)
                ? Math.max(0, Math.min(300, Math.round(raw.terminalAppearance.defaultAutoReconnectSec)))
                : 30
          }
        };
        return merged;
      }
    } catch {
      // Fallback to defaults if config corrupted
    }
    const fresh: AppConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    fresh.terminalAppearance = {
      backgroundColor: DEFAULT_TERMINAL_BG,
      aiCardBg: DEFAULT_AI_CARD_BG,
      backgroundImage: '',
      backgroundOpacity: 0.22,
      defaultAutoReconnectSec: 30
    };
    return fresh;
  }

  private persist(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch {
      // Ignore write errors
    }
  }

  getAll(): AppConfig {
    return this.data;
  }

  updateAi(ai: Partial<AiConfig>): AiConfig {
    this.data.ai = {
      ...this.data.ai,
      ...ai,
      baseUrl: normalizeBaseUrl(ai.baseUrl ?? this.data.ai.baseUrl)
    };
    this.persist();
    return this.data.ai;
  }

  saveHosts(hosts: SavedHost[]): SavedHost[] {
    this.data.hosts = hosts;
    this.persist();
    return this.data.hosts;
  }

  saveHostFolders(folders: HostFolder[]): HostFolder[] {
    this.data.hostFolders = folders;
    this.persist();
    return this.data.hostFolders;
  }

  savePasswordTemplates(templates: PasswordTemplate[]): PasswordTemplate[] {
    this.data.passwordTemplates = templates;
    this.persist();
    return this.data.passwordTemplates;
  }

  saveQuickCommands(commands: QuickCommand[]): QuickCommand[] {
    this.data.quickCommands = commands;
    this.persist();
    return this.data.quickCommands;
  }

  addHistory(cmd: string, desc = '暂无说明'): CommandHistoryItem[] {
    const clean = cmd.trim();
    if (!clean) return this.data.cmdHistory;
    const filtered = this.data.cmdHistory.filter((item) => item.cmd !== clean);
    this.data.cmdHistory = [{ cmd: clean, desc, ts: Date.now() }, ...filtered].slice(0, 200);
    this.persist();
    return this.data.cmdHistory;
  }

  saveFavorites(hostKey: string, paths: string[]): Record<string, string[]> {
    this.data.favorites[hostKey] = Array.from(new Set(paths));
    this.persist();
    return this.data.favorites;
  }

  saveTerminalAppearance(patch: Partial<TerminalAppearance>): TerminalAppearance {
    const rawReconnect =
      typeof patch.defaultAutoReconnectSec === 'number' && Number.isFinite(patch.defaultAutoReconnectSec)
        ? patch.defaultAutoReconnectSec
        : (this.data.terminalAppearance?.defaultAutoReconnectSec ?? 30);
    this.data.terminalAppearance = {
      backgroundColor: patch.backgroundColor ?? this.data.terminalAppearance?.backgroundColor ?? DEFAULT_TERMINAL_BG,
      aiCardBg: patch.aiCardBg ?? this.data.terminalAppearance?.aiCardBg ?? DEFAULT_AI_CARD_BG,
      backgroundImage: patch.backgroundImage ?? this.data.terminalAppearance?.backgroundImage ?? '',
      backgroundOpacity:
        typeof patch.backgroundOpacity === 'number'
          ? patch.backgroundOpacity
          : (this.data.terminalAppearance?.backgroundOpacity ?? 0.22),
      defaultAutoReconnectSec: Math.max(0, Math.min(300, Math.round(rawReconnect)))
    };
    this.persist();
    return this.data.terminalAppearance;
  }
}

export const configStore = new ConfigStore();
