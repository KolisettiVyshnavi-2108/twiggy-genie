"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useApp } from "@/context/AppContext";

export function ToastBar() {
  const { toast, clearToast } = useApp();

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key={toast.id}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2"
        >
          <div className="flex items-center gap-2.5 rounded-2xl border border-border bg-charcoal px-4 py-3 text-sm font-medium text-ivory shadow-xl">
            {toast.tone === "success" && (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            )}
            {toast.tone === "error" && (
              <AlertCircle className="h-4 w-4 text-coral" />
            )}
            {toast.tone === "info" && (
              <Info className="h-4 w-4 text-amber-300" />
            )}
            <span className="max-w-sm">{toast.text}</span>
            <button
              type="button"
              onClick={clearToast}
              aria-label="Dismiss notification"
              className="ml-1 text-ivory/60 hover:text-ivory"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
