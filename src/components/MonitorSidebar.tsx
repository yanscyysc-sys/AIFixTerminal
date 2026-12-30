import React from 'react';
import { ActiveSession, TelemetrySnapshot } from '../types';
import { Activity, Copy, Cpu, Globe, HardDrive, List, MemoryStick, Monitor, Network, Terminal, X } from 'lucide-react';

interface Props {
  session: ActiveSession | null;
  telemetry: TelemetrySnapshot | null;
  cpuHistory: number[];
  netDownHistory: number[];
  onClose: () => void;
  onOpenProcessModal: () => void;
  onCopyIp: (ip: string) => void;
}

function fmtBytes(b: number): string {
  if (b >= 1024 ** 4) return `${(b / 1024 ** 4).toFixed(1)} T`;
  if (b >= 1024 ** 3) return `${(b / 1024 ** 3).toFixed(1)}G`;
  if (b >= 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)}M`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)}K`;
  return `${b} B`;
}

function fmtSpeed(bps: number): string {
  if (bps >= 1024 ** 2) return `${(bps / 1024 ** 2).toFixed(1)}MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)}KB/s`;
  return `${bps} B/s`;
}

function buildSparkPoints(arr: number[], maxVal: number, width = 136, height = 22): string {
  if (!arr.length) return `0,${height} ${width},${height}`;
  const step = arr.length > 1 ? width / (arr.length - 1) : width;
  return arr
    .map((v, i) => {
      const ratio = Math.min(1, Math.max(0, v / (maxVal || 1)));
      const y = height - ratio * (height - 3) - 1;
      return `${(i * step).toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const MonitorSidebar: React.FC<Props> = ({
  session,
  telemetry,
  cpuHistory,
  netDownHistory,
  onClose,
  onOpenProcessModal,
  onCopyIp
}) => {
  const memTotal = telemetry?.memTotalBytes || 1;
  const usedPct = telemetry ? Math.min(100, Math.max(0, (telemetry.memUsedBytes / memTotal) * 100)) : 0;
  const cachePct = telemetry
    ? Math.min(100 - usedPct, Math.max(0, (telemetry.memCacheBytes / memTotal) * 100))
    : 0;
  const totalDiskBytes = telemetry?.disks.reduce((a, d) => a + d.totalBytes, 0) || 0;
  const usedDiskBytes = telemetry?.disks.reduce((a, d) => a + (d.totalBytes - d.availBytes), 0) || 0;
  const maxNet = Math.max(1024 * 100, ...netDownHistory);

  return (
    <aside className="w-64 xl:w-72 shrink-0 bg-[#141518] border-l border-[#26282e] flex flex-col min-h-0 overflow-hidden">
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#eceef1] tracking-tight">
          <Activity className="w-3.5 h-3.5 text-[#22c55e]" />
          <span>实时资源监控</span>
        </div>
        <button
          onClick={onClose}
          title="收起监控栏"
          className="w-6 h-6 rounded hover:bg-[#22242a] text-[#7a808c] hover:text-[#eceef1] flex items-center justify-center transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!session || !session.connected ? (
        <div className="flex-1 flex items-center justify-center p-5 text-xs text-[#636873] text-center leading-relaxed">
          连接服务器后自动采集实时 CPU、内存、网络、磁盘与进程状态
        </div>
      ) : session.connectionType === 'serial' ? (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2 text-xs">
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1]">
                <Cpu className="w-3.5 h-3.5 text-[#c084fc]" />
                <span>串口调试参数</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 text-[#4ade80] text-[10px] font-medium">已连接</span>
            </div>
            <div className="space-y-1.5 text-[11px] font-mono">
              <div className="flex justify-between py-1 border-b border-[#26282e]/60">
                <span className="font-sans text-[#7a808c]">端口号</span>
                <span className="text-[#eceef1] font-semibold">{session.serialConfig?.serialPort || session.host}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#26282e]/60">
                <span className="font-sans text-[#7a808c]">波特率</span>
                <span className="text-[#fbbf24]">{session.serialConfig?.baudRate || session.port} bps</span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#26282e]/60">
                <span className="font-sans text-[#7a808c]">数据位 / 停止位</span>
                <span className="text-[#d4d7de]">
                  {session.serialConfig?.dataBits || 8} / {session.serialConfig?.stopBits || '1'}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-[#26282e]/60">
                <span className="font-sans text-[#7a808c]">奇偶校验</span>
                <span className="text-[#d4d7de] uppercase">{session.serialConfig?.parity || 'none'}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="font-sans text-[#7a808c]">流控制</span>
                <span className="text-[#d4d7de] uppercase">{session.serialConfig?.flowControl || 'none'}</span>
              </div>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-[#121317] border border-[#26282e] text-[11px] text-[#7a808c] leading-relaxed">
            串口终端同样支持：中文自然语言内联 AI、全窗口搜索高亮（Ctrl+Shift+F）、保存串口调试日志及快捷命令发送。
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2 space-y-2 text-xs tabular-nums">
          {session.connectionType === 'local' && (
            <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 font-medium text-[#eceef1] shrink-0">
                  <Terminal className="w-3.5 h-3.5 text-[#86efac]" />
                  <span>本机终端</span>
                </div>
                <span className="px-1.5 py-0.5 rounded bg-[#22c55e]/15 text-[#4ade80] text-[10px] font-medium">LOCAL</span>
              </div>
              <div className="flex justify-between gap-2 text-[11px] font-mono">
                <span className="font-sans text-[#7a808c] shrink-0">Shell</span>
                <span className="text-[#eceef1] truncate" title={session.localConfig?.shell || ''}>
                  {(session.localConfig?.shell || '').split(/[\\/]/).pop() || '默认'}
                  {session.localConfig?.shellKind ? ` (${session.localConfig.shellKind})` : ''}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-[11px] font-mono">
                <span className="font-sans text-[#7a808c] shrink-0">目录</span>
                <span className="text-[#d4d7de] truncate" title={session.cwd}>
                  {session.cwd}
                </span>
              </div>
            </div>
          )}
          {/* Card 1: 系统 */}
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1] shrink-0">
                <Monitor className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>系统</span>
              </div>
              <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#101114] border border-[#26282e] font-mono text-[11px] text-[#d4d7de] min-w-0">
                <span className="truncate">{session.connectionType === 'local' ? '本机' : session.host}</span>
                <button
                  onClick={() => onCopyIp(session.host)}
                  title="复制 IP"
                  style={session.connectionType === 'local' ? { display: 'none' } : undefined}
                  className="text-[#7a808c] hover:text-[#eceef1] ml-1 shrink-0"
                >
                  <Copy className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded bg-[#101114] border border-[#26282e] text-[#d4d7de] text-[11px] shrink-0">
                {telemetry?.osName || session.osName}
              </span>
              <span
                className="px-2 py-0.5 rounded bg-[#101114] border border-[#26282e] text-[#9a9fa8] text-[11px] truncate flex-1"
                title={telemetry?.osDetail || session.osDetail}
              >
                {telemetry?.osDetail || session.osDetail}
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] pt-0.5">
              <span className="text-[#7a808c]">
                时区 <span className="text-[#d4d7de] font-mono">{telemetry?.timezone || session.timezone}</span>
              </span>
              <span className="text-[#7a808c]">
                运行 <span className="text-[#4ade80] font-mono font-medium">{telemetry?.uptimeText || '--'}</span>
              </span>
            </div>
          </div>

          {/* Card 2: CPU 多核 */}
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1] shrink-0">
                <Cpu className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>CPU</span>
              </div>
              <svg viewBox="0 0 136 22" className="w-36 h-6 overflow-visible">
                <line x1="0" y1="6" x2="136" y2="6" stroke="#26282e" strokeWidth="0.6" />
                <line x1="0" y1="14" x2="136" y2="14" stroke="#26282e" strokeWidth="0.6" />
                <line x1="0" y1="21" x2="136" y2="21" stroke="#26282e" strokeWidth="0.8" />
                <polyline
                  fill="none"
                  stroke="#60a5fa"
                  strokeWidth="1.5"
                  points={buildSparkPoints(cpuHistory, 100)}
                />
              </svg>
            </div>

            <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
              {(telemetry?.cpuCores || []).map((val, idx) => {
                const totalTicks = 28;
                const filled = Math.round((Math.min(100, val) / 100) * totalTicks);
                const isHigh = val >= 85;
                return (
                  <div key={idx} className="flex items-center gap-1.5 font-mono text-[11px]">
                    <span className="w-4 text-right text-[#636873] shrink-0">{idx}</span>
                    <div className="flex-1 flex items-center justify-between gap-[1px]">
                      {Array.from({ length: totalTicks }).map((_, t) => {
                        const active = t < filled;
                        const color = active
                          ? isHigh
                            ? 'bg-[#ef4444]'
                            : val >= 55
                              ? 'bg-[#f59e0b]'
                              : 'bg-[#22c55e]'
                          : 'bg-[#2a2d36]';
                        return <span key={t} className={`w-[2px] h-2.5 rounded-[0.5px] ${color}`} />;
                      })}
                    </div>
                    <span className={`w-8 text-right shrink-0 ${isHigh ? 'text-[#f87171] font-semibold' : 'text-[#d4d7de]'}`}>
                      {val >= 100 ? '100' : val.toFixed(1)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card 3: 内存 */}
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1]">
                <MemoryStick className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>内存</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#101114] border border-[#26282e] text-[#d4d7de] font-mono text-[11px]">
                {telemetry ? fmtBytes(telemetry.memTotalBytes) : '--'}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <svg viewBox="0 0 42 42" className="w-11 h-11 shrink-0 -rotate-90">
                <circle cx="21" cy="21" r="15.5" pathLength="100" fill="transparent" stroke="#353842" strokeWidth="5" />
                <circle
                  cx="21"
                  cy="21"
                  r="15.5"
                  pathLength="100"
                  fill="transparent"
                  stroke="#ef4444"
                  strokeWidth="5"
                  strokeDasharray={`${usedPct.toFixed(1)} ${(100 - usedPct).toFixed(1)}`}
                  strokeDashoffset="0"
                />
                <circle
                  cx="21"
                  cy="21"
                  r="15.5"
                  pathLength="100"
                  fill="transparent"
                  stroke="#22c55e"
                  strokeWidth="5"
                  strokeDasharray={`${cachePct.toFixed(1)} ${(100 - cachePct).toFixed(1)}`}
                  strokeDashoffset={`-${usedPct.toFixed(1)}`}
                />
              </svg>
              <div className="grid grid-cols-3 gap-1 flex-1 min-w-0">
                <div className="p-1.5 rounded bg-[#101114] border border-[#26282e]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7a808c]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]" />已用
                  </div>
                  <div className="font-mono text-[11px] font-medium text-[#eceef1] mt-0.5 truncate">
                    {telemetry ? fmtBytes(telemetry.memUsedBytes) : '--'}
                  </div>
                </div>
                <div className="p-1.5 rounded bg-[#101114] border border-[#26282e]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7a808c]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />缓存
                  </div>
                  <div className="font-mono text-[11px] font-medium text-[#eceef1] mt-0.5 truncate">
                    {telemetry ? fmtBytes(telemetry.memCacheBytes) : '--'}
                  </div>
                </div>
                <div className="p-1.5 rounded bg-[#101114] border border-[#26282e]">
                  <div className="flex items-center gap-1 text-[10px] text-[#7a808c]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#636873]" />空闲
                  </div>
                  <div className="font-mono text-[11px] font-medium text-[#eceef1] mt-0.5 truncate">
                    {telemetry ? fmtBytes(telemetry.memFreeBytes) : '--'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 4: 网络 */}
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1] shrink-0">
                <Globe className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>网络</span>
              </div>
              <svg viewBox="0 0 136 22" className="w-36 h-6 overflow-visible">
                <polyline
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="1.5"
                  points={buildSparkPoints(netDownHistory, maxNet)}
                />
              </svg>
            </div>
            <div className="space-y-1 text-[11px]">
              <div className="grid grid-cols-3 text-[#636873] px-1.5">
                <span />
                <span>速度</span>
                <span className="text-right">总流量</span>
              </div>
              <div className="grid grid-cols-3 items-center px-1.5 py-1 rounded bg-[#101114] font-mono">
                <span className="font-sans flex items-center gap-1 text-[#9a9fa8]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e]" />上传
                </span>
                <span className="text-[#eceef1]">{telemetry ? fmtSpeed(telemetry.netUpBps) : '--'}</span>
                <span className="text-right text-[#7a808c]">
                  {telemetry ? fmtBytes(telemetry.netTxTotalBytes) : '--'}
                </span>
              </div>
              <div className="grid grid-cols-3 items-center px-1.5 py-1 rounded bg-[#101114] font-mono">
                <span className="font-sans flex items-center gap-1 text-[#9a9fa8]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#3b82f6]" />下载
                </span>
                <span className="text-[#eceef1]">{telemetry ? fmtSpeed(telemetry.netDownBps) : '--'}</span>
                <span className="text-right text-[#7a808c]">
                  {telemetry ? fmtBytes(telemetry.netRxTotalBytes) : '--'}
                </span>
              </div>
            </div>
          </div>

          {/* Card 5: 磁盘 */}
          <div className="rounded-lg bg-[#18191d] border border-[#26282e] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1]">
                <HardDrive className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>磁盘</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#101114] border border-[#26282e] text-[#d4d7de] font-mono text-[11px]">
                {telemetry ? `${fmtBytes(usedDiskBytes)} / ${fmtBytes(totalDiskBytes)}` : '--'}
              </span>
            </div>

            <div className="space-y-1.5">
              {(telemetry?.disks || []).slice(0, 3).map((d) => (
                <div key={d.mount} className="p-2 rounded bg-[#101114] border border-[#26282e] space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-medium flex items-center gap-1.5 truncate text-[#eceef1]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] shrink-0" />
                      {d.mount}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#18191d] text-[#9a9fa8] font-mono text-[10px] shrink-0">
                      {d.fsType}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-8 rounded border border-[#26282e] bg-[#18191d] overflow-hidden flex flex-col justify-end shrink-0">
                      <div
                        className={d.usedPct > 80 ? 'w-full bg-[#ef4444]/85' : d.usedPct > 55 ? 'w-full bg-[#f59e0b]/85' : 'w-full bg-[#22c55e]/85'}
                        style={{ height: `${Math.min(100, d.usedPct)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 flex-1 text-[11px]">
                      <div className="px-1.5 py-1 rounded bg-[#18191d] border border-[#26282e]">
                        <div className="text-[10px] text-[#636873]">读/s</div>
                        <div className="font-mono text-[#eceef1] truncate">{fmtBytes(d.readBps)}</div>
                      </div>
                      <div className="px-1.5 py-1 rounded bg-[#18191d] border border-[#26282e]">
                        <div className="text-[10px] text-[#636873]">写/s</div>
                        <div className="font-mono text-[#eceef1] truncate">{fmtBytes(d.writeBps)}</div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {(telemetry?.disks?.length || 0) > 0 && (
              <div className="pt-1.5 border-t border-[#26282e] text-[11px] space-y-1">
                <div className="grid grid-cols-4 text-[#636873]">
                  <span>挂载</span>
                  <span>大小</span>
                  <span>可用</span>
                  <span className="text-right">已用</span>
                </div>
                {telemetry!.disks.map((d) => (
                  <div key={d.mount} className="grid grid-cols-4 items-center font-mono">
                    <span className="truncate text-[#d4d7de]" title={d.mount}>
                      {d.mount}
                    </span>
                    <span className="text-[#9a9fa8]">{fmtBytes(d.totalBytes)}</span>
                    <span className="text-[#7a808c]">{fmtBytes(d.availBytes)}</span>
                    <span className="text-right">
                      <span
                        className={`px-1 py-0.5 rounded text-[10px] ${
                          d.usedPct > 80
                            ? 'bg-[#ef4444]/15 text-[#f87171]'
                            : 'bg-[#22c55e]/12 text-[#4ade80]'
                        }`}
                      >
                        {d.usedPct}%
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 6: 进程管理 */}
          <div
            onClick={onOpenProcessModal}
            className="rounded-lg bg-[#18191d] border border-[#26282e] hover:border-[#3b82f6]/60 p-2.5 space-y-2 cursor-pointer transition-colors"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-[#eceef1]">
                <Network className="w-3.5 h-3.5 text-[#9a9fa8]" />
                <span>进程管理</span>
              </div>
              <span className="flex items-center gap-1 text-[11px] text-[#60a5fa] hover:underline">
                <List className="w-3 h-3" />
                <span>查看全部</span>
              </span>
            </div>
            <div className="grid grid-cols-12 text-[10px] text-[#636873] border-b border-[#26282e] pb-1">
              <span className="col-span-4">CPU</span>
              <span className="col-span-3">MEM</span>
              <span className="col-span-5">CMD</span>
            </div>
            <div className="space-y-2">
              {(telemetry?.topProcesses || []).map((p) => (
                <div key={p.pid} className="grid grid-cols-12 items-center gap-1.5 font-mono text-[11px]">
                  <div className="col-span-4 space-y-1">
                    <div className="text-[#eceef1]">{p.cpu.toFixed(1)}%</div>
                    <div className="w-full h-1 rounded-full bg-[#26282e] overflow-hidden">
                      <div className="h-full bg-[#22c55e]" style={{ width: `${Math.min(100, p.cpu)}%` }} />
                    </div>
                  </div>
                  <div className="col-span-3 space-y-1">
                    <div className="text-[#d4d7de]">{p.memPct.toFixed(1)}%</div>
                    <div className="w-full h-1 rounded-full bg-[#26282e] overflow-hidden">
                      <div className="h-full bg-[#3b82f6]" style={{ width: `${Math.min(100, p.memPct * 5)}%` }} />
                    </div>
                  </div>
                  <div className="col-span-5 min-w-0">
                    <div className="truncate text-[#eceef1]" title={p.cmd}>
                      {p.cmd}
                    </div>
                    <div className="text-[10px] text-[#636873]">PID {p.pid}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
