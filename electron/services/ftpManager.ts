import { Client as FtpClient, FileInfo, FileType } from 'basic-ftp';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { Readable, Writable } from 'stream';
import iconv from 'iconv-lite';
import type { SftpEntry } from './sshManager';

export interface FtpConnectOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  secure?: boolean;
}

interface FtpSessionState {
  opts: FtpConnectOptions;
  client: FtpClient;
  queue: Promise<any>;
}

function posixJoin(dir: string, name: string): string {
  if (!dir || dir === '/') return '/' + name.replace(/^\/+/, '');
  return dir.replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '');
}

function formatFtpPerm(info: FileInfo): string {
  const isDir = info.type === FileType.Directory;
  const isLink = info.type === FileType.SymbolicLink;
  const typeChar = isLink ? 'l' : isDir ? 'd' : '-';
  const p = info.permissions;
  if (!p) {
    return isDir ? 'drwxr-xr-x' : isLink ? 'lrwxrwxrwx' : '-rw-r--r--';
  }
  const bit = (n: number) =>
    `${n & 4 ? 'r' : '-'}${n & 2 ? 'w' : '-'}${n & 1 ? 'x' : '-'}`;
  return typeChar + bit(p.user) + bit(p.group) + bit(p.world);
}

function computeFtpMode(info: FileInfo): number {
  const p = info.permissions;
  if (!p) return info.type === FileType.Directory ? 0o755 : 0o644;
  return ((p.user & 7) << 6) | ((p.group & 7) << 3) | (p.world & 7);
}

export class FtpManager extends EventEmitter {
  private sessions = new Map<string, FtpSessionState>();

  private async openClient(opts: FtpConnectOptions): Promise<FtpClient> {
    const client = new FtpClient(15000);
    await client.access({
      host: opts.host,
      port: opts.port || 21,
      user: opts.user || 'anonymous',
      password: opts.password || '',
      secure: Boolean(opts.secure),
      secureOptions: opts.secure ? { rejectUnauthorized: false } : undefined
    });
    return client;
  }

  async connect(sessionId: string, opts: FtpConnectOptions): Promise<void> {
    this.disconnect(sessionId);
    const client = await this.openClient(opts);
    this.sessions.set(sessionId, {
      opts,
      client,
      queue: Promise.resolve()
    });
  }

  disconnect(sessionId: string): void {
    const st = this.sessions.get(sessionId);
    if (!st) return;
    try {
      st.client.close();
    } catch {
      // ignore
    }
    this.sessions.delete(sessionId);
  }

  disconnectAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.disconnect(id);
    }
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  private runSerialized<T>(sessionId: string, task: (client: FtpClient) => Promise<T>): Promise<T> {
    const st = this.sessions.get(sessionId);
    if (!st) {
      return Promise.reject(new Error('FTP 文件通道未连接（请检查服务器 FTP 端口与账号配置）'));
    }

    const execute = async (): Promise<T> => {
      if (st.client.closed) {
        st.client = await this.openClient(st.opts);
      }
      try {
        return await task(st.client);
      } catch (err: any) {
        const msg = String(err?.message || err);
        if (st.client.closed || /closed|FIN|ECONNRESET|ETIMEDOUT|broken pipe/i.test(msg)) {
          // One transparent reconnect attempt for idle FTP timeout
          try {
            st.client.close();
          } catch {
            // ignore
          }
          st.client = await this.openClient(st.opts);
          return await task(st.client);
        }
        throw err;
      }
    };

    const next = st.queue.then(execute, execute);
    st.queue = next.catch(() => {});
    return next;
  }

  async listDir(sessionId: string, dirPath: string): Promise<SftpEntry[]> {
    return this.runSerialized(sessionId, async (client) => {
      const target = dirPath || '/';
      const items = await client.list(target);
      const entries: SftpEntry[] = [];

      for (const info of items) {
        if (info.name === '.' || info.name === '..') continue;
        const isLink = info.type === FileType.SymbolicLink;
        let isDir = info.type === FileType.Directory;
        if (isLink && info.link) {
          // Treat directory-looking symlinks heuristically or keep as dir if target has no extension
          isDir = !/\.[a-zA-Z0-9]{1,8}$/.test(info.link);
        }
        entries.push({
          name: info.name,
          path: posixJoin(target, info.name),
          type: isDir ? 'dir' : 'file',
          size: info.size || 0,
          perm: formatFtpPerm(info),
          mode: computeFtpMode(info),
          mtime: info.modifiedAt ? info.modifiedAt.getTime() : Date.now(),
          symlink: isLink && info.link ? info.link : undefined
        });
      }

      entries.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      return entries;
    });
  }

  async readFile(
    sessionId: string,
    filePath: string,
    encoding = 'UTF-8'
  ): Promise<{ content: string; size: number; eol: 'LF' | 'CRLF' }> {
    return this.runSerialized(sessionId, async (client) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const sink = new Writable({
        write(chunk, _enc, cb) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > 5 * 1024 * 1024) {
            cb(new Error('文件大于 5MB，请下载到本地查看'));
            return;
          }
          chunks.push(buf);
          cb();
        }
      });

      await client.downloadTo(sink, filePath);
      const buf = Buffer.concat(chunks);
      const encKey = encoding.toLowerCase().replace(/[^a-z0-9]/g, '');
      const content =
        encKey === 'gbk' || encKey === 'gb2312'
          ? iconv.decode(buf, 'gbk')
          : encKey === 'utf16' || encKey === 'utf16le'
            ? iconv.decode(buf, 'utf16le')
            : buf.toString('utf-8');
      const eol: 'LF' | 'CRLF' = content.includes('\r\n') ? 'CRLF' : 'LF';
      return { content, size: buf.length, eol };
    });
  }

  async writeFile(
    sessionId: string,
    filePath: string,
    content: string,
    encoding = 'UTF-8',
    eol: 'LF' | 'CRLF' = 'LF'
  ): Promise<{ size: number }> {
    return this.runSerialized(sessionId, async (client) => {
      const normalized = eol === 'CRLF' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
      const encKey = encoding.toLowerCase().replace(/[^a-z0-9]/g, '');
      const buf =
        encKey === 'gbk' || encKey === 'gb2312'
          ? iconv.encode(normalized, 'gbk')
          : encKey === 'utf16' || encKey === 'utf16le'
            ? iconv.encode(normalized, 'utf16le')
            : Buffer.from(normalized, 'utf-8');

      await client.uploadFrom(Readable.from([buf]), filePath);
      return { size: buf.length };
    });
  }

  async mkdir(sessionId: string, dirPath: string): Promise<void> {
    await this.runSerialized(sessionId, async (client) => {
      await client.send(`MKD ${dirPath}`);
    });
  }

  async createFile(sessionId: string, filePath: string): Promise<void> {
    await this.runSerialized(sessionId, async (client) => {
      await client.uploadFrom(Readable.from([Buffer.alloc(0)]), filePath);
    });
  }

  async rename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    await this.runSerialized(sessionId, async (client) => {
      await client.rename(oldPath, newPath);
    });
  }

  async chmod(sessionId: string, targetPath: string, octalMode: string): Promise<void> {
    await this.runSerialized(sessionId, async (client) => {
      const clean = octalMode.replace(/[^0-7]/g, '').slice(-4) || '644';
      try {
        await client.send(`SITE CHMOD ${clean} ${targetPath}`);
      } catch (err: any) {
        throw new Error(`FTP 服务器不支持 SITE CHMOD（${err?.message || err}）`);
      }
    });
  }

  async deleteEntry(sessionId: string, targetPath: string, isDir: boolean): Promise<void> {
    await this.runSerialized(sessionId, async (client) => {
      if (isDir) {
        await client.removeDir(targetPath);
      } else {
        await client.remove(targetPath);
      }
    });
  }

  async uploadFile(
    sessionId: string,
    localPath: string,
    remoteDir: string
  ): Promise<{ remotePath: string; size: number }> {
    return this.runSerialized(sessionId, async (client) => {
      const stat = fs.statSync(localPath);
      const name = path.basename(localPath);
      const remotePath = posixJoin(remoteDir, name);
      const transferId = `ftp-up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let lastPct = 0;
      let lastEmitAt = 0;

      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'upload',
        protocol: 'ftp',
        size: stat.size,
        progress: 0,
        status: '上传中'
      });

      client.trackProgress((info) => {
        const pct = stat.size > 0 ? Math.min(99, Math.round((info.bytes / stat.size) * 100)) : 100;
        const now = Date.now();
        if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
          lastPct = pct;
          lastEmitAt = now;
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'upload',
            protocol: 'ftp',
            size: stat.size,
            progress: pct,
            status: '上传中'
          });
        }
      });

      try {
        await client.uploadFrom(localPath, remotePath);
        this.emit('transfer', {
          id: transferId,
          sessionId,
          name,
          dir: 'upload',
          protocol: 'ftp',
          size: stat.size,
          progress: 100,
          status: '已完成'
        });
        return { remotePath, size: stat.size };
      } catch (err) {
        this.emit('transfer', {
          id: transferId,
          sessionId,
          name,
          dir: 'upload',
          protocol: 'ftp',
          size: stat.size,
          progress: lastPct,
          status: '失败'
        });
        throw err;
      } finally {
        client.trackProgress();
      }
    });
  }

  async downloadFile(
    sessionId: string,
    remotePath: string,
    localPath: string
  ): Promise<{ size: number }> {
    return this.runSerialized(sessionId, async (client) => {
      const name = path.posix.basename(remotePath);
      let totalSize = 0;
      try {
        totalSize = await client.size(remotePath);
      } catch {
        totalSize = 0;
      }
      const transferId = `ftp-dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      let lastPct = 0;
      let lastEmitAt = 0;

      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'download',
        protocol: 'ftp',
        size: totalSize,
        progress: 0,
        status: '下载中'
      });

      client.trackProgress((info) => {
        const pct = totalSize > 0 ? Math.min(99, Math.round((info.bytes / totalSize) * 100)) : 50;
        const now = Date.now();
        if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
          lastPct = pct;
          lastEmitAt = now;
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'download',
            protocol: 'ftp',
            size: totalSize || info.bytes,
            progress: pct,
            status: '下载中'
          });
        }
      });

      try {
        await client.downloadTo(localPath, remotePath);
        const finalSize = fs.existsSync(localPath) ? fs.statSync(localPath).size : totalSize;
        this.emit('transfer', {
          id: transferId,
          sessionId,
          name,
          dir: 'download',
          protocol: 'ftp',
          size: finalSize,
          progress: 100,
          status: '已完成'
        });
        return { size: finalSize };
      } catch (err) {
        this.emit('transfer', {
          id: transferId,
          sessionId,
          name,
          dir: 'download',
          protocol: 'ftp',
          size: totalSize,
          progress: lastPct,
          status: '失败'
        });
        throw err;
      } finally {
        client.trackProgress();
      }
    });
  }
}

export const ftpManager = new FtpManager();
