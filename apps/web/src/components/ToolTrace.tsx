'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Wrench } from 'lucide-react';

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  durationMs?: number;
  data?: unknown;
}

export function ToolTrace({ entries }: { entries: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;

  const errorCount = entries.filter((e) => e.status === 'error').length;

  return (
    <div className="mt-2 rounded-xl border border-zinc-200 bg-zinc-50/80 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-medium text-zinc-600 hover:text-zinc-900"
      >
        <span className="flex items-center gap-1.5">
          {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          <Wrench className="h-3 w-3 text-orange-600" />
          {entries.length} MCP tool call{entries.length === 1 ? '' : 's'}
          {errorCount > 0 && (
            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
              {errorCount} blocked
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-2 border-t border-zinc-200 px-3 py-2">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-zinc-200 bg-white p-2 font-mono text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-zinc-800">
                  {entry.status === 'error' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {entry.name}
                </span>
                {entry.durationMs !== undefined && (
                  <span className="text-[10px] text-zinc-400">{entry.durationMs}ms</span>
                )}
              </div>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[10px] text-zinc-500">
                args: {JSON.stringify(entry.args)}
              </pre>
              {entry.status === 'error' && entry.data ? (
                <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-rose-50 p-1.5 text-[10px] text-rose-700">
                  {JSON.stringify(entry.data, null, 2)}
                </pre>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
