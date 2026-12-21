import { ChildProcessWithoutNullStreams, execFile, spawn } from 'child_process';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';

export interface SerialPortInfo {
  path: string;
  friendlyName: string;
}

export interface SerialConnectOptions {
  sessionId: string;
  name: string;
  serialPort: string;
  baudRate: number;
  dataBits: 5 | 6 | 7 | 8;
  stopBits: '1' | '1.5' | '2';
  parity: 'none' | 'odd' | 'even' | 'mark' | 'space';
  flowControl: 'none' | 'rtscts' | 'xonxoff' | 'both';
}

interface SerialSessionState {
  id: string;
  opts: SerialConnectOptions;
  proc: ChildProcessWithoutNullStreams;
  connected: boolean;
  closingManually?: boolean;
  recentOutput: string;
}

function stripAnsi(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\))/g, '');
}

function mapParity(p: SerialConnectOptions['parity']): string {
  switch (p) {
    case 'odd':
      return 'Odd';
    case 'even':
      return 'Even';
    case 'mark':
      return 'Mark';
    case 'space':
      return 'Space';
    default:
      return 'None';
  }
}

function mapStopBits(s: SerialConnectOptions['stopBits']): string {
  switch (s) {
    case '1.5':
      return 'OnePointFive';
    case '2':
      return 'Two';
    default:
      return 'One';
  }
}

function mapHandshake(f: SerialConnectOptions['flowControl']): string {
  switch (f) {
    case 'rtscts':
      return 'RequestToSend';
    case 'xonxoff':
      return 'XOnXOff';
    case 'both':
      return 'RequestToSendXOnXOff';
    default:
      return 'None';
  }
}

function resolveDarwinBridgePath(): string {
  const candidates: string[] = [];
  if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'bin', 'serial-bridge-darwin'));
  }
  candidates.push(path.resolve(__dirname, '../build/bin/serial-bridge-darwin'));
  candidates.push(path.resolve(process.cwd(), 'build/bin/serial-bridge-darwin'));

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return candidates[0];
}

function darwinPortSortRank(portPath: string): number {
  const lower = portPath.toLowerCase();
  if (
    lower.includes('usbserial') ||
    lower.includes('usbmodem') ||
    lower.includes('wchusbserial') ||
    lower.includes('slab_usbtouart') ||
    lower.includes('pl2303') ||
    lower.includes('ch34') ||
    lower.includes('cp210') ||
    lower.includes('ftdi')
  ) {
    return 0;
  }
  if (
    lower.includes('bluetooth') ||
    lower.includes('debug-console') ||
    lower.includes('wlan-debug') ||
    lower.includes('blth')
  ) {
    return 2;
  }
  return 1;
}

function sortDarwinPorts(items: SerialPortInfo[]): SerialPortInfo[] {
  return items.sort((a, b) => {
    const ra = darwinPortSortRank(a.path);
    const rb = darwinPortSortRank(b.path);
    if (ra !== rb) return ra - rb;
    return a.path.localeCompare(b.path);
  });
}

function fallbackListDarwinDevPorts(): SerialPortInfo[] {
  try {
    const entries = fs
      .readdirSync('/dev')
      .filter((name) => name.startsWith('cu.'))
      .map((name) => {
        const fullPath = `/dev/${name}`;
        return { path: fullPath, friendlyName: `${name.slice(3)} (${fullPath})` };
      });
    return sortDarwinPorts(entries);
  } catch {
    return [];
  }
}

/**
 * Zero-native-Node-addon Cross-Platform Serial Port Manager:
 * - Windows: .NET System.IO.Ports.SerialPort via PowerShell overlapped-I/O bridge
 * - macOS: Native arm64 IOKit/termios/IOSSIOSPEED CLI bridge (supports arbitrary baud rates including 1500000)
 */
export class SerialManager extends EventEmitter {
  private sessions = new Map<string, SerialSessionState>();

  async listPorts(): Promise<SerialPortInfo[]> {
    if (process.platform === 'darwin') {
      return this.listPortsDarwin();
    }
    if (process.platform === 'win32') {
      return this.listPortsWin32();
    }
    return [];
  }

