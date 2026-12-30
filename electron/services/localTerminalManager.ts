import { ChildProcess, spawn } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Writable } from 'stream';
import { CONPTY_BRIDGE_PS1 } from './conptyBridgeScript';
import { toForwardPath, toNativePath } from './localFileManager';

export type LocalShellKind = 'posix' | 'powershell' | 'cmd';

export interface LocalShellInfo {
  id: string;
  name: string;
  path: string;
  kind: LocalShellKind;
  isDefault?: boolean;
}

export interface LocalConnectOptions {
  sessionId: string;
  name?: string;
  shell?: string;
  cwd?: string;
  cols?: number;
  rows?: number;
}

export interface LocalConnectResult {
  sessionId: string;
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

interface LocalSessionState {
  id: string;
  shellPath: string;
  shellKind: LocalShellKind;
  shellName: string;
  cwd: string;
  homeDir: string;
  osName: string;
  osDetail: string;
  proc: ChildProcess;
  ctrl?: Writable | null;
  cwdTimer?: NodeJS.Timeout;
  isConPty: boolean;
  connected: boolean;
  closingManually?: boolean;
  closedEmitted?: boolean;
  recentOutput: string;
}

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g, '');
}

function resolveDarwinPtyBridgePath(): string {
  const candidates: string[] = [];
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'bin', 'pty-bridge-darwin'));
  }
  candidates.push(path.resolve(__dirname, '../build/bin/pty-bridge-darwin'));
  candidates.push(path.resolve(process.cwd(), 'build/bin/pty-bridge-darwin'));

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return candidates[0];
}

function inferShellKind(shellPath: string): LocalShellKind {
  const base = path.basename(shellPath).toLowerCase();
  if (base === 'cmd.exe' || base === 'cmd') return 'cmd';
  if (base === 'powershell.exe' || base === 'powershell' || base === 'pwsh.exe' || base === 'pwsh') {
    return 'powershell';
  }
  return 'posix';
}

function isExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function writeConPtyFrame(stdin: Writable, type: 'D' | 'R' | 'X', payload: Buffer): void {
  if (!stdin.writable) return;
  const header = Buffer.allocUnsafe(5);
  header[0] = type.charCodeAt(0);
  header.writeInt32LE(payload.length, 1);
  stdin.write(payload.length > 0 ? Buffer.concat([header, payload]) : header);
}

function buildWinCommandLine(shellPath: string, shellKind: LocalShellKind): string {
  const q = shellPath.includes(' ') ? `"${shellPath}"` : shellPath;
  if (shellKind === 'cmd') {
    // Switch console codepage to UTF-8 on startup cleanly
    return `${q} /k chcp 65001 >nul`;
  }
  if (shellKind === 'powershell') {
    // Ensure PowerShell emits/reads UTF-8 inside ConPTY
    return `${q} -NoLogo -NoExit -Command "[Console]::InputEncoding=[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8"`;
  }
  // Git Bash / WSL inside ConPTY
  const base = path.basename(shellPath).toLowerCase();
  if (base === 'bash.exe') return `${q} --login -i`;
  return q;
}

function collectLocalBins(): string[] {
  const seen = new Set<string>();
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    try {
      const files = fs.readdirSync(dir);
      for (const f of files) {
        if (seen.size >= 1500) break;
        if (process.platform === 'win32') {
          if (/\.(exe|cmd|bat|ps1)$/i.test(f)) {
            seen.add(f.replace(/\.(exe|cmd|bat)$/i, ''));
          }
        } else if (/^[a-zA-Z0-9._+-]+$/.test(f)) {
          seen.add(f);
        }
      }
    } catch {
      // ignore missing/unreadable PATH dir
    }
    if (seen.size >= 1500) break;
  }
  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

