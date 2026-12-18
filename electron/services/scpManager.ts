import { Client } from 'ssh2';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import iconv from 'iconv-lite';
import { sshManager, SftpEntry } from './sshManager';

function posixJoin(dir: string, name: string): string {
  if (!dir || dir === '/') return '/' + name.replace(/^\/+/, '');
  return dir.replace(/\/+$/, '') + '/' + name.replace(/^\/+/, '');
}

function shellEscape(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

function permStringToMode(perm: string): number {
  if (!perm || perm.length < 10) return 0o644;
  let m = 0;
  if (perm[1] === 'r') m |= 0o400;
  if (perm[2] === 'w') m |= 0o200;
  if (perm[3] === 'x' || perm[3] === 's') m |= 0o100;
  if (perm[4] === 'r') m |= 0o040;
  if (perm[5] === 'w') m |= 0o020;
  if (perm[6] === 'x' || perm[6] === 's') m |= 0o010;
  if (perm[7] === 'r') m |= 0o004;
  if (perm[8] === 'w') m |= 0o002;
  if (perm[9] === 'x' || perm[9] === 't') m |= 0o001;
  return m;
}

/**
 * Genuine SCP Protocol Manager over the active SSH connection.
 * Uses `scp -t` (sink) and `scp -f` (source) over SSH exec channels (with transparent
 * raw-stream `cat` fallback for stripped embedded boards lacking the `scp` binary),
 * plus POSIX/BusyBox-compatible remote filesystem management.
 */
export class ScpManager extends EventEmitter {
  private getClient(sessionId: string): Client {
    const client = sshManager.getClient(sessionId);
    if (!client) throw new Error('SSH/SCP 会话未连接');
    return client;
  }

  /**
   * Read remote file bytes via SCP source protocol (`scp -f -- <path>`).
   */
  private scpFetchBuffer(
    client: Client,
    remotePath: string,
    maxBytes: number,
    onProgress?: (received: number, total: number) => void
  ): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      client.exec(`scp -f -- ${shellEscape(remotePath)}`, (err, stream) => {
        if (err) return reject(err);

        let state: 'header' | 'body' | 'done' = 'header';
        let headerBuf = Buffer.alloc(0);
        let expectedSize = 0;
        let received = 0;
        const chunks: Buffer[] = [];
        let stderr = '';
        let settled = false;

        const fail = (e: Error) => {
          if (settled) return;
          settled = true;
          try {
            stream.close();
          } catch {
            // ignore
          }
          reject(e);
        };

        const succeed = () => {
          if (settled) return;
          settled = true;
          resolve(Buffer.concat(chunks));
        };

        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf-8');
        });

        stream.on('data', (chunk: Buffer) => {
          if (settled) return;
          let buf = chunk;

          while (buf.length > 0 && !settled) {
            if (state === 'header') {
              // Check SCP error code (1 = warning, 2 = fatal)
              if (headerBuf.length === 0 && (buf[0] === 1 || buf[0] === 2)) {
                const msg = buf.slice(1).toString('utf-8').trim();
                return fail(new Error(msg || 'SCP 读取失败'));
              }
              headerBuf = Buffer.concat([headerBuf, buf]);
              const nlIdx = headerBuf.indexOf(0x0a);
              if (nlIdx === -1) return;

              const line = headerBuf.slice(0, nlIdx).toString('utf-8').trim();
              buf = headerBuf.slice(nlIdx + 1);
              headerBuf = Buffer.alloc(0);

              // Expect "C0644 <size> <filename>"
              const m = line.match(/^C[0-7]{4}\s+(\d+)\s+/);
              if (!m) {
                return fail(new Error(`SCP 响应头异常: ${line}`));
              }
              expectedSize = parseInt(m[1], 10) || 0;
              if (maxBytes > 0 && expectedSize > maxBytes) {
                return fail(new Error(`文件大于 ${Math.round(maxBytes / 1024 / 1024)}MB，请下载到本地查看`));
              }
              state = 'body';
              // Ack header -> server starts sending file bytes
              stream.write(Buffer.from([0]));
              if (expectedSize === 0) {
                // Consume trailing 0 byte if already buffered
                if (buf.length > 0 && buf[0] === 0) {
                  buf = buf.slice(1);
                  state = 'done';
                  stream.write(Buffer.from([0]));
                  stream.end();
                  return succeed();
                }
              }
            } else if (state === 'body') {
              const remaining = expectedSize - received;
              if (remaining > 0) {
                const take = Math.min(remaining, buf.length);
                chunks.push(buf.slice(0, take));
                received += take;
                buf = buf.slice(take);
                onProgress?.(received, expectedSize);
              }
              if (received >= expectedSize) {
                // Next byte should be trailing \x00 from server
                if (buf.length > 0) {
                  const statusByte = buf[0];
                  buf = buf.slice(1);
                  if (statusByte !== 0) {
                    return fail(new Error('SCP 文件传输校验失败'));
                  }
                  state = 'done';
                  stream.write(Buffer.from([0]));
                  stream.end();
                  return succeed();
                }
              }
            } else {
              return;
            }
          }
        });

        stream.on('close', (code: number) => {
          if (settled) return;
          if (state === 'body' && received >= expectedSize) {
            succeed();
          } else {
            fail(new Error(stderr.trim() || `SCP 通道异常关闭 (code ${code ?? 'unknown'})`));
          }
        });

        stream.on('error', (e: Error) => fail(e));

        // Initial ready signal to start `scp -f`
        stream.write(Buffer.from([0]));
      });
    });
  }

  /**
   * Write buffer/file via SCP sink protocol (`scp -t -- <remotePath>`).
   */
  private scpPushSource(
    client: Client,
    remotePath: string,
    totalSize: number,
    modeOctal: string,
    sourceFactory: () => NodeJS.ReadableStream | Buffer,
    onProgress?: (sent: number, total: number) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const baseName = path.posix.basename(remotePath);
      client.exec(`scp -t -- ${shellEscape(remotePath)}`, (err, stream) => {
        if (err) return reject(err);

        let step: 'init' | 'header' | 'body' | 'done' = 'init';
        let stderr = '';
        let settled = false;

        const fail = (e: Error) => {
          if (settled) return;
          settled = true;
          try {
            stream.close();
          } catch {
            // ignore
          }
          reject(e);
        };

        const succeed = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf-8');
        });

        stream.on('data', (chunk: Buffer) => {
          if (settled || !chunk.length) return;
          const code = chunk[0];
          if (code !== 0) {
            const msg = chunk.slice(1).toString('utf-8').trim();
            return fail(new Error(msg || stderr.trim() || `SCP 写入被拒绝 (status ${code})`));
          }

          if (step === 'init') {
            step = 'header';
            stream.write(`C${modeOctal} ${totalSize} ${baseName}\n`);
          } else if (step === 'header') {
            step = 'body';
            const src = sourceFactory();
            if (Buffer.isBuffer(src)) {
              stream.write(src);
              onProgress?.(src.length, totalSize);
              stream.write(Buffer.from([0]));
            } else {
              let sent = 0;
              src.on('data', (part: Buffer) => {
                sent += part.length;
                onProgress?.(sent, totalSize);
                if (!stream.write(part)) {
                  src.pause();
                  stream.once('drain', () => src.resume());
                }
              });
              src.on('end', () => {
                stream.write(Buffer.from([0]));
              });
              src.on('error', (e: Error) => fail(e));
            }
          } else if (step === 'body') {
            step = 'done';
            stream.end();
            succeed();
          }
        });

        stream.on('close', (code: number) => {
          if (settled) return;
          if (step === 'done') succeed();
          else fail(new Error(stderr.trim() || `SCP 上传中断 (code ${code ?? 'unknown'})`));
        });

        stream.on('error', (e: Error) => fail(e));
      });
    });
  }

  /**
   * Fallback raw SSH exec `cat` read when target embedded board doesn't ship `scp`.
   */
  private catFetchBuffer(client: Client, remotePath: string, maxBytes: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      client.exec(`cat -- ${shellEscape(remotePath)}`, (err, stream) => {
        if (err) return reject(err);
        const chunks: Buffer[] = [];
        let total = 0;
        let stderr = '';
        stream.on('data', (d: Buffer) => {
          total += d.length;
          if (maxBytes > 0 && total > maxBytes) {
            stream.close();
            reject(new Error(`文件大于 ${Math.round(maxBytes / 1024 / 1024)}MB，请下载到本地查看`));
            return;
          }
          chunks.push(d);
        });
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf-8');
        });
        stream.on('close', (code: number) => {
          if (code && code !== 0 && !chunks.length) {
            reject(new Error(stderr.trim() || `读取文件失败 (code ${code})`));
          } else {
            resolve(Buffer.concat(chunks));
          }
        });
      });
    });
  }

  private catPushBuffer(client: Client, remotePath: string, buf: Buffer): Promise<void> {
    return new Promise((resolve, reject) => {
      client.exec(`cat > ${shellEscape(remotePath)}`, (err, stream) => {
        if (err) return reject(err);
        let stderr = '';
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf-8');
        });
        stream.on('close', (code: number) => {
          if (code && code !== 0) reject(new Error(stderr.trim() || `写入文件失败 (code ${code})`));
          else resolve();
        });
        stream.end(buf);
      });
    });
  }

  async listDir(sessionId: string, dirPath: string): Promise<SftpEntry[]> {
    const target = dirPath || '/';
    // Portable GNU + BusyBox listing: also test if symlink points to a directory
    const cmd = [
      `cd ${shellEscape(target)} 2>&1 || exit 1`,
      'LC_ALL=C ls -la 2>/dev/null',
      'echo "===DIRS==="',
      'for f in * .*; do [ "$f" = "." ] || [ "$f" = ".." ] || { [ -d "$f" ] && printf "%s\\n" "$f"; }; done 2>/dev/null'
    ].join('; ');

    const out = await sshManager.execCommand(sessionId, cmd, 10000);
    const [lsPart, dirsPart = ''] = out.split('===DIRS===');
    if (/no such file|not a directory|permission denied|can't cd/i.test(lsPart.split('\n')[0] || '')) {
      throw new Error(lsPart.split('\n')[0].trim());
    }

    const dirSet = new Set(
      dirsPart
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
    );

    const entries: SftpEntry[] = [];
    for (const rawLine of lsPart.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('total ')) continue;
      // Match standard POSIX/BusyBox ls -la line:
      // drwxr-xr-x 2 root root 4096 Dec 15 10:00 config
      // lrwxrwxrwx 1 root root 7 Dec 14 08:00 lib -> usr/lib
      const m = line.match(
        /^([ldrwxstSTbcps-]{10})\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+([A-Za-z]{3}\s+\d+\s+[\d:]+|\d{4}-\d{2}-\d{2}\s+[\d:.]+(?:\s+[+-]\d{4})?)\s+(.+)$/
      );
      if (!m) continue;
      const perm = m[1];
      const size = parseInt(m[2], 10) || 0;
      const rawName = m[4];

      let name = rawName;
      let symlink: string | undefined;
      if (perm[0] === 'l' && rawName.includes(' -> ')) {
        const idx = rawName.indexOf(' -> ');
        name = rawName.slice(0, idx);
        symlink = rawName.slice(idx + 4);
      }

      if (name === '.' || name === '..') continue;
      const isDir = perm[0] === 'd' || (perm[0] === 'l' && dirSet.has(name));

      entries.push({
        name,
        path: posixJoin(target, name),
        type: isDir ? 'dir' : 'file',
        size,
        perm,
        mode: permStringToMode(perm),
        mtime: Date.now(),
        symlink
      });
    }

    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return entries;
  }

  async readFile(
    sessionId: string,
    filePath: string,
    encoding = 'UTF-8'
  ): Promise<{ content: string; size: number; eol: 'LF' | 'CRLF' }> {
    const client = this.getClient(sessionId);
    let buf: Buffer;
    try {
      buf = await this.scpFetchBuffer(client, filePath, 5 * 1024 * 1024);
    } catch (err: any) {
      if (/not found|command not found|code 127/i.test(String(err?.message || ''))) {
        buf = await this.catFetchBuffer(client, filePath, 5 * 1024 * 1024);
      } else {
        throw err;
      }
    }

    const encKey = encoding.toLowerCase().replace(/[^a-z0-9]/g, '');
    const content =
      encKey === 'gbk' || encKey === 'gb2312'
        ? iconv.decode(buf, 'gbk')
        : encKey === 'utf16' || encKey === 'utf16le'
          ? iconv.decode(buf, 'utf16le')
          : buf.toString('utf-8');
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
    const client = this.getClient(sessionId);
    const normalized = eol === 'CRLF' ? content.replace(/\r?\n/g, '\r\n') : content.replace(/\r\n/g, '\n');
    const encKey = encoding.toLowerCase().replace(/[^a-z0-9]/g, '');
    const buf =
      encKey === 'gbk' || encKey === 'gb2312'
        ? iconv.encode(normalized, 'gbk')
        : encKey === 'utf16' || encKey === 'utf16le'
          ? iconv.encode(normalized, 'utf16le')
          : Buffer.from(normalized, 'utf-8');

    try {
      await this.scpPushSource(client, filePath, buf.length, '0644', () => buf);
    } catch (err: any) {
      if (/not found|command not found|code 127/i.test(String(err?.message || ''))) {
        await this.catPushBuffer(client, filePath, buf);
      } else {
        throw err;
      }
    }
    return { size: buf.length };
  }

  async mkdir(sessionId: string, dirPath: string): Promise<void> {
    await sshManager.execCommand(sessionId, `mkdir -p -- ${shellEscape(dirPath)}`);
  }

  async createFile(sessionId: string, filePath: string): Promise<void> {
    await sshManager.execCommand(sessionId, `touch -- ${shellEscape(filePath)}`);
  }

  async rename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    await sshManager.execCommand(sessionId, `mv -- ${shellEscape(oldPath)} ${shellEscape(newPath)}`);
  }

  async chmod(sessionId: string, targetPath: string, octalMode: string): Promise<void> {
    const clean = octalMode.replace(/[^0-7]/g, '').slice(-4) || '644';
    await sshManager.execCommand(sessionId, `chmod ${clean} -- ${shellEscape(targetPath)}`);
  }

  async deleteEntry(sessionId: string, targetPath: string, isDir: boolean): Promise<void> {
    await sshManager.execCommand(sessionId, `rm ${isDir ? '-rf' : '-f'} -- ${shellEscape(targetPath)}`);
  }

  async uploadFile(
    sessionId: string,
    localPath: string,
    remoteDir: string
  ): Promise<{ remotePath: string; size: number }> {
    const client = this.getClient(sessionId);
    const stat = fs.statSync(localPath);
    const name = path.basename(localPath);
    const remotePath = posixJoin(remoteDir, name);
    const transferId = `scp-up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let lastPct = 0;
    let lastEmitAt = 0;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name,
      dir: 'upload',
      protocol: 'scp',
      size: stat.size,
      progress: 0,
      status: '上传中'
    });

    try {
      await this.scpPushSource(
        client,
        remotePath,
        stat.size,
        '0644',
        () => fs.createReadStream(localPath),
        (sent, total) => {
          const pct = total > 0 ? Math.min(99, Math.round((sent / total) * 100)) : 100;
          const now = Date.now();
          if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
            lastPct = pct;
            lastEmitAt = now;
            this.emit('transfer', {
              id: transferId,
              sessionId,
              name,
              dir: 'upload',
              protocol: 'scp',
              size: stat.size,
              progress: pct,
              status: '上传中'
            });
          }
        }
      );

      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'upload',
        protocol: 'scp',
        size: stat.size,
        progress: 100,
        status: '已完成'
      });
      return { remotePath, size: stat.size };
    } catch (err: any) {
      if (/not found|command not found|code 127/i.test(String(err?.message || ''))) {
        try {
          const buf = fs.readFileSync(localPath);
          await this.catPushBuffer(client, remotePath, buf);
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'upload',
            protocol: 'scp',
            size: stat.size,
            progress: 100,
            status: '已完成'
          });
          return { remotePath, size: stat.size };
        } catch (catErr) {
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'upload',
            protocol: 'scp',
            size: stat.size,
            progress: lastPct,
            status: '失败'
          });
          throw catErr;
        }
      }
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'upload',
        protocol: 'scp',
        size: stat.size,
        progress: lastPct,
        status: '失败'
      });
      throw err;
    }
  }

  async downloadFile(
    sessionId: string,
    remotePath: string,
    localPath: string
  ): Promise<{ size: number }> {
    const client = this.getClient(sessionId);
    const name = path.posix.basename(remotePath);
    const transferId = `scp-dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let lastPct = 0;
    let lastEmitAt = 0;
    let lastSize = 0;

    this.emit('transfer', {
      id: transferId,
      sessionId,
      name,
      dir: 'download',
      protocol: 'scp',
      size: 0,
      progress: 0,
      status: '下载中'
    });

    try {
      const buf = await this.scpFetchBuffer(client, remotePath, 0, (received, total) => {
        lastSize = total || received;
        const pct = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 50;
        const now = Date.now();
        if (pct !== lastPct && (now - lastEmitAt >= 120 || lastEmitAt === 0)) {
          lastPct = pct;
          lastEmitAt = now;
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'download',
            protocol: 'scp',
            size: lastSize,
            progress: pct,
            status: '下载中'
          });
        }
      });
      fs.writeFileSync(localPath, buf);
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'download',
        protocol: 'scp',
        size: buf.length,
        progress: 100,
        status: '已完成'
      });
      return { size: buf.length };
    } catch (err: any) {
      if (/not found|command not found|code 127/i.test(String(err?.message || ''))) {
        try {
          const buf = await this.catFetchBuffer(client, remotePath, 0);
          fs.writeFileSync(localPath, buf);
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'download',
            protocol: 'scp',
            size: buf.length,
            progress: 100,
            status: '已完成'
          });
          return { size: buf.length };
        } catch (catErr) {
          this.emit('transfer', {
            id: transferId,
            sessionId,
            name,
            dir: 'download',
            protocol: 'scp',
            size: lastSize,
            progress: lastPct,
            status: '失败'
          });
          throw catErr;
        }
      }
      this.emit('transfer', {
        id: transferId,
        sessionId,
        name,
        dir: 'download',
        protocol: 'scp',
        size: lastSize,
        progress: lastPct,
        status: '失败'
      });
      throw err;
    }
  }
}

export const scpManager = new ScpManager();
