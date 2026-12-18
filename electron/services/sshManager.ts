import { Client, ClientChannel, SFTPWrapper } from 'ssh2';
import fs from 'fs';
import path from 'path';
import iconv from 'iconv-lite';
import { EventEmitter } from 'events';

export type FileProtocol = 'sftp' | 'scp' | 'ftp';

export interface SshConnectOptions {
  sessionId: string;
  name: string;
  host: string;
  port: number;
  connectTimeoutSec?: number;
  username: string;
  authType: 'password' | 'privateKey';
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  fileProtocol?: FileProtocol;
  cols?: number;
  rows?: number;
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

interface PrevSample {
  ts: number;
  cpuTimes: Array<{ total: number; idle: number }>;
  netRx: number;
  netTx: number;
  diskSectors: Record<string, { read: number; write: number }>;
}

interface SessionState {
  id: string;
  opts: SshConnectOptions;
  client: Client;
  shell: ClientChannel | null;
  sftp: SFTPWrapper | null;
  homeDir: string;
  homeDirResolved: boolean;
  cwd: string;
  osName: string;
  osDetail: string;
  timezone: string;
  recentOutput: string;
  prevSample: PrevSample | null;
  connected: boolean;
  lastError?: string;
  closingManually?: boolean;
  closedEmitted?: boolean;
}

function formatMode(mode: number, isDir: boolean, isLink: boolean): string {
  const typeChar = isLink ? 'l' : isDir ? 'd' : '-';
  const perms = [
    mode & 0o400 ? 'r' : '-',
    mode & 0o200 ? 'w' : '-',
    mode & 0o100 ? 'x' : '-',
    mode & 0o040 ? 'r' : '-',
    mode & 0o020 ? 'w' : '-',
    mode & 0o010 ? 'x' : '-',
    mode & 0o004 ? 'r' : '-',
    mode & 0o002 ? 'w' : '-',
    mode & 0o001 ? 'x' : '-'
  ];
  return typeChar + perms.join('');
}

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g, '');
}

function posixJoin(dir: string, name: string): string {
  if (!dir || dir === '/') return '/' + name.replace(/^\/+/, '');
  return dir.replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '');
}

