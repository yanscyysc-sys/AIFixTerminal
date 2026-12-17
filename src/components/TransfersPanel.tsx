import React from 'react';
import { TransferItem } from '../types';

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
  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#141518]">
      <div className="h-[34px] px-3 border-b border-[#26282e] flex items-center justify-between shrink-0">
        <span className="text-xs font-semibold text-[#eceef1] tracking-tight">文件传输队列</span>
        <button onClick={onClear} className="text-xs text-[#7a808c] hover:text-[#eceef1]">
          清空记录
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {transfers.length === 0 ? (
          <div className="text-xs text-[#636873] text-center py-8">暂无传输记录</div>
        ) : (
          transfers.map((t) => {
            const proto = (t.protocol || 'sftp').toUpperCase();
            return (
              <div key={t.id} className="p-2.5 rounded-lg border border-[#26282e] bg-[#18191d] text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#eceef1]">{t.name}</span>
                  <span className="text-[11px] text-[#4ade80] shrink-0">{t.status}</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[#26282e] overflow-hidden">
                  <div className="h-full bg-[#3b82f6] transition-all" style={{ width: `${t.progress}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-[#7a808c] font-mono tabular-nums">
                  <span>{t.dir === 'upload' ? `↑ ${proto} 上传` : `↓ ${proto} 下载`}</span>
                  <span>{formatBytes(t.size)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
