import React from 'react';
import { TransferItem } from '../types';
import { Loader2 } from 'lucide-react';

interface Props {
  transfers: TransferItem[];
  onClear: () => void;
}

function formatBytes(b: number): string {
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

export const TransfersPanel: React.FC<Props> = ({ transfers, onClear }) => {
  const activeCount = transfers.filter((t) => t.status === '上传中' || t.status === '下载中').length;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#141518]">
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-[#eceef1] tracking-tight truncate">文件传输队列</span>
          {activeCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-[#3b82f6]/20 text-[#60a5fa] text-[10px] font-mono tabular-nums shrink-0">
              进行中 {activeCount}
            </span>
          )}
        </div>
        <button onClick={onClear} className="text-xs text-[#7a808c] hover:text-[#eceef1] shrink-0">
          清空记录
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {transfers.length === 0 ? (
          <div className="text-xs text-[#636873] text-center py-8">暂无传输记录</div>
        ) : (
          transfers.map((t) => {
            const proto = (t.protocol || 'sftp').toUpperCase();
            const isActive = t.status === '上传中' || t.status === '下载中';
            const isFailed = t.status === '失败';
            const statusColor = isFailed
              ? 'text-[#f87171]'
              : isActive
                ? 'text-[#60a5fa]'
                : 'text-[#4ade80]';
            const barColor = isFailed
              ? 'bg-[#ef4444]'
              : isActive
                ? 'bg-[#3b82f6]'
                : 'bg-[#22c55e]';
            const pct = Math.max(0, Math.min(100, Math.round(t.progress || 0)));

            return (
              <div
                key={t.id}
                data-transfer-id={t.id}
                data-transfer-status={t.status}
                className={`p-2.5 rounded-lg border bg-[#18191d] text-xs space-y-1.5 transition-colors ${
                  isActive
                    ? 'border-[#3b82f6]/45'
                    : isFailed
                      ? 'border-[#ef4444]/40'
                      : 'border-[#26282e]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#eceef1]" title={t.name}>
                    {t.name}
                  </span>
                  <span className={`text-[11px] font-mono tabular-nums flex items-center gap-1 shrink-0 ${statusColor}`}>
                    {isActive && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>{isActive ? `${t.status} ${pct}%` : t.status}</span>
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#26282e] overflow-hidden">
                  <div className={`h-full transition-all duration-150 ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-[#7a808c] font-mono tabular-nums">
                  <span>{t.dir === 'upload' ? `↑ ${proto} 上传` : `↓ ${proto} 下载`}</span>
                  <span>
                    {formatBytes(t.size)}
                    {!isActive && !isFailed ? ' · 100%' : ''}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