function collectLocalHistory(shellKind: LocalShellKind): string[] {
  const home = os.homedir();
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    if (shellKind === 'powershell') {
      candidates.push(path.join(appData, 'Microsoft', 'Windows', 'PowerShell', 'PSReadLine', 'ConsoleHost_history.txt'));
    }
    candidates.push(path.join(home, '.bash_history'));
  } else {
    candidates.push(path.join(home, '.zsh_history'));
    candidates.push(path.join(home, '.bash_history'));
  }

  const lines: string[] = [];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, 'utf-8');
      const rawLines = content.split(/\r?\n/).slice(-200);
      for (const rl of rawLines) {
        // strip zsh extended history prefix ": 1700000000:0;"
        const cleaned = rl.replace(/^: \d+:\d+;/, '').trim();
        if (cleaned && !cleaned.startsWith('#')) lines.push(cleaned);
      }
    } catch {
      // ignore unreadable history file
    }
  }
  return Array.from(new Set(lines.reverse())).slice(0, 200);
}

/**
 * Zero-node-gyp Cross-Platform Local Real-PTY Terminal Manager:
 * - macOS: native arm64 `forkpty()` C bridge (`build/bin/pty-bridge-darwin`) with fd 3 control pipe
 * - Windows: native Win10 1809+ / Win11 ConPTY (`kernel32.dll`) via in-memory PowerShell C# bridge
 */
export class LocalTerminalManager extends EventEmitter {
  private sessions = new Map<string, LocalSessionState>();

