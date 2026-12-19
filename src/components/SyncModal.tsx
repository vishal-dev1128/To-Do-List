import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  Link2,
  RefreshCw,
  Unlink,
  X,
} from 'lucide-react';
import type { SyncState } from '../types';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface SyncModalProps {
  open: boolean;
  onClose: () => void;
  sync: SyncState;
  onEnable: (title: string) => Promise<{ ok: boolean; error?: string }>;
  onJoin: (input: string) => Promise<{ ok: boolean; error?: string }>;
  onDisconnect: () => void;
  onRename: (title: string) => Promise<void>;
}

export const SyncModal: React.FC<SyncModalProps> = ({
  open,
  onClose,
  sync,
  onEnable,
  onJoin,
  onDisconnect,
  onRename,
}) => {
  const [spaceTitleDraft, setSpaceTitleDraft] = useState(sync.spaceTitle || 'My ACE Space');
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'link' | 'key' | null>(null);

  const shareUrl = sync.spaceId
    ? `${window.location.origin}${window.location.pathname}#space=${sync.spaceId}`
    : '';

  const copyText = async (value: string, kind: 'link' | 'key') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      playSound('click');
      triggerHaptic('tap');
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Fallback
    }
  };

  const handleEnable = async () => {
    setBusy(true);
    setJoinError(null);
    const res = await onEnable(spaceTitleDraft);
    setBusy(false);
    if (!res.ok) setJoinError(res.error || 'Could not enable sync.');
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinInput.trim()) return;
    setBusy(true);
    setJoinError(null);
    const res = await onJoin(joinInput);
    setBusy(false);
    if (res.ok) {
      setJoinInput('');
    } else {
      setJoinError(res.error || 'Invalid key.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Cloud Sync"
              className="liquid-glass-strong pointer-events-auto w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl p-6 space-y-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-display font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Cloud Sync
                  </h2>
                  <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>
                    Sync across Windows and Android with zero login or sign-up.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close sync dialog"
                  className="p-2 rounded-xl hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {sync.spaceId ? (
                <div className="space-y-5">
                  {/* Status line */}
                  <div
                    className="flex items-center justify-between px-4 py-3 rounded-2xl border"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      borderColor: 'var(--border-glass)',
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      {sync.status === 'offline' ? (
                        <CloudOff className="w-4 h-4 text-amber-400" />
                      ) : sync.status === 'connecting' ? (
                        <RefreshCw className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
                      ) : (
                        <Cloud className="w-4 h-4 text-emerald-400" />
                      )}
                      <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        {sync.status === 'synced'
                          ? 'Real-time sync active'
                          : sync.status === 'offline'
                            ? 'Offline — changes queued locally'
                            : sync.status === 'connecting'
                              ? 'Connecting…'
                              : 'Sync paused'}
                      </span>
                    </div>
                    {sync.lastSyncedAt && (
                      <span className="text-xs font-mono-num" style={{ color: 'var(--text-muted)' }}>
                        {new Date(sync.lastSyncedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>

                  {/* QR Pairing */}
                  <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-2xl border" style={{ borderColor: 'var(--border-glass)' }}>
                    <div className="bg-white p-3 rounded-2xl shrink-0">
                      <QRCodeSVG value={shareUrl} size={124} level="M" />
                    </div>
                    <div className="space-y-2.5 text-center sm:text-left min-w-0 flex-1">
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        Scan on your phone
                      </p>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        Point your Android or desktop camera here to open the same live task list immediately.
                      </p>
                      <div className="flex flex-wrap justify-center sm:justify-start gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => copyText(shareUrl, 'link')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap"
                          style={{
                            backgroundColor: 'var(--accent)',
                            color: 'var(--accent-contrast)',
                          }}
                        >
                          {copied === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                          {copied === 'link' ? 'Copied Link' : 'Copy Link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(sync.spaceId!, 'key')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap"
                          style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-primary)' }}
                        >
                          {copied === 'key' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied === 'key' ? 'Copied Key' : 'Copy Key'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Rename space */}
                  <div>
                    <label className="block text-xs mb-1.5" style={{ color: 'var(--text-muted)' }}>
                      Space Name
                    </label>
                    <input
                      value={spaceTitleDraft}
                      onChange={(e) => setSpaceTitleDraft(e.target.value)}
                      onBlur={() => void onRename(spaceTitleDraft)}
                      maxLength={60}
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm border focus-visible:outline-2"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--border-glass)' }}>
                    <span className="text-xs font-mono-num truncate max-w-[230px]" style={{ color: 'var(--text-muted)' }}>
                      {sync.spaceId}
                    </span>
                    <button
                      type="button"
                      onClick={onDisconnect}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 transition-colors whitespace-nowrap"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-3">
                    <label className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                      Create a private Sync Space (uploads your current tasks)
                    </label>
                    <input
                      value={spaceTitleDraft}
                      onChange={(e) => setSpaceTitleDraft(e.target.value)}
                      placeholder="Workspace name…"
                      maxLength={60}
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm border focus-visible:outline-2"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleEnable}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold transition-transform active:scale-[0.99] disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: 'var(--accent-contrast)',
                      }}
                    >
                      {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
                      Enable Cloud Sync
                    </button>
                  </div>

                  <div className="relative flex items-center gap-3">
                    <div className="flex-1 h-px" style={{ backgroundColor: 'var(--border-glass)' }} />
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      or connect an existing device
                    </span>
                    <div className="flex-1 h-px" style={{ backgroundColor: 'var(--border-glass)' }} />
                  </div>

                  <form onSubmit={handleJoin} className="space-y-2.5">
                    <input
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value)}
                      placeholder="Paste sync link or key (vela_...)"
                      className="w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num border focus-visible:outline-2"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border-glass)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={busy || !joinInput.trim()}
                      className="w-full py-2.5 px-4 rounded-xl text-sm font-medium border hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-glass-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Join Sync Space
                    </button>
                  </form>
                </div>
              )}

              {(joinError || sync.errorMessage) && (
                <p className="text-xs text-red-400">{joinError || sync.errorMessage}</p>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
