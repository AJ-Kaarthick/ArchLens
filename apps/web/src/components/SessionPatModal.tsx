import React, { useState, useEffect } from 'react';
import { Lock, Unlock, ShieldAlert, X, Trash2, CheckCircle2 } from 'lucide-react';
import { Button } from './ui/Button.tsx';
import { getSessionPat, setSessionPat, clearSessionPat } from '../utils/apiClient.ts';

interface SessionPatModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPatChanged: (_hasPat: boolean) => void;
}

export const SessionPatModal: React.FC<SessionPatModalProps> = ({
  isOpen,
  onClose,
  onPatChanged,
}) => {
  const [tokenInput, setTokenInput] = useState('');
  const [hasExistingPat, setHasExistingPat] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const existing = getSessionPat();
      setHasExistingPat(existing !== null);
      setTokenInput('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = setSessionPat(tokenInput);
    setHasExistingPat(saved);
    onPatChanged(saved);
    if (saved) {
      setTokenInput('');
      onClose();
    }
  };

  const handleClear = () => {
    clearSessionPat();
    setHasExistingPat(false);
    setTokenInput('');
    onPatChanged(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-pat-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {hasExistingPat ? (
              <Unlock size={18} className="text-emerald-400" />
            ) : (
              <Lock size={18} className="text-amber-400" />
            )}
            <h2 id="session-pat-modal-title" className="text-sm font-bold text-white">
              Private Repository Session PAT
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close session token modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-800/40 text-xs text-blue-200 flex items-start gap-2.5 leading-relaxed">
            <ShieldAlert size={16} className="text-blue-400 shrink-0 mt-0.5" />
            <span>
              Session-only • Stored only in this browser tab&apos;s sessionStorage • Sent
              per-request via <code className="font-mono text-blue-100">X-GitHub-Token</code> •
              Never saved to ArchLens&apos;s database or logs.
            </span>
          </div>

          {hasExistingPat && (
            <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-xs text-emerald-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                <span>A session PAT is currently active in this tab.</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClear}
                icon={<Trash2 size={12} />}
                className="text-rose-300 border-rose-800/60 hover:bg-rose-950/40"
              >
                Clear Session Token
              </Button>
            </div>
          )}

          <div>
            <label
              htmlFor="session-pat-input"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              {hasExistingPat ? 'Replace GitHub Personal Access Token' : 'GitHub Personal Access Token (Read-Only Repo Scope)'}
            </label>
            <input
              id="session-pat-input"
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="github_pat_... or ghp_..."
              autoComplete="off"
              spellCheck={false}
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-100 placeholder-slate-500 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            {!hasExistingPat ? (
              <span className="text-[11px] text-slate-500">
                Public repositories work without any token.
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">
                Cleared automatically when this tab closes.
              </span>
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!tokenInput.trim()}
              >
                Save Session PAT
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