  listAvailableShells(): LocalShellInfo[] {
    const result: LocalShellInfo[] = [];
    const seen = new Set<string>();
    const add = (item: LocalShellInfo) => {
      const key = process.platform === 'win32' ? item.path.toLowerCase() : item.path;
      if (seen.has(key)) return;
      seen.add(key);
      result.push(item);
    };

    if (process.platform === 'win32') {
      const systemRoot = process.env.SystemRoot || 'C:\\Windows';
      const candidates: Array<{ id: string; name: string; p: string; kind: LocalShellKind }> = [
        { id: 'pwsh', name: 'PowerShell 7', p: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', kind: 'powershell' },
        {
          id: 'powershell',
          name: 'Windows PowerShell',
          p: path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
          kind: 'powershell'
        },
        { id: 'cmd', name: 'Command Prompt (CMD)', p: path.join(systemRoot, 'System32', 'cmd.exe'), kind: 'cmd' },
        { id: 'gitbash', name: 'Git Bash', p: 'C:\\Program Files\\Git\\bin\\bash.exe', kind: 'posix' },
        { id: 'gitbash-x86', name: 'Git Bash (x86)', p: 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', kind: 'posix' },
        { id: 'wsl', name: 'WSL', p: path.join(systemRoot, 'System32', 'wsl.exe'), kind: 'posix' }
      ];
      for (const c of candidates) {
        if (isExistingFile(c.p)) {
          add({ id: c.id, name: c.name, path: c.p, kind: c.kind });
        }
      }
      if (result.length > 0) {
        result[0].isDefault = true;
      }
      return result;
    }

    // macOS / Linux
    const envShell = (process.env.SHELL || '').trim();
    const candidates: Array<{ id: string; name: string; p: string; kind: LocalShellKind }> = [
      { id: 'zsh', name: 'Zsh', p: '/bin/zsh', kind: 'posix' },
      { id: 'bash', name: 'Bash', p: '/bin/bash', kind: 'posix' },
      { id: 'fish', name: 'Fish (Homebrew)', p: '/opt/homebrew/bin/fish', kind: 'posix' },
      { id: 'fish-usr', name: 'Fish', p: '/usr/local/bin/fish', kind: 'posix' },
      { id: 'bash-hb', name: 'Bash (Homebrew)', p: '/opt/homebrew/bin/bash', kind: 'posix' },
      { id: 'sh', name: 'POSIX sh', p: '/bin/sh', kind: 'posix' }
    ];
    if (envShell && isExecutable(envShell)) {
      const base = path.basename(envShell);
      add({ id: base, name: `${base} (默认)`, path: envShell, kind: inferShellKind(envShell), isDefault: true });
    }
    for (const c of candidates) {
      if (isExecutable(c.p)) {
        add({ id: c.id, name: c.name, path: c.p, kind: c.kind });
      }
    }
    if (result.length > 0 && !result.some((r) => r.isDefault)) {
      result[0].isDefault = true;
    }
    return result;
  }

  getHomeDir(): string {
    return toForwardPath(os.homedir());
  }

  async connect(opts: LocalConnectOptions): Promise<LocalConnectResult> {
    this.disconnect(opts.sessionId);

    const available = this.listAvailableShells();
    const requestedShell = (opts.shell || '').trim();
    let shellPath = requestedShell;
    let shellInfo = available.find((s) =>
      process.platform === 'win32'
        ? s.path.toLowerCase() === requestedShell.toLowerCase()
        : s.path === requestedShell
    );

    if (!shellPath) {
      shellInfo = available.find((s) => s.isDefault) || available[0];
      shellPath = shellInfo?.path || (process.platform === 'win32' ? 'cmd.exe' : '/bin/zsh');
    }
    const shellKind: LocalShellKind = shellInfo?.kind || inferShellKind(shellPath);
    const shellName = shellInfo?.name || path.basename(shellPath);

    const homeNative = os.homedir();
    let startCwdNative = homeNative;
    if (opts.cwd && opts.cwd.trim()) {
      const candidate = toNativePath(opts.cwd.trim());
      try {
        if (fs.statSync(candidate).isDirectory()) {
          startCwdNative = candidate;
        }
      } catch {
        // fall back to home dir if requested cwd does not exist
      }
    }
    const startCwdForward = toForwardPath(startCwdNative);
    const cols = Math.max(20, Math.min(500, Math.round(Number(opts.cols) || 120)));
    const rows = Math.max(5, Math.min(200, Math.round(Number(opts.rows) || 30)));

    let proc: ChildProcess;
    let ctrl: Writable | null = null;
    let isConPty = false;

    if (process.platform === 'darwin') {
      const bridgePath = resolveDarwinPtyBridgePath();
      if (!fs.existsSync(bridgePath)) {
        throw new Error(`缺少 macOS 本机终端桥接程序：${bridgePath}（请运行 npm run build:pty:mac）`);
      }
      const baseName = path.basename(shellPath);
      const args = [
        '--cols',
        String(cols),
        '--rows',
        String(rows),
        '--cwd',
        startCwdNative,
        '--shell',
        shellPath,
        '--arg0',
        `-${baseName}`,
        '--',
        '-l'
      ];
      proc = spawn(bridgePath, args, {
        stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          TERM_PROGRAM: 'AITerminal'
        }
      });
      ctrl = proc.stdio[3] as Writable | null;
    } else if (process.platform === 'win32') {
      isConPty = true;
      const tmpScript = path.join(os.tmpdir(), `aiterm-conpty-${process.pid}.ps1`);
      try {
        fs.writeFileSync(tmpScript, CONPTY_BRIDGE_PS1, 'ascii');
      } catch (err: any) {
        throw new Error(`无法写入 Windows ConPTY 桥接脚本：${err?.message || err}`);
      }
      const cmdline = buildWinCommandLine(shellPath, shellKind);
      const cwdB64 = Buffer.from(startCwdNative, 'utf-8').toString('base64');
      const cmdB64 = Buffer.from(cmdline, 'utf-8').toString('base64');
      proc = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          tmpScript,
          '-Cols',
          String(cols),
          '-Rows',
          String(rows),
          '-CwdB64',
          cwdB64,
          '-CmdB64',
          cmdB64
        ],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true
        }
      );
    } else {
      throw new Error(`当前平台 (${process.platform}) 暂不支持本机终端桥接`);
    }

    const osName = process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : os.type();
    const osDetail = `${os.release()} (${os.arch()})`;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';

    const state: LocalSessionState = {
      id: opts.sessionId,
      shellPath,
      shellKind,
      shellName,
      cwd: startCwdForward,
      homeDir: toForwardPath(homeNative),
      osName,
      osDetail,
      proc,
      ctrl,
      isConPty,
      connected: false,
      closingManually: false,
      closedEmitted: false,
      recentOutput: ''
    };

    let stderrLineBuf = '';
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let errBuf = '';
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          proc.kill();
        } catch {
          // ignore
        }
        reject(new Error(`启动本机终端 (${shellName}) 超时`));
      }, 12000);

      proc.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf-8');
        if (!settled) {
          errBuf += text;
          if (errBuf.includes('__PTY_READY__')) {
            settled = true;
            clearTimeout(timer);
            state.connected = true;
            resolve();
          } else if (errBuf.includes('__PTY_ERR__:')) {
            settled = true;
            clearTimeout(timer);
            const rawMsg = errBuf.split('__PTY_ERR__:').pop()?.split(/\r?\n/)[0]?.trim() || '';
            if (rawMsg.includes('CONPTY_UNSUPPORTED')) {
              reject(new Error('当前 Windows 版本不支持 ConPTY（需要 Windows 10 1809+ 或 Windows 11），无法启动本机伪终端'));
            } else {
              reject(new Error(rawMsg || `启动本机终端 (${shellName}) 失败`));
            }
          }
          return;
        }
        // Track status messages after ready (cwd)
        stderrLineBuf += text;
        let nl: number;
        while ((nl = stderrLineBuf.indexOf('\n')) !== -1) {
          const line = stderrLineBuf.slice(0, nl).trim();
          stderrLineBuf = stderrLineBuf.slice(nl + 1);
          if (line.startsWith('__PTY_CWD__:')) {
            const detected = toForwardPath(line.slice('__PTY_CWD__:'.length).trim());
            if (detected && detected !== state.cwd) {
              state.cwd = detected;
              this.emit('cwd', { sessionId: opts.sessionId, cwd: detected });
            }
          }
        }
      });

      proc.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });

      proc.once('exit', (code) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          const cleanErr = errBuf.replace(/__PTY_ERR__:/g, '').trim();
          reject(new Error(cleanErr || `启动本机终端失败 (code ${code})`));
        }
      });
    });

    this.sessions.set(opts.sessionId, state);

    proc.stdout?.on('data', (chunk: Buffer) => {
      if (state.closingManually || state.closedEmitted) return;
      const text = chunk.toString('utf-8');
      this.emit('data', { sessionId: opts.sessionId, data: text });

      const clean = stripAnsi(text);
      state.recentOutput = (state.recentOutput + clean).slice(-4000);

      // OSC 7 cwd tracking (zsh/bash/pwsh/Windows Terminal)
      // eslint-disable-next-line no-control-regex
      const osc7 = text.match(/\x1b\]7;file:\/\/[^/]*([^\x07\x1b]+)(?:\x07|\x1b\\)/);
      if (osc7 && osc7[1]) {
        try {
          let decoded = decodeURIComponent(osc7[1]);
          if (process.platform === 'win32') decoded = decoded.replace(/^\/([a-zA-Z]:)/, '$1');
          const norm = toForwardPath(decoded);
          if (norm && norm !== state.cwd) {
            state.cwd = norm;
            this.emit('cwd', { sessionId: opts.sessionId, cwd: norm });
          }
        } catch {
          // ignore malformed URI
        }
      } else if (process.platform === 'win32') {
        // Windows prompt fallback: "PS C:\Users\me>" or "C:\Users\me>"
        const lines = clean.split(/\r?\n/);
        const lastLine = lines[lines.length - 1] || '';
        const winMatch = lastLine.match(/^(?:PS\s+)?([a-zA-Z]:\\[^\r\n>]*?)>\s*$/);
        if (winMatch && winMatch[1]) {
          const norm = toForwardPath(winMatch[1]);
          if (norm && norm !== state.cwd) {
            state.cwd = norm;
            this.emit('cwd', { sessionId: opts.sessionId, cwd: norm });
          }
        }
      }
    });

    // Periodically query exact shell cwd on macOS via libproc (works even without OSC 7)
    if (process.platform === 'darwin' && ctrl) {
      state.cwdTimer = setInterval(() => {
        if (!state.connected || state.closingManually || !state.ctrl?.writable) return;
        try {
          state.ctrl.write('Q\n');
        } catch {
          // ignore
        }
      }, 1500);
      if (typeof state.cwdTimer.unref === 'function') state.cwdTimer.unref();
    }

    proc.on('exit', () => {
      if (state.cwdTimer) {
        clearInterval(state.cwdTimer);
        state.cwdTimer = undefined;
      }
      if (!state.closedEmitted && !state.closingManually) {
        state.closedEmitted = true;
        state.connected = false;
        this.sessions.delete(opts.sessionId);
        this.emit('closed', {
          sessionId: opts.sessionId,
          reason: `本机终端 (${state.shellName}) 已退出`
        });
      }
    });

    const remoteBins = collectLocalBins();
    const remoteHistory = collectLocalHistory(shellKind);

    return {
      sessionId: opts.sessionId,
      cwd: startCwdForward,
      osName,
      osDetail,
      timezone,
      utf8Pty: true,
      fileProtocol: 'local',
      shell: shellPath,
      shellKind,
      remoteBins,
      remoteHistory
    };
  }

  write(sessionId: string, data: string): void {
    const state = this.sessions.get(sessionId);
    if (!state?.connected || !state.proc.stdin?.writable) return;
    const buf = Buffer.from(data, 'utf-8');
    if (state.isConPty) {
      writeConPtyFrame(state.proc.stdin, 'D', buf);
    } else {
      state.proc.stdin.write(buf);
    }
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const state = this.sessions.get(sessionId);
    if (!state?.connected) return;
    const c = Math.max(10, Math.min(500, Math.round(Number(cols) || 80)));
    const r = Math.max(4, Math.min(200, Math.round(Number(rows) || 24)));
    try {
      if (state.isConPty && state.proc.stdin?.writable) {
        const payload = Buffer.allocUnsafe(4);
        payload.writeUInt16LE(c, 0);
        payload.writeUInt16LE(r, 2);
        writeConPtyFrame(state.proc.stdin, 'R', payload);
      } else if (state.ctrl?.writable) {
        state.ctrl.write(`R ${c} ${r}\n`);
      }
    } catch {
      // ignore
    }
  }

  disconnect(sessionId: string): void {
    const state = this.sessions.get(sessionId);
    if (!state) return;
    state.closingManually = true;
    state.connected = false;
    if (state.cwdTimer) {
      clearInterval(state.cwdTimer);
      state.cwdTimer = undefined;
    }
    this.sessions.delete(sessionId);
    try {
      if (state.isConPty && state.proc.stdin?.writable) {
        writeConPtyFrame(state.proc.stdin, 'X', Buffer.alloc(0));
      }
      state.ctrl?.end();
      state.proc.stdin?.end();
    } catch {
      // ignore
    }
    setTimeout(() => {
      try {
        if (!state.proc.killed) state.proc.kill();
      } catch {
        // ignore
      }
    }, 150);
  }

  disconnectAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.disconnect(id);
    }
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  getContext(sessionId: string): { cwd: string; os: string; recentOutput: string; user: string } {
    const st = this.sessions.get(sessionId);
    const user = (() => {
      try {
        return os.userInfo().username || 'local';
      } catch {
        return 'local';
      }
    })();
    if (!st) {
      return { cwd: toForwardPath(os.homedir()), os: process.platform, recentOutput: '', user };
    }
    return {
      cwd: st.cwd,
      os: `${st.osName} ${st.osDetail} (${st.shellName})`.trim(),
      recentOutput: st.recentOutput,
      user
    };
  }
}

export const localTerminalManager = new LocalTerminalManager();