function shellEscape(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

export class SshManager extends EventEmitter {
  private sessions = new Map<string, SessionState>();
  private pendingConnects = new Map<string, { epoch: number; cancel: () => void }>();
  private sessionClients = new Map<string, Set<Client>>();
  private connectEpoch = new Map<string, number>();

  getActiveClientCount(): number {
    let total = 0;
    for (const set of this.sessionClients.values()) {
      total += set.size;
    }
    return total;
  }

  private registerClient(sessionId: string, client: Client): void {
    let set = this.sessionClients.get(sessionId);
    if (!set) {
      set = new Set<Client>();
      this.sessionClients.set(sessionId, set);
    }
    set.add(client);
    client.once('close', () => {
      this.unregisterClient(sessionId, client);
    });
  }

  private unregisterClient(sessionId: string, client: Client): void {
    const set = this.sessionClients.get(sessionId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.sessionClients.delete(sessionId);
    }
  }

  private destroyClientResources(
    sessionId: string,
    client: Client,
    shell?: ClientChannel | null,
    sftp?: SFTPWrapper | null,
    graceful = false
  ): void {
    if (sftp) {
      try {
        sftp.end();
      } catch {
        // ignore
      }
    }
    if (shell) {
      try {
        shell.end();
      } catch {
        // ignore
      }
      try {
        shell.close();
      } catch {
        // ignore
      }
      try {
        shell.destroy();
      } catch {
        // ignore
      }
    }

    const sock: any = (client as any)._sock;
    const hardDestroy = () => {
      try {
        client.destroy();
      } catch {
        // ignore
      }
      try {
        if (sock && typeof sock.destroy === 'function' && !sock.destroyed) {
          sock.destroy();
        }
      } catch {
        // ignore
      }
      this.unregisterClient(sessionId, client);
    };

    try {
      client.end();
    } catch {
      // ignore
    }

    if (!graceful) {
      hardDestroy();
    } else {
      const t = setTimeout(hardDestroy, 80);
      if (typeof t.unref === 'function') t.unref();
    }
  }

  private forceTeardownSession(sessionId: string, graceful = false): void {
    const pending = this.pendingConnects.get(sessionId);
    if (pending) {
      this.pendingConnects.delete(sessionId);
      try {
        pending.cancel();
      } catch {
        // ignore
      }
    }

    const state = this.sessions.get(sessionId);
    if (state) {
      state.closingManually = true;
      state.connected = false;
      this.sessions.delete(sessionId);
      this.destroyClientResources(sessionId, state.client, state.shell, state.sftp, graceful);
    }

    const tracked = this.sessionClients.get(sessionId);
    if (tracked && tracked.size > 0) {
      for (const c of Array.from(tracked)) {
        if (!state || c !== state.client) {
          this.destroyClientResources(sessionId, c, null, null, graceful);
        }
      }
    }
  }

  cancelConnect(sessionId: string): boolean {
    const nextEpoch = (this.connectEpoch.get(sessionId) || 0) + 1;
    this.connectEpoch.set(sessionId, nextEpoch);
    const pending = this.pendingConnects.get(sessionId);
    if (!pending) return false;
    this.pendingConnects.delete(sessionId);
    try {
      pending.cancel();
    } catch {
      // ignore
    }
    return true;
  }

  private emitClosedOnce(state: SessionState, reason?: string): void {
    if (state.closedEmitted || state.closingManually) return;
    state.closedEmitted = true;
    state.connected = false;
    // Immediately destroy shell, sftp, client, and underlying TCP socket so no orphaned ESTABLISHED socket remains
    this.destroyClientResources(state.id, state.client, state.shell, state.sftp, false);
    if (this.sessions.get(state.id) === state) {
      this.sessions.delete(state.id);
    }
    this.emit('closed', {
      sessionId: state.id,
      reason: reason || state.lastError || 'Software caused connection abort'
    });
  }

  async connect(opts: SshConnectOptions): Promise<{
    sessionId: string;
    cwd: string;
    osName: string;
    osDetail: string;
    timezone: string;
    utf8Pty: boolean;
    sftpFallbackToScp?: boolean;
    remoteBins: string[];
    remoteHistory: string[];
  }> {
    const epoch = (this.connectEpoch.get(opts.sessionId) || 0) + 1;
    this.connectEpoch.set(opts.sessionId, epoch);
    this.forceTeardownSession(opts.sessionId, true);

    const client = new Client();
    this.registerClient(opts.sessionId, client);

    const defaultHome = opts.username === 'root' ? '/root' : `/home/${opts.username}`;
    const state: SessionState = {
      id: opts.sessionId,
      opts,
      client,
      shell: null,
      sftp: null,
      homeDir: defaultHome,
      homeDirResolved: false,
      cwd: defaultHome,
      osName: 'Linux',
      osDetail: 'Linux',
      timezone: 'CST',
      recentOutput: '',
      prevSample: null,
      connected: false,
      lastError: undefined,
      closingManually: false,
      closedEmitted: false
    };

    let cancelled = false;
    let hardTimer: NodeJS.Timeout | null = null;
    const isStale = (): boolean => cancelled || this.connectEpoch.get(opts.sessionId) !== epoch;

    const cleanupAttempt = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      state.closingManually = true;
      state.connected = false;
      if (this.sessions.get(opts.sessionId) === state) {
        this.sessions.delete(opts.sessionId);
      }
      if (this.pendingConnects.get(opts.sessionId)?.epoch === epoch) {
        this.pendingConnects.delete(opts.sessionId);
      }
      this.destroyClientResources(opts.sessionId, client, state.shell, state.sftp, false);
    };

    try {
      const timeoutSec = Math.max(2, Math.min(300, Number(opts.connectTimeoutSec) || 60));
      const connectConfig: any = {
        host: opts.host,
        port: opts.port || 22,
        username: opts.username,
        readyTimeout: timeoutSec * 1000,
        keepaliveInterval: 5000,
        keepaliveCountMax: 2,
        algorithms: {
          kex: [
            'curve25519-sha256',
            'curve25519-sha256@libssh.org',
            'ecdh-sha2-nistp256',
            'ecdh-sha2-nistp384',
            'ecdh-sha2-nistp521',
            'diffie-hellman-group-exchange-sha256',
            'diffie-hellman-group14-sha256',
            'diffie-hellman-group15-sha512',
            'diffie-hellman-group16-sha512',
            'diffie-hellman-group17-sha512',
            'diffie-hellman-group18-sha512',
            'diffie-hellman-group14-sha1',
            'diffie-hellman-group-exchange-sha1',
            'diffie-hellman-group1-sha1'
          ],
          serverHostKey: [
            'ssh-ed25519',
            'ecdsa-sha2-nistp256',
            'ecdsa-sha2-nistp384',
            'ecdsa-sha2-nistp521',
            'rsa-sha2-512',
            'rsa-sha2-256',
            'ssh-rsa',
            'ssh-dss'
          ],
          cipher: [
            'aes128-gcm@openssh.com',
            'aes256-gcm@openssh.com',
            'aes128-ctr',
            'aes192-ctr',
            'aes256-ctr',
            'aes256-cbc',
            'aes192-cbc',
            'aes128-cbc',
            '3des-cbc'
          ],
          hmac: [
            'hmac-sha2-256-etm@openssh.com',
            'hmac-sha2-512-etm@openssh.com',
            'hmac-sha2-256',
            'hmac-sha2-512',
            'hmac-sha1'
          ]
        }
      };

      if (opts.authType === 'privateKey' && opts.privateKeyPath) {
        connectConfig.privateKey = fs.readFileSync(opts.privateKeyPath);
        if (opts.passphrase) connectConfig.passphrase = opts.passphrase;
      } else {
        connectConfig.password = opts.password || '';
        connectConfig.tryKeyboard = true;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          if (hardTimer) {
            clearTimeout(hardTimer);
            hardTimer = null;
          }
          cleanupAttempt();
          reject(err);
        };

        this.pendingConnects.set(opts.sessionId, {
          epoch,
          cancel: () => {
            cancelled = true;
            finishReject(new Error('USER_CANCELLED'));
          }
        });

        // Hard outer timeout guard (covers DNS/TCP SYN stalls that ssh2 readyTimeout might not fire quickly on)
        hardTimer = setTimeout(() => {
          finishReject(new Error(`连接超时（已超过 ${timeoutSec} 秒）`));
        }, timeoutSec * 1000 + 500);

        client.on('keyboard-interactive', (_name, _inst, _lang, prompts, finish) => {
          finish(prompts.map(() => opts.password || ''));
        });
        client.once('ready', () => {
          if (settled) return;
          if (isStale()) {
            finishReject(new Error('USER_CANCELLED'));
            return;
          }
          settled = true;
          if (hardTimer) {
            clearTimeout(hardTimer);
            hardTimer = null;
          }
          try {
            (client as any)._sock?.setKeepAlive?.(true, 5000);
          } catch {
            // ignore
          }
          state.connected = true;
          resolve();
        });
        client.on('error', (err) => {
          state.lastError = err?.message || String(err);
          if (!settled) {
            finishReject(err);
          }
        });
        client.on('close', () => {
          if (!settled) {
            finishReject(new Error(cancelled ? 'USER_CANCELLED' : state.lastError || 'SSH 连接在握手完成前已关闭'));
          } else {
            this.emitClosedOnce(state, state.lastError || 'Software caused connection abort');
          }
        });
        client.connect(connectConfig);
      });

      if (isStale()) {
        throw new Error('USER_CANCELLED');
      }

      this.sessions.set(opts.sessionId, state);

      // Keep cancel hook registered across SFTP/Shell channel open AND bootstrap execCommand!
      this.pendingConnects.set(opts.sessionId, {
        epoch,
        cancel: () => {
          cancelled = true;
          cleanupAttempt();
        }
      });

      // Open interactive PTY shell (required) & SFTP (optional: auto-fallback to SCP if server lacks sftp-server)
      const wantSftp = (opts.fileProtocol || 'sftp') === 'sftp';
      let sftpFallbackToScp = false;
      const [sftp, shell] = await Promise.all([
        wantSftp
          ? new Promise<SFTPWrapper | null>((resolve) => {
              client.sftp((err, s) => {
                if (err) {
                  sftpFallbackToScp = true;
                  resolve(null);
                } else {
                  resolve(s);
                }
              });
            })
          : Promise.resolve(null),
        new Promise<ClientChannel>((resolve, reject) => {
          client.shell(
            {
              term: 'xterm-256color',
              cols: opts.cols || 100,
              rows: opts.rows || 28
            },
            (err, stream) => (err ? reject(err) : resolve(stream))
          );
        })
      ]);

      state.sftp = sftp;
      state.shell = shell;

      if (isStale()) {
        throw new Error('USER_CANCELLED');
      }

      shell.on('data', (chunk: Buffer) => {
        if (state.closingManually || state.closedEmitted) return;
        const text = chunk.toString('utf-8');
        this.emit('data', { sessionId: opts.sessionId, data: text });

        const clean = stripAnsi(text);
        state.recentOutput = (state.recentOutput + clean).slice(-4000);

        // Detect OSC 7 cwd or standard bash prompt cwd like root@host:/path#
        // eslint-disable-next-line no-control-regex
        const osc7 = text.match(/\x1b\]7;file:\/\/[^/]*([^\x07\x1b]+)(?:\x07|\x1b\\)/);
        if (osc7 && osc7[1]) {
          const decoded = decodeURIComponent(osc7[1]);
          if (decoded !== state.cwd) {
            state.cwd = decoded;
            this.emit('cwd', { sessionId: opts.sessionId, cwd: decoded });
          }
        } else if (state.homeDirResolved) {
          const lines = clean.split(/\r?\n/);
          const lastLine = lines[lines.length - 1] || '';
          const promptMatch = lastLine.match(/^[a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+:([/~][^\s#$>]*)[#$>]\s*$/);
          if (promptMatch && promptMatch[1]) {
            let detected = promptMatch[1];
            const homeBase = state.homeDir;
            if (detected === '~') detected = homeBase;
            else if (detected.startsWith('~/')) detected = homeBase + detected.slice(1);
            if (detected !== state.cwd) {
              state.cwd = detected;
              this.emit('cwd', { sessionId: opts.sessionId, cwd: detected });
            }
          }
        }
      });

      shell.stderr?.on('data', (chunk: Buffer) => {
        if (state.closingManually || state.closedEmitted) return;
        this.emit('data', { sessionId: opts.sessionId, data: chunk.toString('utf-8') });
      });

      shell.on('close', () => {
        this.emitClosedOnce(state, state.lastError || 'Software caused connection abort');
      });

      // Bootstrap session metadata, PATH binaries & remote shell history in one fast exec
      let remoteBins: string[] = [];
      let remoteHistory: string[] = [];
      let utf8Pty = true;
      try {
        const bootOut = await this.execCommand(
          opts.sessionId,
          [
            'echo "===HOME==="; echo "$HOME"',
            'echo "===PWD==="; pwd',
            'echo "===UTF8==="; (locale 2>/dev/null | grep -qi "utf-\\?8" && echo "YES") || echo "NO"',
            'echo "===OS==="; cat /etc/os-release 2>/dev/null | grep -E "^(NAME|VERSION|PRETTY_NAME)=" || uname -sr',
            'echo "===TZ==="; date +"%Z %z"',
            'echo "===BINS==="; (bash -lc "compgen -c" 2>/dev/null || ls /usr/bin /bin /usr/local/bin /sbin /usr/sbin 2>/dev/null) | grep -E "^[a-zA-Z0-9._+-]+$" | sort -u | head -n 1500',
            'echo "===HIST==="; (tail -n 150 ~/.bash_history 2>/dev/null; tail -n 150 ~/.zsh_history 2>/dev/null | sed "s/^: [0-9]*:[0-9]*;//") | grep -v "^$" | tail -n 200'
          ].join('; '),
          10000
        );

        const sections = this.splitSections(bootOut);
        const homeVal = (sections['HOME'] || '').trim().split(/\r?\n/)[0];
        const pwdVal = (sections['PWD'] || '').trim().split(/\r?\n/)[0];
        utf8Pty = (sections['UTF8'] || '').trim().toUpperCase().startsWith('YES');
        if (homeVal && homeVal.startsWith('/')) state.homeDir = homeVal.replace(/\/+$/, '') || '/';
        else if (pwdVal && pwdVal.startsWith('/')) state.homeDir = pwdVal.replace(/\/+$/, '') || '/';
        if (pwdVal && pwdVal.startsWith('/')) state.cwd = pwdVal;
        state.homeDirResolved = true;

        const osRaw = sections['OS'] || '';
        const nameM = osRaw.match(/^NAME="?([^"\n]+)"?/m);
        const verM = osRaw.match(/^VERSION="?([^"\n]+)"?/m);
        const prettyM = osRaw.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
        state.osName = nameM ? nameM[1].split(' ')[0] : 'Linux';
        state.osDetail = verM ? verM[1] : prettyM ? prettyM[1] : osRaw.trim() || 'Linux';
        state.timezone = (sections['TZ'] || 'UTC').trim().split(/\r?\n/)[0] || 'UTC';

        remoteBins = (sections['BINS'] || '')
          .split(/\r?\n/)
          .map((x) => x.trim())
          .filter(Boolean);

        remoteHistory = Array.from(
          new Set(
            (sections['HIST'] || '')
              .split(/\r?\n/)
              .map((x) => x.trim())
              .filter((x) => x && !x.startsWith('#'))
              .reverse()
          )
        );
      } catch {
        state.homeDirResolved = true;
      }

      if (isStale()) {
        throw new Error('USER_CANCELLED');
      }

      if (this.pendingConnects.get(opts.sessionId)?.epoch === epoch) {
        this.pendingConnects.delete(opts.sessionId);
      }

      return {
        sessionId: opts.sessionId,
        cwd: state.cwd,
        osName: state.osName,
        osDetail: state.osDetail,
        timezone: state.timezone,
        utf8Pty,
        sftpFallbackToScp,
        remoteBins,
        remoteHistory
      };
    } catch (err) {
      cleanupAttempt();
      throw err;
    }
  }

  disconnect(sessionId: string): void {
    const nextEpoch = (this.connectEpoch.get(sessionId) || 0) + 1;
    this.connectEpoch.set(sessionId, nextEpoch);
    this.forceTeardownSession(sessionId, true);
  }

  disconnectAll(): void {
    const allIds = new Set<string>([
      ...Array.from(this.sessions.keys()),
      ...Array.from(this.pendingConnects.keys()),
      ...Array.from(this.sessionClients.keys())
    ]);
    for (const id of allIds) {
      this.disconnect(id);
    }
  }

  getClient(sessionId: string): Client | null {
    const state = this.sessions.get(sessionId);
    return state?.connected ? state.client : null;
  }

  writeShell(sessionId: string, data: string): void {
    const state = this.sessions.get(sessionId);
    if (!state?.shell) throw new Error('SSH 会话未连接');
    state.shell.write(data);
  }

  resizeShell(sessionId: string, cols: number, rows: number): void {
    const state = this.sessions.get(sessionId);
    if (!state?.shell) return;
    try {
      state.shell.setWindow(rows, cols, 0, 0);
    } catch {
      // ignore
    }
  }

  getContext(sessionId: string): { cwd: string; os: string; recentOutput: string; user: string } {
    const state = this.sessions.get(sessionId);
    if (!state) return { cwd: '~', os: 'Linux', recentOutput: '', user: 'root' };
    return {
      cwd: state.cwd,
      os: `${state.osName} ${state.osDetail}`.trim(),
      recentOutput: state.recentOutput,
      user: state.opts.username
    };
  }

  execCommand(sessionId: string, command: string, timeoutMs = 12000): Promise<string> {
    const state = this.sessions.get(sessionId);
    if (!state || !state.connected) return Promise.reject(new Error('SSH 会话未连接'));

    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          reject(new Error('命令执行超时'));
        }
      }, timeoutMs);

      state.client.exec(command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          if (!done) {
            done = true;
            reject(err);
          }
          return;
        }
        stream.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf-8');
        });
        stream.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf-8');
        });
        stream.on('close', () => {
          clearTimeout(timer);
          if (!done) {
            done = true;
            resolve(stdout || stderr);
          }
        });
      });
    });
  }

  private splitSections(raw: string): Record<string, string> {
    const result: Record<string, string> = {};
    const parts = raw.split(/^===([A-Z0-9_]+)===\r?\n/m);
    for (let i = 1; i < parts.length; i += 2) {
      result[parts[i]] = parts[i + 1] || '';
    }
    return result;
  }

  // ==================== SFTP OPERATIONS ====================
  private getSftp(sessionId: string): SFTPWrapper {
    const state = this.sessions.get(sessionId);
    if (!state?.sftp || !state.connected) throw new Error('SFTP 通道未连接');
    return state.sftp;
  }

  async listDir(sessionId: string, dirPath: string): Promise<SftpEntry[]> {
    const sftp = this.getSftp(sessionId);
    const target = dirPath || '/';
    const rawList = await new Promise<any[]>((resolve, reject) => {
      sftp.readdir(target, (err, list) => (err ? reject(err) : resolve(list || [])));
    });

    const entries: SftpEntry[] = await Promise.all(
      rawList.map(async (item) => {
        const mode: number = item.attrs?.mode ?? 0;
        const fileTypeBits = mode & 0o170000;
        const isLink = fileTypeBits === 0o120000;
        let isDir = fileTypeBits === 0o040000;
        const fullPath = posixJoin(target, item.filename);
        let symlink: string | undefined;

        if (isLink) {
          try {
            symlink = await new Promise<string>((res, rej) => {
              sftp.readlink(fullPath, (e, t) => (e ? rej(e) : res(t)));
            });
            const stat = await new Promise<any>((res, rej) => {
              sftp.stat(fullPath, (e, st) => (e ? rej(e) : res(st)));
            });
            if (((stat?.mode ?? 0) & 0o170000) === 0o040000) isDir = true;
          } catch {
            // broken symlink
          }
        }

        return {
          name: item.filename,
          path: fullPath,
          type: isDir ? 'dir' : 'file',
          size: item.attrs?.size ?? 0,
          mode,
          perm: formatMode(mode, isDir, isLink),
          mtime: (item.attrs?.mtime ?? 0) * 1000,
          symlink
        };
      })
    );

    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return entries;
  }

  async readFile(sessionId: string, filePath: string, encoding = 'UTF-8'): Promise<{ content: string; size: number; eol: 'LF' | 'CRLF' }> {
    const sftp = this.getSftp(sessionId);
    const stat = await new Promise<any>((resolve, reject) => {
      sftp.stat(filePath, (err, st) => (err ? reject(err) : resolve(st)));
    });
    const maxBytes = 5 * 1024 * 1024;
    if ((stat?.size ?? 0) > maxBytes) {
      throw new Error(`文件过大 (${(stat.size / 1024 / 1024).toFixed(1)} MB)，在线编辑器限制 5 MB 以内，请下载到本地查看`);
    }

    const buf = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const stream = sftp.createReadStream(filePath);
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });

    const enc = encoding.toLowerCase();
    const content = iconv.encodingExists(enc) ? iconv.decode(buf, enc) : buf.toString('utf-8');
    const eol: 'LF' | 'CRLF' = content.includes('\r\n') ? 'CRLF' : 'LF';
    return { content, size: buf.length, eol };
  }

  async writeFile(
    sessionId: string,
    filePath: string,
    content: string,
    encoding = 'UTF-8',
    eol: 'LF' | 'CRLF' = 'LF'
  ): Promise<{ size: number }> {
    const sftp = this.getSftp(sessionId);
    const normalized = eol === 'CRLF' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
    const enc = encoding.toLowerCase();
    const buf = iconv.encodingExists(enc) ? iconv.encode(normalized, enc) : Buffer.from(normalized, 'utf-8');

    // Preserve existing permissions if file exists
    let existingMode: number | null = null;
    try {
      const st = await new Promise<any>((res, rej) => sftp.stat(filePath, (e, s) => (e ? rej(e) : res(s))));
      if (st?.mode) existingMode = st.mode & 0o7777;
    } catch {
      // new file
    }

    await new Promise<void>((resolve, reject) => {
      const ws = sftp.createWriteStream(filePath, { flags: 'w' });
      ws.on('error', reject);
      ws.on('close', () => resolve());
      ws.end(buf);
    });

    if (existingMode !== null) {
      await new Promise<void>((resolve) => {
        sftp.chmod(filePath, existingMode!, () => resolve());
      });
    }

    return { size: buf.length };
  }

  async mkdir(sessionId: string, dirPath: string): Promise<void> {
    const sftp = this.getSftp(sessionId);
    await new Promise<void>((resolve, reject) => {
      sftp.mkdir(dirPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  async createFile(sessionId: string, filePath: string): Promise<void> {
    await this.writeFile(sessionId, filePath, '', 'UTF-8', 'LF');
  }

  async rename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    const sftp = this.getSftp(sessionId);
    await new Promise<void>((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  async chmod(sessionId: string, targetPath: string, octalMode: string): Promise<void> {
    const sftp = this.getSftp(sessionId);
    const parsed = parseInt(octalMode, 8);
    if (Number.isNaN(parsed)) throw new Error('无效权限值，请输入如 755 或 644');
    await new Promise<void>((resolve, reject) => {
      sftp.chmod(targetPath, parsed, (err) => (err ? reject(err) : resolve()));
    });
  }

  async deleteEntry(sessionId: string, targetPath: string, isDir: boolean): Promise<void> {
    if (!targetPath || targetPath === '/' || targetPath === '/root') {
      throw new Error('安全保护：禁止删除系统根目录');
    }
    if (isDir) {
      await this.execCommand(sessionId, `rm -rf ${shellEscape(targetPath)}`);
    } else {
      const sftp = this.getSftp(sessionId);
      await new Promise<void>((resolve, reject) => {
        sftp.unlink(targetPath, (err) => (err ? reject(err) : resolve()));
      });
    }
  }

  async uploadFile(sessionId: string, localPath: string, remoteDir: string): Promise<{ remotePath: string; size: number }> {
    const sftp = this.getSftp(sessionId);
    const stat = fs.statSync(localPath);
    const baseName = path.basename(localPath);
    const remotePath = posixJoin(remoteDir, baseName);
    const transferId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let lastPct = 0;
    let lastEmitAt = 0;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name: baseName,
      dir: 'upload',
      size: stat.size,
      progress: 0,
      status: '上传中'
    });

    try {
      await new Promise<void>((resolve, reject) => {
        sftp.fastPut(
          localPath,
          remotePath,
          {
            step: (transferred: number, _chunk: number, total: number) => {
              const pct = total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : 50;
              const now = Date.now();
              if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
                lastPct = pct;
                lastEmitAt = now;
                this.emit('transfer', {
                  id: transferId,
                  sessionId,
                  name: baseName,
                  dir: 'upload',
                  size: total || stat.size,
                  progress: pct,
                  status: '上传中'
                });
              }
            }
          },
          (err) => (err ? reject(err) : resolve())
        );
      });

      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'upload',
        size: stat.size,
        progress: 100,
        status: '已完成'
      });

      return { remotePath, size: stat.size };
    } catch (err) {
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'upload',
        size: stat.size,
        progress: lastPct,
        status: '失败'
      });
      throw err;
    }
  }

  async downloadFile(sessionId: string, remotePath: string, localPath: string): Promise<{ size: number }> {
    const sftp = this.getSftp(sessionId);
    const baseName = path.posix.basename(remotePath);
    const transferId = `down-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let totalSize = 0;
    let lastPct = 0;
    let lastEmitAt = 0;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name: baseName,
      dir: 'download',
      size: 0,
      progress: 0,
      status: '下载中'
    });

    try {
      await new Promise<void>((resolve, reject) => {
        sftp.fastGet(
          remotePath,
          localPath,
          {
            step: (transferred: number, _chunk: number, total: number) => {
              totalSize = total;
              const pct = total > 0 ? Math.min(99, Math.round((transferred / total) * 100)) : 50;
              const now = Date.now();
              if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
                lastPct = pct;
                lastEmitAt = now;
                this.emit('transfer', {
                  id: transferId,
                  sessionId,
                  name: baseName,
                  dir: 'download',
                  size: total,
                  progress: pct,
                  status: '下载中'
                });
              }
            }
          },
          (err) => (err ? reject(err) : resolve())
        );
      });

      const finalSize = fs.existsSync(localPath) ? fs.statSync(localPath).size : totalSize;
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'download',
        size: finalSize,
        progress: 100,
        status: '已完成'
      });

      return { size: finalSize };
    } catch (err) {
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'download',
        size: totalSize,
        progress: lastPct,
        status: '失败'
      });
      throw err;
    }
  }

  // ==================== AGENTLESS TELEMETRY & PROCESS MANAGER ====================
  async getTelemetry(sessionId: string): Promise<TelemetrySnapshot> {
    const state = this.sessions.get(sessionId);
    if (!state || !state.connected) throw new Error('SSH 会话未连接');

    const cmd = [
      'echo "===UPTIME==="; cat /proc/uptime',
      'echo "===CPU==="; grep "^cpu" /proc/stat',
      'echo "===MEM==="; grep -E "^(MemTotal|MemFree|MemAvailable|Buffers|Cached|SReclaimable):" /proc/meminfo',
      'echo "===NET==="; cat /proc/net/dev',
      'echo "===DISKSTAT==="; cat /proc/diskstats 2>/dev/null',
      'echo "===DF==="; df -B1 -T -P 2>/dev/null | grep -E "^/dev/"',
      'echo "===TOP==="; ps -eo pid,user:20,pcpu,pmem,args --sort=-pcpu 2>/dev/null | sed -n "2,6p"'
    ].join('; ');

    const raw = await this.execCommand(sessionId, cmd, 8000);
    const sec = this.splitSections(raw);
    const now = Date.now();

    // Uptime
    const upSecs = parseFloat((sec['UPTIME'] || '0').trim().split(/\s+/)[0]) || 0;
    const uptimeDays = Math.floor(upSecs / 86400);
    const upHours = Math.floor((upSecs % 86400) / 3600);
    const uptimeText = uptimeDays > 0 ? `${uptimeDays} 天` : `${upHours} 小时`;

    // CPU per-core
    const cpuLines = (sec['CPU'] || '')
      .trim()
      .split(/\r?\n/)
      .filter((l) => /^cpu(\d*)\s/.test(l));
    const currentCpuTimes = cpuLines.map((line) => {
      const nums = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((n) => parseInt(n, 10) || 0);
      const idle = (nums[3] || 0) + (nums[4] || 0);
      const total = nums.reduce((a, b) => a + b, 0);
      return { total, idle };
    });

    let cpuTotal = 0;
    let cpuCores: number[] = [];
    if (state.prevSample && state.prevSample.cpuTimes.length === currentCpuTimes.length) {
      const pcts = currentCpuTimes.map((cur, idx) => {
        const prev = state.prevSample!.cpuTimes[idx];
        const dt = cur.total - prev.total;
        const di = cur.idle - prev.idle;
        if (dt <= 0) return 0;
        return Math.max(0, Math.min(100, +(((dt - di) / dt) * 100).toFixed(1)));
      });
      cpuTotal = pcts[0] || 0;
      cpuCores = pcts.slice(1);
    } else {
      cpuCores = currentCpuTimes.slice(1).map((c) => {
        if (c.total <= 0) return 0;
        return Math.max(0, Math.min(100, +(((c.total - c.idle) / c.total) * 100).toFixed(1)));
      });
      cpuTotal =
        currentCpuTimes[0] && currentCpuTimes[0].total > 0
          ? +(((currentCpuTimes[0].total - currentCpuTimes[0].idle) / currentCpuTimes[0].total) * 100).toFixed(1)
          : 0;
    }

    // Memory
    const memMap: Record<string, number> = {};
    (sec['MEM'] || '').split(/\r?\n/).forEach((line) => {
      const m = line.match(/^(\w+):\s+(\d+)/);
      if (m) memMap[m[1]] = parseInt(m[2], 10) * 1024;
    });
    const memTotalBytes = memMap['MemTotal'] || 1;
    const memFreeBytes = memMap['MemFree'] || 0;
    const memCacheBytes = (memMap['Buffers'] || 0) + (memMap['Cached'] || 0) + (memMap['SReclaimable'] || 0);
    const memUsedBytes = Math.max(0, memTotalBytes - memFreeBytes - memCacheBytes);

    // Network
    let netRx = 0;
    let netTx = 0;
    (sec['NET'] || '').split(/\r?\n/).forEach((line) => {
      const m = line.trim().match(/^([^:]+):\s*(.+)$/);
      if (!m) return;
      const iface = m[1].trim();
      if (iface === 'lo' || iface.startsWith('veth') || iface.startsWith('docker') || iface.startsWith('br-')) return;
      const parts = m[2].trim().split(/\s+/);
      netRx += parseInt(parts[0], 10) || 0;
      netTx += parseInt(parts[8], 10) || 0;
    });

    const elapsedSec = state.prevSample ? Math.max(0.2, (now - state.prevSample.ts) / 1000) : 1;
    const netDownBps = state.prevSample ? Math.max(0, Math.round((netRx - state.prevSample.netRx) / elapsedSec)) : 0;
    const netUpBps = state.prevSample ? Math.max(0, Math.round((netTx - state.prevSample.netTx) / elapsedSec)) : 0;

    // Disk stats
    const curDiskSectors: Record<string, { read: number; write: number }> = {};
    (sec['DISKSTAT'] || '').split(/\r?\n/).forEach((line) => {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 10) return;
      const dev = parts[2];
      curDiskSectors[dev] = {
        read: parseInt(parts[5], 10) || 0,
        write: parseInt(parts[9], 10) || 0
      };
    });

    const disks: TelemetrySnapshot['disks'] = [];
    const seenMounts = new Set<string>();
    (sec['DF'] || '').split(/\r?\n/).forEach((line) => {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 7) return;
      const device = parts[0];
      const fsType = parts[1];
      const totalBytes = parseInt(parts[2], 10) || 0;
      const availBytes = parseInt(parts[4], 10) || 0;
      const usedPct = parseInt(parts[5].replace('%', ''), 10) || 0;
      const mount = parts.slice(6).join(' ');
      if (seenMounts.has(mount) || mount.startsWith('/snap') || mount.startsWith('/boot/efi')) return;
      seenMounts.add(mount);

      const shortDev = device.replace(/^\/dev\//, '');
      const prevD = state.prevSample?.diskSectors[shortDev];
      const curD = curDiskSectors[shortDev];
      const readBps = prevD && curD ? Math.max(0, Math.round(((curD.read - prevD.read) * 512) / elapsedSec)) : 0;
      const writeBps = prevD && curD ? Math.max(0, Math.round(((curD.write - prevD.write) * 512) / elapsedSec)) : 0;

      disks.push({ mount, fsType, device, totalBytes, availBytes, usedPct, readBps, writeBps });
    });

    // Top processes
    const topProcesses: TelemetrySnapshot['topProcesses'] = [];
    (sec['TOP'] || '').split(/\r?\n/).forEach((line) => {
      const m = line.trim().match(/^(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$/);
      if (m) {
        topProcesses.push({
          pid: parseInt(m[1], 10),
          user: m[2],
          cpu: parseFloat(m[3]) || 0,
          memPct: parseFloat(m[4]) || 0,
          cmd: m[5]
        });
      }
    });

    state.prevSample = {
      ts: now,
      cpuTimes: currentCpuTimes,
      netRx,
      netTx,
      diskSectors: curDiskSectors
    };

    return {
      osName: state.osName,
      osDetail: state.osDetail,
      timezone: state.timezone,
      uptimeDays,
      uptimeText,
      cpuTotal,
      cpuCores,
      memTotalBytes,
      memUsedBytes,
      memCacheBytes,
      memFreeBytes,
      netUpBps,
      netDownBps,
      netTxTotalBytes: netTx,
      netRxTotalBytes: netRx,
      disks: disks.slice(0, 8),
      topProcesses: topProcesses.slice(0, 4)
    };
  }

  async listProcesses(sessionId: string): Promise<ProcessItem[]> {
    const raw = await this.execCommand(
      sessionId,
      'LC_ALL=C ps -eo pid,user:24,stat,pcpu,pmem,rss,lstart,args --sort=-pcpu 2>/dev/null | head -n 150',
      10000
    );
    const items: ProcessItem[] = [];
    const lines = raw.split(/\r?\n/).slice(1);
    const months: Record<string, string> = {
      Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
      Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
    };
    for (const line of lines) {
      const m = line
        .trim()
        .match(/^(\d+)\s+(\S+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+\w+\s+(\w+)\s+(\d+)\s+([\d:]+)\s+\d{4}\s+(.+)$/);
      if (m) {
        const mon = months[m[7]] || '01';
        const day = m[8].padStart(2, '0');
        items.push({
          pid: parseInt(m[1], 10),
          user: m[2],
          stat: m[3].charAt(0),
          cpu: parseFloat(m[4]) || 0,
          memPct: parseFloat(m[5]) || 0,
          memMb: +((parseInt(m[6], 10) || 0) / 1024).toFixed(1),
          start: `${mon}-${day} ${m[9]}`,
          cmd: m[10]
        });
      }
    }
    return items;
  }

  async killProcess(sessionId: string, pid: number, signal: 'TERM' | 'KILL' = 'TERM'): Promise<void> {
    if (!Number.isInteger(pid) || pid <= 1) throw new Error('不允许终止系统核心进程');
    const sigFlag = signal === 'KILL' ? '-9' : '-15';
    await this.execCommand(sessionId, `kill ${sigFlag} ${pid}`);
  }
}

export const sshManager = new SshManager();