  private async listPortsDarwin(): Promise<SerialPortInfo[]> {
    const bridgePath = resolveDarwinBridgePath();
    if (!fs.existsSync(bridgePath)) {
      return fallbackListDarwinDevPorts();
    }
    return await new Promise<SerialPortInfo[]>((resolve) => {
      execFile(bridgePath, ['--list'], { timeout: 6000 }, (err, stdout) => {
        if (err && !stdout) {
          resolve(fallbackListDarwinDevPorts());
          return;
        }
        const items: SerialPortInfo[] = [];
        const seen = new Set<string>();
        for (const rawLine of String(stdout || '').split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || !line.includes('|||')) continue;
          const [p, fn] = line.split('|||');
          const cleanPath = (p || '').trim();
          if (!cleanPath || seen.has(cleanPath)) continue;
          seen.add(cleanPath);
          items.push({ path: cleanPath, friendlyName: (fn || cleanPath).trim() });
        }
        if (items.length === 0) {
          resolve(fallbackListDarwinDevPorts());
          return;
        }
        resolve(sortDarwinPorts(items));
      });
    });
  }

  private async listPortsWin32(): Promise<SerialPortInfo[]> {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$names = @([System.IO.Ports.SerialPort]::GetPortNames())
$map = @{}
Get-CimInstance Win32_PnPEntity -Filter "Name LIKE '%(COM%)'" | ForEach-Object {
  if ($_.Name -match '\\((COM\\d+)\\)') {
    $map[$matches[1]] = $_.Name
  }
}
$all = @($names + @($map.Keys)) | Where-Object { $_ } | Sort-Object -Unique
foreach ($p in $all) {
  $fn = if ($map.ContainsKey($p)) { $map[$p] } else { $p }
  Write-Output "$p|||$fn"
}
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    return await new Promise<SerialPortInfo[]>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { timeout: 8000, windowsHide: true },
        (err, stdout) => {
          if (err && !stdout) {
            resolve([]);
            return;
          }
          const items: SerialPortInfo[] = [];
          for (const rawLine of String(stdout || '').split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || !line.includes('|||')) continue;
            const [p, fn] = line.split('|||');
            if (p) items.push({ path: p.trim(), friendlyName: (fn || p).trim() });
          }
          items.sort((a, b) => {
            const na = parseInt(a.path.replace(/\D/g, ''), 10) || 0;
            const nb = parseInt(b.path.replace(/\D/g, ''), 10) || 0;
            return na - nb;
          });
          resolve(items);
        }
      );
    });
  }

  async connect(opts: SerialConnectOptions): Promise<{
    sessionId: string;
    serialPort: string;
    baudRate: number;
  }> {
    this.disconnect(opts.sessionId);

    const baud = Math.max(300, Math.min(12000000, Number(opts.baudRate) || 115200));
    const dataBits = ([5, 6, 7, 8].includes(Number(opts.dataBits)) ? Number(opts.dataBits) : 8) as 5 | 6 | 7 | 8;

    let normalizedPort = '';
    let proc: ChildProcessWithoutNullStreams;

    if (process.platform === 'darwin') {
      const raw = (opts.serialPort || '').trim();
      if (!raw) {
        throw new Error('请选择或输入串口设备路径（示例：/dev/cu.usbserial-xxx）');
      }
      normalizedPort = raw.startsWith('/dev/') ? raw : `/dev/${raw.replace(/^\/+/, '')}`;
      if (!/^\/dev\/(cu|tty)\.[A-Za-z0-9._-]+$/.test(normalizedPort)) {
        throw new Error(`无效的 macOS 串口设备路径：${opts.serialPort}（示例：/dev/cu.usbserial-212240）`);
      }

      const bridgePath = resolveDarwinBridgePath();
      if (!fs.existsSync(bridgePath)) {
        throw new Error(`缺少 macOS 串口桥接程序：${bridgePath}`);
      }

      proc = spawn(
        bridgePath,
        [
          '--open',
          normalizedPort,
          String(baud),
          String(dataBits),
          opts.parity || 'none',
          opts.stopBits || '1',
          opts.flowControl || 'none'
        ],
        {
          stdio: ['pipe', 'pipe', 'pipe']
        }
      );
    } else if (process.platform === 'win32') {
      const com = (opts.serialPort || '').trim().toUpperCase();
      if (!/^COM\d{1,3}$/.test(com)) {
        throw new Error(`无效的串口号：${opts.serialPort}（示例：COM3）`);
      }
      normalizedPort = com;

      const parity = mapParity(opts.parity);
      const stopBits = mapStopBits(opts.stopBits);
      const handshake = mapHandshake(opts.flowControl);

      // Pure .NET overlapped-I/O bidirectional raw stream bridge (no csc.exe temp DLL needed)
      const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$port = $null
try {
  $port = New-Object System.IO.Ports.SerialPort '${com}', ${baud}, ([System.IO.Ports.Parity]::${parity}), ${dataBits}, ([System.IO.Ports.StopBits]::${stopBits})
  $port.Handshake = [System.IO.Ports.Handshake]::${handshake}
  $port.DtrEnable = $true
  $port.RtsEnable = (${handshake === 'RequestToSend' || handshake === 'RequestToSendXOnXOff' ? '$false' : '$true'})
  $port.ReadBufferSize = 65536
  $port.WriteBufferSize = 65536
  $port.Open()
  [Console]::Error.WriteLine('__SERIAL_READY__')
  [Console]::Error.Flush()

  $stdout = [Console]::OpenStandardOutput()
  $stdin = [Console]::OpenStandardInput()
  $base = $port.BaseStream

  $rxTask = $base.CopyToAsync($stdout, 1024)
  $txTask = $stdin.CopyToAsync($base, 1024)
  [System.Threading.Tasks.Task]::WaitAny(@($rxTask, $txTask)) | Out-Null
} catch {
  [Console]::Error.WriteLine('__SERIAL_ERR__:' + $_.Exception.Message)
  [Console]::Error.Flush()
  exit 1
} finally {
  if ($port -ne $null) {
    try { if ($port.IsOpen) { $port.Close() } } catch {}
    try { $port.Dispose() } catch {}
  }
}
`;
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');

      proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true
        }
      );
    } else {
      throw new Error(`当前平台 (${process.platform}) 暂不支持串口调试`);
    }

    const state: SerialSessionState = {
      id: opts.sessionId,
      opts: { ...opts, serialPort: normalizedPort, baudRate: baud, dataBits },
      proc,
      connected: false,
      recentOutput: ''
    };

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
        reject(new Error(`打开串口 ${normalizedPort} 超时，请检查端口是否存在或被其他程序占用`));
      }, 10000);

      proc.stderr.on('data', (chunk: Buffer) => {
        errBuf += chunk.toString('utf-8');
        if (!settled && errBuf.includes('__SERIAL_READY__')) {
          settled = true;
          clearTimeout(timer);
          state.connected = true;
          resolve();
        } else if (!settled && errBuf.includes('__SERIAL_ERR__:')) {
          settled = true;
          clearTimeout(timer);
          const msg = errBuf.split('__SERIAL_ERR__:').pop()?.trim() || `无法打开串口 ${normalizedPort}`;
          reject(new Error(msg));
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
          const cleanErr = errBuf.replace(/__SERIAL_ERR__:/g, '').trim();
          reject(new Error(cleanErr || `打开串口 ${normalizedPort} 失败 (code ${code})`));
        }
      });
    });

    this.sessions.set(opts.sessionId, state);

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      state.recentOutput = (state.recentOutput + stripAnsi(text)).slice(-4000);
      this.emit('data', { sessionId: opts.sessionId, data: text });
    });

    proc.on('exit', () => {
      if (state.connected && !state.closingManually) {
        state.connected = false;
        this.sessions.delete(opts.sessionId);
        this.emit('closed', { sessionId: opts.sessionId, reason: `串口 ${normalizedPort} 连接已断开` });
      }
    });

    // Emit initial friendly banner so user sees port is open immediately
    const parityLetter =
      opts.parity === 'odd'
        ? 'O'
        : opts.parity === 'even'
          ? 'E'
          : opts.parity === 'mark'
            ? 'M'
            : opts.parity === 'space'
              ? 'S'
              : 'N';
    const banner = `\x1b[1;32m[Serial 已连接]\x1b[0m \x1b[1;36m${normalizedPort}\x1b[0m · \x1b[1;33m${baud} bps\x1b[0m · ${dataBits}-${parityLetter}-${opts.stopBits}\r\n`;
    setTimeout(() => {
      this.emit('data', { sessionId: opts.sessionId, data: banner });
    }, 80);

    return {
      sessionId: opts.sessionId,
      serialPort: normalizedPort,
      baudRate: baud
    };
  }

  write(sessionId: string, data: string): void {
    const state = this.sessions.get(sessionId);
    if (!state?.connected || !state.proc.stdin.writable) return;
    state.proc.stdin.write(Buffer.from(data, 'utf-8'));
  }

  disconnect(sessionId: string): void {
    const state = this.sessions.get(sessionId);
    if (!state) return;
    state.closingManually = true;
    state.connected = false;
    this.sessions.delete(sessionId);
    try {
      state.proc.stdin.end();
    } catch {
      // ignore
    }
    setTimeout(() => {
      try {
        if (!state.proc.killed) state.proc.kill();
      } catch {
        // ignore
      }
    }, 120);
  }

  disconnectAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.disconnect(id);
    }
  }

  hasSession(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  getContext(sessionId: string): {
    cwd: string;
    os: string;
    recentOutput: string;
    user: string;
  } {
    const st = this.sessions.get(sessionId);
    if (!st) {
      return { cwd: '~', os: 'Linux (Serial)', recentOutput: '', user: 'serial' };
    }
    return {
      cwd: '~',
      os: `Linux Serial (${st.opts.serialPort} @ ${st.opts.baudRate} bps)`,
      recentOutput: st.recentOutput,
      user: 'serial'
    };
  }
}

export const serialManager = new SerialManager();
