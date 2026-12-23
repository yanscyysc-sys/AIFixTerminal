import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import iconv from 'iconv-lite';
import { EventEmitter } from 'events';
import type { ProcessItem, SftpEntry, TelemetrySnapshot } from './sshManager';
import { execFile } from 'child_process';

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

/**
 * Convert a forward-slash path (like 'C:/Users/me' or '/Users/me') into a native OS path.
 */
export function toNativePath(p: string): string {
  const clean = (p || '').trim();
  if (process.platform === 'win32') {
    const fwd = clean.replace(/\\/g, '/');
    if (/^[a-zA-Z]:$/.test(fwd)) return `${fwd.toUpperCase()}\\`;
    if (/^[a-zA-Z]:\//.test(fwd)) {
      return fwd.replace(/^([a-zA-Z]):/, (_, d) => `${d.toUpperCase()}:`).replace(/\//g, '\\');
    }
    if (fwd === '/' || !fwd) return os.homedir();
    return path.win32.normalize(fwd);
  }
  if (!clean) return os.homedir();
  return clean.replace(/\\/g, '/');
}

/**
 * Convert a native OS path to forward-slash normalized form ('C:/Users/me' or '/Users/me').
 */
export function toForwardPath(p: string): string {
  if (!p) return process.platform === 'win32' ? 'C:/' : '/';
  let fwd = p.replace(/\\/g, '/');
  if (process.platform === 'win32') {
    if (/^[a-zA-Z]:$/.test(fwd)) return `${fwd.toUpperCase()}/`;
    fwd = fwd.replace(/^([a-zA-Z]):/, (_, d) => `${d.toUpperCase()}:`);
    // strip trailing slash except for drive root like C:/
    if (!/^[A-Z]:\/$/.test(fwd)) fwd = fwd.replace(/\/+$/, '');
    return fwd;
  }
  if (fwd !== '/') fwd = fwd.replace(/\/+$/, '');
  return fwd || '/';
}

function joinForward(dir: string, name: string): string {
  const cleanName = name.replace(/^[/\\]+/, '');
  const d = (dir || '/').replace(/\\/g, '/');
  if (process.platform === 'win32') {
    if (d === '/' || !d) return `${cleanName}`;
    if (/^[a-zA-Z]:$/.test(d)) return `${d.toUpperCase()}/${cleanName}`;
    return `${d.replace(/\/+$/, '')}/${cleanName}`;
  }
  if (d === '/') return `/${cleanName}`;
  return `${d.replace(/\/+$/, '')}/${cleanName}`;
}

async function listWindowsDrives(): Promise<SftpEntry[]> {
  const entries: SftpEntry[] = [];
  for (let code = 65; code <= 90; code++) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      const st = await fsp.stat(root);
      entries.push({
        name: `${letter}:`,
        path: `${letter}:/`,
        type: 'dir',
        size: 0,
        mode: st.mode,
        perm: 'drwxr-xr-x',
        mtime: st.mtimeMs || Date.now()
      });
    } catch {
      // drive not present or inaccessible
    }
  }
  return entries;
}

interface CpuPrevSample {
  ts: number;
  cores: Array<{ total: number; idle: number }>;
  netRx: number;
  netTx: number;
}

function execFilePromise(cmd: string, args: string[], timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err && !stdout) reject(err);
      else resolve(String(stdout || ''));
    });
  });
}

function sampleCpus(): Array<{ total: number; idle: number }> {
  return os.cpus().map((c) => {
    const t = c.times;
    const total = t.user + t.nice + t.sys + t.idle + t.irq;
    return { total, idle: t.idle };
  });
}

/**
 * Local filesystem + telemetry backend matching the sshManager/scpManager/ftpManager interface.
 */
export class LocalFileManager extends EventEmitter {
  private prevSamples = new Map<string, CpuPrevSample>();

