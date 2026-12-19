import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  Download,
  ImagePlus,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  addAttachment,
  compressImageToJpeg,
  deleteAttachment,
  formatBytes,
  formatDuration,
  getAttachmentsForTask,
  pickSupportedAudioMime,
  type TaskAttachment,
} from '../lib/mediaStore';
import { generateId } from '../lib/quickParse';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';
import { CameraCaptureModal } from './CameraCaptureModal';

interface TaskAttachmentsPanelProps {
  taskId: string;
}

const MAX_RECORD_SECONDS = 300; // 5 minutes
const WAVE_BARS = 14;

const VoiceMemoCard: React.FC<{
  item: TaskAttachment;
  url: string;
  onDelete: (id: string) => void;
}> = ({ item, url, onDelete }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(item.durationSec ?? 0);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
    } else {
      void audio.play().catch(() => {});
    }
  };

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  return (
    <div
      className="flex items-center gap-2.5 p-2.5 rounded-xl border"
      style={{
        backgroundColor: 'var(--bg-input)',
        borderColor: 'var(--border-glass)',
      }}
    >
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice memo' : 'Play voice memo'}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-92"
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-contrast)',
        }}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
            {item.name}
          </span>
          <span className="text-[11px] font-mono-num shrink-0" style={{ color: 'var(--text-muted)' }}>
            {playing || current > 0 ? formatDuration(current) : formatDuration(duration)} · {formatBytes(item.size)}
          </span>
        </div>
        <button
          type="button"
          aria-label="Seek voice memo"
          onClick={(e) => {
            const audio = audioRef.current;
            if (!audio || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            audio.currentTime = ratio * duration;
            setCurrent(ratio * duration);
          }}
          className="relative w-full h-1.5 rounded-full overflow-hidden block cursor-pointer"
          style={{ backgroundColor: 'var(--border-glass-strong)' }}
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full origin-left"
            style={{
              width: '100%',
              backgroundColor: 'var(--accent)',
              transform: `scaleX(${progress})`,
            }}
          />
        </button>
      </div>

      <a
        href={url}
        download={item.name}
        aria-label={`Download ${item.name}`}
        className="p-1.5 rounded-lg hover:bg-black/[0.06] dark:hover:bg-white/10 shrink-0"
        style={{ color: 'var(--text-muted)' }}
      >
        <Download className="w-3.5 h-3.5" />
      </a>
      <button
        type="button"
        onClick={() => onDelete(item.id)}
        aria-label={`Delete ${item.name}`}
        className="p-1.5 rounded-lg hover:bg-red-500/15 hover:text-red-400 shrink-0"
        style={{ color: 'var(--text-muted)' }}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const TaskAttachmentsPanel: React.FC<TaskAttachmentsPanelProps> = ({ taskId }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const pausedTotalRef = useRef<number>(0);
  const pausedAtRef = useRef<number | null>(null);
  const shouldSaveRef = useRef<boolean>(false);

  const [items, setItems] = useState<TaskAttachment[]>([]);
  const [urlMap, setUrlMap] = useState<Record<string, string>>({});
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(WAVE_BARS).fill(0.18));

  const urlsRef = useRef<Record<string, string>>({});

  const refreshAttachments = useCallback(async (id: string) => {
    const list = await getAttachmentsForTask(id);
    // Revoke stale URLs
    const keepIds = new Set(list.map((x) => x.id));
    const nextMap: Record<string, string> = {};
    for (const [key, url] of Object.entries(urlsRef.current)) {
      if (keepIds.has(key)) nextMap[key] = url;
      else URL.revokeObjectURL(url);
    }
    for (const item of list) {
      if (!nextMap[item.id]) {
        nextMap[item.id] = URL.createObjectURL(item.blob);
      }
    }
    urlsRef.current = nextMap;
    setItems(list);
    setUrlMap(nextMap);
  }, []);

  const stopRecordingResources = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    mediaRecorderRef.current = null;
    setRecording(false);
    setPaused(false);
    setElapsedSec(0);
    setLevels(Array(WAVE_BARS).fill(0.18));
  }, []);

  useEffect(() => {
    setError(null);
    setLightboxId(null);
    void refreshAttachments(taskId);
    return () => {
      shouldSaveRef.current = false;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopRecordingResources();
    };
  }, [taskId, refreshAttachments, stopRecordingResources]);

  useEffect(() => {
    return () => {
      Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = {};
    };
  }, []);

  const savePhotoBlob = async (blob: Blob, name: string) => {
    const attachment: TaskAttachment = {
      id: generateId('att'),
      taskId,
      kind: 'photo',
      name,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      createdAt: Date.now(),
      blob,
    };
    await addAttachment(attachment);
    await refreshAttachments(taskId);
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageToJpeg(file, 1440, 0.82);
      const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
      await savePhotoBlob(compressed, `${base}.jpg`);
      playSound('add');
      triggerHaptic('complete');
    } catch {
      setError('Could not save photo.');
    }
  };

  const finishRecording = (save: boolean) => {
    shouldSaveRef.current = save;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopRecordingResources();
    }
  };

  const startVoiceRecording = async () => {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Voice recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      shouldSaveRef.current = true;
      startedAtRef.current = Date.now();
      pausedTotalRef.current = 0;
      pausedAtRef.current = null;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldSave = shouldSaveRef.current;
        const duration = Math.max(
          1,
          Math.round(
            ((pausedAtRef.current ?? Date.now()) - startedAtRef.current - pausedTotalRef.current) / 1000
          )
        );
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const chunks = chunksRef.current;
        chunksRef.current = [];
        stopRecordingResources();

        if (shouldSave && chunks.length > 0) {
          const blob = new Blob(chunks, { type });
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          void addAttachment({
            id: generateId('aud'),
            taskId,
            kind: 'audio',
            name: `Voice memo ${stamp}.${ext}`,
            mimeType: type,
            size: blob.size,
            durationSec: duration,
            createdAt: Date.now(),
            blob,
          }).then(() => {
            playSound('add');
            triggerHaptic('complete');
            return refreshAttachments(taskId);
          });
        }
      };

      recorder.start(200);
      setRecording(true);
      setPaused(false);
      setElapsedSec(0);
      playSound('click');
      triggerHaptic('select');

      // Real-time waveform levels via Web Audio AnalyserNode
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        const audioCtx = new AudioCtor();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tickWave = () => {
          if (mediaRecorderRef.current?.state === 'recording') {
            analyser.getByteFrequencyData(data);
            const next: number[] = [];
            for (let i = 0; i < WAVE_BARS; i++) {
              const sample = data[i % data.length] ?? 0;
              next.push(Math.max(0.14, Math.min(1, sample / 180)));
            }
            setLevels(next);
          }
          rafRef.current = requestAnimationFrame(tickWave);
        };
        rafRef.current = requestAnimationFrame(tickWave);
      }

      timerRef.current = window.setInterval(() => {
        if (pausedAtRef.current !== null) return;
        const sec = Math.floor((Date.now() - startedAtRef.current - pausedTotalRef.current) / 1000);
        setElapsedSec(sec);
        if (sec >= MAX_RECORD_SECONDS) {
          finishRecording(true);
        }
      }, 250);
    } catch {
      stopRecordingResources();
      setError('Microphone permission denied or unavailable.');
    }
  };

  const togglePauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      pausedAtRef.current = Date.now();
      setPaused(true);
      playSound('click');
    } else if (rec.state === 'paused') {
      rec.resume();
      if (pausedAtRef.current !== null) {
        pausedTotalRef.current += Date.now() - pausedAtRef.current;
        pausedAtRef.current = null;
      }
      setPaused(false);
      playSound('click');
    }
  };

  const handleDelete = async (id: string) => {
    await deleteAttachment(id);
    if (lightboxId === id) setLightboxId(null);
    playSound('delete');
    triggerHaptic('tap');
    await refreshAttachments(taskId);
  };

  const photos = items.filter((x) => x.kind === 'photo');
  const audios = items.filter((x) => x.kind === 'audio');
  const lightboxItem = lightboxId ? items.find((x) => x.id === lightboxId) ?? null : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Photos & Voice Memos
        </label>
        {items.length > 0 && (
          <span className="text-[11px] font-mono-num" style={{ color: 'var(--text-muted)' }}>
            {items.length}
          </span>
        )}
      </div>

      {/* Action Buttons */}
      {!recording ? (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              setCameraOpen(true);
              playSound('click');
              triggerHaptic('select');
            }}
            className="inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-primary)',
            }}
          >
            <Camera className="w-3.5 h-3.5" />
            Camera
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-primary)',
            }}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Upload
          </button>
          <button
            type="button"
            onClick={() => void startVoiceRecording()}
            className="inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl border text-xs font-medium hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
            style={{
              backgroundColor: 'var(--bg-input)',
              borderColor: 'var(--border-glass)',
              color: 'var(--text-primary)',
            }}
          >
            <Mic className="w-3.5 h-3.5" />
            Voice
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleFilePicked(e)}
            className="hidden"
          />
        </div>
      ) : (
        /* Active Voice Recorder Strip */
        <div
          className="rounded-2xl p-3 border space-y-2.5"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent-ring)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              <span
                className={`w-2 h-2 rounded-full ${paused ? 'bg-amber-400' : 'bg-red-500 animate-pulse'}`}
              />
              {paused ? 'Paused' : 'Recording'}
            </span>
            <span className="text-xs font-mono-num font-semibold" style={{ color: 'var(--text-primary)' }}>
              {formatDuration(elapsedSec)}
            </span>
          </div>

          {/* Live Audio Level Waveform */}
          <div className="flex items-center justify-between gap-1 h-7 px-1">
            {levels.map((lvl, idx) => (
              <span
                key={idx}
                className="flex-1 h-full rounded-full transition-transform duration-75 origin-center"
                style={{
                  backgroundColor: paused ? 'var(--text-muted)' : 'var(--accent)',
                  transform: `scaleY(${paused ? 0.16 : lvl})`,
                }}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => finishRecording(false)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/[0.06] dark:hover:bg-white/10"
              style={{ color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePauseRecording}
                aria-label={paused ? 'Resume recording' : 'Pause recording'}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium"
                style={{
                  borderColor: 'var(--border-glass-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => finishRecording(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-contrast)',
                }}
              >
                <Square className="w-3 h-3 fill-current" />
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs text-red-400">{error}</p>
      )}

      {/* Photo Thumbnails Grid */}
      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {photos.map((photo) => {
            const url = urlMap[photo.id];
            if (!url) return null;
            return (
              <div
                key={photo.id}
                className="group relative aspect-square rounded-xl overflow-hidden border cursor-pointer"
                style={{ borderColor: 'var(--border-glass)' }}
                onClick={() => setLightboxId(photo.id)}
              >
                <img
                  src={url}
                  alt={photo.name}
                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(photo.id);
                  }}
                  aria-label="Delete photo"
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Voice Memos List */}
      {audios.length > 0 && (
        <div className="space-y-1.5">
          {audios.map((audio) => {
            const url = urlMap[audio.id];
            if (!url) return null;
            return (
              <VoiceMemoCard
                key={audio.id}
                item={audio}
                url={url}
                onDelete={(id) => void handleDelete(id)}
              />
            );
          })}
        </div>
      )}

      {/* Live Camera Capture Modal */}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(blob, name) => void savePhotoBlob(blob, name)}
        onFallbackUpload={() => fileInputRef.current?.click()}
      />

      {/* Full-Screen Photo Lightbox (portaled so drawer transforms never clip fixed positioning) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {lightboxItem && urlMap[lightboxItem.id] && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setLightboxId(null)}
                  className="fixed inset-0 z-[75] bg-black/90 backdrop-blur-md"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="fixed inset-0 z-[75] flex flex-col items-center justify-center p-4 pointer-events-none"
                >
                  <div className="pointer-events-auto relative max-w-2xl w-full flex flex-col items-center gap-3">
                    <img
                      src={urlMap[lightboxItem.id]}
                      alt={lightboxItem.name}
                      className="max-h-[76vh] w-auto rounded-2xl object-contain shadow-2xl border border-white/10"
                    />
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-white/70 font-mono-num">
                        {formatBytes(lightboxItem.size)}
                      </span>
                      <a
                        href={urlMap[lightboxItem.id]}
                        download={lightboxItem.name}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white/15 text-white hover:bg-white/25 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDelete(lightboxItem.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-red-500/20 text-red-300 hover:bg-red-500/30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setLightboxId(null)}
                        aria-label="Close preview"
                        className="w-8 h-8 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
