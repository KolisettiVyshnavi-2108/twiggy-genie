'use client';

import { useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Wrench } from 'lucide-react';

export interface ToolTraceEntry {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  isError?: boolean;
  result?: unknown;
  pending?: boolean;
}

export function ToolTrace({ entries }: { entries: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);

  if (entries.length === 0) return null;

  const errorCount = entries.filter((e) => e.isError).length;

  return (
    <div className="mb-2.5 rounded-xl border border-[#e7e0d6] bg-[#f8f5f0] text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left font-medium text-[#524f49] hover:text-[#18181b]"
      >
        <span className="flex items-center gap-1.5">
          <Wrench className="h-3.5 w-3.5 text-[#ea580c]" />
          <span>
            {entries.length} MCP tool {entries.length === 1 ? 'call' : 'calls'}
          </span>
          {errorCount > 0 && (
            <span className="rounded-full bg-[#fef2f2] px-1.5 py-0.5 text-[10px] font-semibold text-[#dc2626]">
              {errorCount} blocked
            </span>
          )}
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="space-y-2 border-t border-[#e7e0d6] px-3 py-2.5">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-[#e7e0d6] bg-white p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-[#18181b]">
                  {entry.toolName}
                </span>
                {entry.pending ? (
                  <span className="text-[10px] text-[#b45309]">running…</span>
                ) : entry.isError ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#dc2626]">
                    <AlertCircle className="h-3 w-3" /> guardrail blocked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#15803d]">
                    <CheckCircle2 className="h-3 w-3" /> ok
                  </span>
                )}
              </div>
              <pre className="mt-1.5 max-h-28 overflow-auto rounded bg-[#f3efe9] p-2 font-mono text-[10px] leading-relaxed text-[#3f3d38]">
                {JSON.stringify(entry.args, null, 2)}
              </pre>
              {entry.result !== undefined && (
                <pre className="mt-1.5 max-h-36 overflow-auto rounded bg-[#faf8f5] p-2 font-mono text-[10px] leading-relaxed text-[#524f49]">
                  {JSON.stringify(entry.result, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