  async listDir(_sessionId: string, dirPath: string): Promise<SftpEntry[]> {
    const raw = (dirPath || '').trim().replace(/\\/g, '/');
    if (process.platform === 'win32' && (!raw || raw === '/')) {
      return await listWindowsDrives();
    }

    const forwardDir = raw ? (process.platform === 'win32' && /^[a-zA-Z]:$/.test(raw) ? `${raw.toUpperCase()}/` : raw) : toForwardPath(os.homedir());
    const nativeDir = toNativePath(forwardDir);
    const dirents = await fsp.readdir(nativeDir, { withFileTypes: true });

    const entries: SftpEntry[] = await Promise.all(
      dirents.map(async (d) => {
        const nativeFull = path.join(nativeDir, d.name);
        const fwdFull = joinForward(forwardDir, d.name);
        const isLink = d.isSymbolicLink();
        let isDir = d.isDirectory();
        let size = 0;
        let mode = isDir ? 0o040755 : 0o100644;
        let mtime = 0;
        let symlink: string | undefined;

        try {
          if (isLink) {
            try {
              symlink = await fsp.readlink(nativeFull);
            } catch {
              // ignore
            }
            const st = await fsp.stat(nativeFull);
            isDir = st.isDirectory();
            size = st.size;
            mode = st.mode;
            mtime = st.mtimeMs;
          } else {
            const st = await fsp.lstat(nativeFull);
            isDir = st.isDirectory();
            size = st.size;
            mode = st.mode;
            mtime = st.mtimeMs;
          }
        } catch {
          // permission denied or broken symlink
        }

        return {
          name: d.name,
          path: fwdFull,
          type: isDir ? 'dir' : 'file',
          size,
          mode,
          perm: formatMode(mode, isDir, isLink),
          mtime,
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

  async readFile(
    _sessionId: string,
    filePath: string,
    encoding = 'UTF-8'
  ): Promise<{ content: string; size: number; eol: 'LF' | 'CRLF' }> {
    const nativePath = toNativePath(filePath);
    const stat = await fsp.stat(nativePath);
    const maxBytes = 5 * 1024 * 1024;
    if (stat.size > maxBytes) {
      throw new Error(`文件过大 (${(stat.size / 1024 / 1024).toFixed(1)} MB)，在线编辑器限制 5 MB 以内`);
    }
    const buf = await fsp.readFile(nativePath);
    const enc = encoding.toLowerCase();
    const content = iconv.encodingExists(enc) ? iconv.decode(buf, enc) : buf.toString('utf-8');
    const eol: 'LF' | 'CRLF' = content.includes('\r\n') ? 'CRLF' : 'LF';
    return { content, size: buf.length, eol };
  }

  async writeFile(
    _sessionId: string,
    filePath: string,
    content: string,
    encoding = 'UTF-8',
    eol: 'LF' | 'CRLF' = 'LF'
  ): Promise<{ size: number }> {
    const nativePath = toNativePath(filePath);
    const normalized = eol === 'CRLF' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
    const enc = encoding.toLowerCase();
    const buf = iconv.encodingExists(enc) ? iconv.encode(normalized, enc) : Buffer.from(normalized, 'utf-8');

    let existingMode: number | null = null;
    try {
      const st = await fsp.stat(nativePath);
      existingMode = st.mode & 0o7777;
    } catch {
      // new file
    }

    await fsp.mkdir(path.dirname(nativePath), { recursive: true });
    await fsp.writeFile(nativePath, buf);

    if (process.platform !== 'win32' && existingMode !== null) {
      try {
        await fsp.chmod(nativePath, existingMode);
      } catch {
        // ignore
      }
    }
    return { size: buf.length };
  }

  async mkdir(_sessionId: string, dirPath: string): Promise<void> {
    await fsp.mkdir(toNativePath(dirPath), { recursive: true });
  }

  async createFile(sessionId: string, filePath: string): Promise<void> {
    await this.writeFile(sessionId, filePath, '', 'UTF-8', 'LF');
  }

  async rename(_sessionId: string, oldPath: string, newPath: string): Promise<void> {
    await fsp.rename(toNativePath(oldPath), toNativePath(newPath));
  }

  async chmod(_sessionId: string, targetPath: string, octalMode: string): Promise<void> {
    if (process.platform === 'win32') {
      throw new Error('Windows 本地文件系统不支持 chmod 权限修改');
    }
    const parsed = parseInt(octalMode, 8);
    if (Number.isNaN(parsed)) throw new Error('无效权限值，请输入如 755 或 644');
    await fsp.chmod(toNativePath(targetPath), parsed);
  }

  async deleteEntry(_sessionId: string, targetPath: string, isDir: boolean): Promise<void> {
    const native = toNativePath(targetPath);
    const trimmed = native.replace(/[\\/]+$/, '');
    if (!trimmed || trimmed === '/' || /^[a-zA-Z]:$/.test(trimmed)) {
      throw new Error('安全保护：禁止删除系统根目录');
    }
    if (trimmed === path.resolve(os.homedir()).replace(/[\\/]+$/, '')) {
      throw new Error('安全保护：禁止删除用户主目录');
    }
    if (isDir) {
      await fsp.rm(native, { recursive: true, force: true });
    } else {
      await fsp.unlink(native);
    }
  }

  async uploadFile(sessionId: string, localSrcPath: string, targetDir: string): Promise<{ remotePath: string; size: number }> {
    const baseName = path.basename(localSrcPath);
    const destForward = joinForward(targetDir, baseName);
    const destNative = toNativePath(destForward);
    const stat = await fsp.stat(localSrcPath);
    const transferId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name: baseName,
      dir: 'upload',
      size: stat.size,
      progress: 0,
      status: '复制中'
    });

    try {
      if (path.resolve(localSrcPath) !== path.resolve(destNative)) {
        await fsp.copyFile(localSrcPath, destNative);
      }
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'upload',
        size: stat.size,
        progress: 100,
        status: '已完成'
      });
      return { remotePath: destForward, size: stat.size };
    } catch (err) {
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'upload',
        size: stat.size,
        progress: 0,
        status: '失败'
      });
      throw err;
    }
  }

  async downloadFile(sessionId: string, srcPath: string, destLocalPath: string): Promise<{ size: number }> {
    const srcNative = toNativePath(srcPath);
    const baseName = path.basename(srcNative);
    const stat = await fsp.stat(srcNative);
    const transferId = `down-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name: baseName,
      dir: 'download',
      size: stat.size,
      progress: 0,
      status: '复制中'
    });

    try {
      if (path.resolve(srcNative) !== path.resolve(destLocalPath)) {
        await fsp.copyFile(srcNative, destLocalPath);
      }
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'download',
        size: stat.size,
        progress: 100,
        status: '已完成'
      });
      return { size: stat.size };
    } catch (err) {
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name: baseName,
        dir: 'download',
        size: stat.size,
        progress: 0,
        status: '失败'
      });
      throw err;
    }
  }

  // ==================== LOCAL TELEMETRY & PROCESS MANAGER ====================
  async getTelemetry(sessionId: string): Promise<TelemetrySnapshot> {
    const now = Date.now();
    const curCores = sampleCpus();
    const prev = this.prevSamples.get(sessionId);

    let cpuCores: number[] = [];
    let cpuTotal = 0;
    if (prev && prev.cores.length === curCores.length) {
      cpuCores = curCores.map((c, i) => {
        const dt = c.total - prev.cores[i].total;
        const di = c.idle - prev.cores[i].idle;
        if (dt <= 0) return 0;
        return Math.max(0, Math.min(100, +(((dt - di) / dt) * 100).toFixed(1)));
      });
      cpuTotal = cpuCores.length
        ? +(cpuCores.reduce((a, b) => a + b, 0) / cpuCores.length).toFixed(1)
        : 0;
    } else {
      cpuCores = curCores.map((c) => (c.total > 0 ? Math.max(0, Math.min(100, +(((c.total - c.idle) / c.total) * 100).toFixed(1))) : 0));
      cpuTotal = cpuCores.length
        ? +(cpuCores.reduce((a, b) => a + b, 0) / cpuCores.length).toFixed(1)
        : 0;
    }

    const memTotalBytes = os.totalmem() || 1;
    let memFreeBytes = os.freemem();
    let memCacheBytes = 0;
    let memUsedBytes = Math.max(0, memTotalBytes - memFreeBytes);

    if (process.platform === 'darwin') {
      try {
        const vm = await execFilePromise('vm_stat', [], 4000);
        const pageSizeM = vm.match(/page size of (\d+) bytes/i);
        const pageSize = pageSizeM ? parseInt(pageSizeM[1], 10) : 16384;
        const readPages = (label: string) => {
          const m = vm.match(new RegExp(`${label}:\\s*(\\d+)`, 'i'));
          return m ? parseInt(m[1], 10) * pageSize : 0;
        };
        const active = readPages('Pages active');
        const wired = readPages('Pages wired down');
        const compressed = readPages('Pages occupied by compressor');
        const inactive = readPages('Pages inactive');
        const speculative = readPages('Pages speculative');
        const free = readPages('Pages free');
        if (active + wired > 0) {
          memUsedBytes = Math.min(memTotalBytes, active + wired + compressed);
          memCacheBytes = Math.min(memTotalBytes - memUsedBytes, inactive + speculative);
          memFreeBytes = Math.max(0, free || memTotalBytes - memUsedBytes - memCacheBytes);
        }
      } catch {
        // fallback to os.freemem()
      }
    }

    const uptimeSec = os.uptime();
    const uptimeDays = Math.floor(uptimeSec / 86400);
    const uptimeHours = Math.floor((uptimeSec % 86400) / 3600);
    const uptimeText = uptimeDays > 0 ? `${uptimeDays} 天` : `${uptimeHours} 小时`;

    let netRx = 0;
    let netTx = 0;
    if (process.platform === 'darwin') {
      try {
        const net = await execFilePromise('netstat', ['-ibn'], 4000);
        const seen = new Set<string>();
        for (const line of net.split(/\r?\n/).slice(1)) {
          const parts = line.trim().split(/\s+/);
          if (parts.length < 10) continue;
          const iface = parts[0];
          if (iface.startsWith('lo') || iface.startsWith('utun') || iface.startsWith('awdl') || seen.has(iface)) continue;
          // Link# rows carry interface byte counters
          if (parts[2].startsWith('<Link#')) {
            seen.add(iface);
            const ibytes = parseInt(parts[6], 10) || 0;
            const obytes = parseInt(parts[9], 10) || 0;
            netRx += ibytes;
            netTx += obytes;
          }
        }
      } catch {
        // ignore
      }
    }

    const elapsedSec = prev ? Math.max(0.2, (now - prev.ts) / 1000) : 1;
    const netDownBps = prev && netRx >= prev.netRx ? Math.max(0, Math.round((netRx - prev.netRx) / elapsedSec)) : 0;
    const netUpBps = prev && netTx >= prev.netTx ? Math.max(0, Math.round((netTx - prev.netTx) / elapsedSec)) : 0;

    this.prevSamples.set(sessionId, { ts: now, cores: curCores, netRx, netTx });

    const disks = await this.getLocalDisks();
    const topProcesses = await this.getTopProcesses();

    const osName =
      process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : os.type();
    const osDetail = `${os.release()} (${os.arch()})`;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';

    return {
      osName,
      osDetail,
      timezone,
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
      disks,
      topProcesses
    };
  }

  private async getLocalDisks(): Promise<TelemetrySnapshot['disks']> {
    const disks: TelemetrySnapshot['disks'] = [];
    if (process.platform === 'win32') {
      try {
        const ps = `Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Used -ne $null } | ForEach-Object { "$($_.Name):|$($_.Used)|$($_.Free)" }`;
        const out = await execFilePromise(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', ps],
          5000
        );
        for (const line of out.split(/\r?\n/)) {
          const parts = line.trim().split('|');
          if (parts.length < 3) continue;
          const used = Number(parts[1]) || 0;
          const free = Number(parts[2]) || 0;
          const total = used + free;
          if (total <= 0) continue;
          disks.push({
            mount: `${parts[0]}/`,
            fsType: 'NTFS',
            device: parts[0],
            totalBytes: total,
            availBytes: free,
            usedPct: Math.round((used / total) * 100),
            readBps: 0,
            writeBps: 0
          });
        }
      } catch {
        // ignore
      }
      return disks.slice(0, 8);
    }

    try {
      const out = await execFilePromise('df', ['-kP'], 4000);
      const seen = new Set<string>();
      for (const line of out.split(/\r?\n/).slice(1)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 6) continue;
        const device = parts[0];
        if (!device.startsWith('/dev/')) continue;
        const totalBytes = (parseInt(parts[1], 10) || 0) * 1024;
        const availBytes = (parseInt(parts[3], 10) || 0) * 1024;
        const usedPct = parseInt(parts[4].replace('%', ''), 10) || 0;
        const mount = parts.slice(5).join(' ');
        if (
          seen.has(mount) ||
          mount.startsWith('/System/Volumes/VM') ||
          mount.startsWith('/System/Volumes/Preboot') ||
          mount.startsWith('/System/Volumes/Update') ||
          mount.startsWith('/System/Volumes/xarts') ||
          mount.startsWith('/System/Volumes/iSCPreboot') ||
          mount.startsWith('/System/Volumes/Hardware') ||
          mount.startsWith('/Volumes/Recovery')
        ) {
          continue;
        }
        seen.add(mount);
        disks.push({
          mount,
          fsType: process.platform === 'darwin' ? 'APFS' : 'fs',
          device,
          totalBytes,
          availBytes,
          usedPct,
          readBps: 0,
          writeBps: 0
        });
      }
    } catch {
      // ignore
    }
    return disks.slice(0, 8);
  }

  private async getTopProcesses(): Promise<TelemetrySnapshot['topProcesses']> {
    try {
      const all = await this.listProcesses('');
      return all.slice(0, 4).map((p) => ({
        pid: p.pid,
        user: p.user,
        cpu: p.cpu,
        memPct: p.memPct,
        cmd: p.cmd
      }));
    } catch {
      return [];
    }
  }

  async listProcesses(_sessionId: string): Promise<ProcessItem[]> {
    if (process.platform === 'win32') {
      try {
        const ps = `Get-Process | Sort-Object CPU -Descending | Select-Object -First 120 | ForEach-Object { "$($_.Id)|$($_.CPU)|$($_.WorkingSet64)|$($_.ProcessName)" }`;
        const out = await execFilePromise(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', ps],
          8000
        );
        const totalMem = os.totalmem() || 1;
        const items: ProcessItem[] = [];
        for (const line of out.split(/\r?\n/)) {
          const parts = line.trim().split('|');
          if (parts.length < 4) continue;
          const pid = parseInt(parts[0], 10);
          if (!pid) continue;
          const ws = Number(parts[2]) || 0;
          items.push({
            pid,
            user: os.userInfo().username || 'user',
            stat: 'R',
            cpu: +(Number(parts[1]) || 0).toFixed(1),
            memMb: +(ws / 1024 / 1024).toFixed(1),
            memPct: +((ws / totalMem) * 100).toFixed(1),
            start: '',
            cmd: parts.slice(3).join('|')
          });
        }
        return items;
      } catch {
        return [];
      }
    }

    // macOS / Linux
    const items: ProcessItem[] = [];
    try {
      const args =
        process.platform === 'darwin'
          ? ['-axo', 'pid=,user=,stat=,pcpu=,pmem=,rss=,lstart=,command=', '-r']
          : ['-eo', 'pid=,user:24,stat=,pcpu=,pmem=,rss=,lstart=,args=', '--sort=-pcpu'];
      const out = await execFilePromise('ps', args, 8000);
      const months: Record<string, string> = {
        Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
        Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
      };
      for (const line of out.split(/\r?\n/).slice(0, 150)) {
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
    } catch {
      // ignore
    }
    return items;
  }

  async killProcess(_sessionId: string, pid: number, signal: 'TERM' | 'KILL' = 'TERM'): Promise<void> {
    if (!Number.isInteger(pid) || pid <= 1) {
      throw new Error('不允许终止系统核心进程');
    }
    if (process.platform === 'win32') {
      const args = signal === 'KILL' ? ['/F', '/PID', String(pid)] : ['/PID', String(pid)];
      await execFilePromise('taskkill', args, 5000);
      return;
    }
    process.kill(pid, signal === 'KILL' ? 'SIGKILL' : 'SIGTERM');
  }

  clearSession(sessionId: string): void {
    this.prevSamples.delete(sessionId);
  }
}

export const localFileManager = new LocalFileManager();
