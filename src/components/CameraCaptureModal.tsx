import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Camera, Check, ImagePlus, RefreshCw, RotateCcw, X } from 'lucide-react';
import { compressImageToJpeg } from '../lib/mediaStore';
import { playSound } from '../lib/audio';
import { triggerHaptic } from '../lib/haptics';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob, name: string) => void;
  onFallbackUpload: () => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onClose,
  onCapture,
  onFallbackUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewBlob(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError('Live camera is unavailable in this browser.');
        return;
      }
      setStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setError('Camera permission denied or no camera found.');
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      clearPreview();
      setError(null);
      return;
    }
    if (!previewBlob) {
      void startCamera(facing);
    }
    return () => {
      stopStream();
    };
  }, [open, facing, previewBlob, startCamera, stopStream, clearPreview]);

  useEffect(() => {
    return () => {
      stopStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [stopStream, previewUrl]);

  const handleShutter = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    setFlash(true);
    playSound('click');
    triggerHaptic('complete');
    window.setTimeout(() => setFlash(false), 180);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const rawBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
    );
    if (!rawBlob) return;
    const compressed = await compressImageToJpeg(rawBlob, 1440, 0.82);
    stopStream();
    const url = URL.createObjectURL(compressed);
    setPreviewBlob(compressed);
    setPreviewUrl(url);
  };

  const handleConfirm = () => {
    if (!previewBlob) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    onCapture(previewBlob, `photo-${stamp}.jpg`);
    playSound('add');
    triggerHaptic('complete');
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 18 }}
            transition={{ type: 'spring', stiffness: 440, damping: 34 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 pointer-events-none"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Camera capture"
              className="pointer-events-auto w-full max-w-md rounded-3xl overflow-hidden bg-[#0a0a0c] border border-white/15 shadow-2xl flex flex-col"
            >
              {/* Top bar */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <Camera className="w-4 h-4" />
                  {previewUrl ? 'Review Photo' : 'Camera'}
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close camera"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Viewfinder / Preview */}
              <div className="relative aspect-[4/3] bg-black flex items-center justify-center overflow-hidden">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Captured preview"
                    className="w-full h-full object-cover"
                  />
                ) : error ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-sm text-white/80">{error}</p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onFallbackUpload();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-white text-black"
                    >
                      <ImagePlus className="w-4 h-4" />
                      Choose or Use Device Camera
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`w-full h-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`}
                    />
                    {starting && (
                      <span className="absolute text-xs text-white/60">Starting camera…</span>
                    )}
                  </>
                )}
                {flash && <div className="absolute inset-0 bg-white/80 pointer-events-none" />}
              </div>

              {/* Controls */}
              <div className="flex items-center justify-center gap-6 px-5 py-4 bg-[#0a0a0c]">
                {previewUrl ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        clearPreview();
                        playSound('click');
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium text-white border border-white/20 hover:bg-white/10 transition-colors"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Retake
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirm}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold bg-white text-black hover:opacity-90 transition-opacity"
                    >
                      <Check className="w-4 h-4" strokeWidth={2.5} />
                      Attach Photo
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onFallbackUpload();
                      }}
                      aria-label="Upload from gallery"
                      className="w-11 h-11 rounded-full border border-white/15 text-white/80 flex items-center justify-center hover:bg-white/10 transition-colors"
                    >
                      <ImagePlus className="w-5 h-5" />
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      disabled={Boolean(error) || starting}
                      onClick={() => void handleShutter()}
                      aria-label="Take photo"
                      className="w-16 h-16 rounded-full border-4 border-white/90 p-1 flex items-center justify-center disabled:opacity-35"
                    >
                      <span className="w-full h-full rounded-full bg-white" />
                    </motion.button>
                    <button
                      type="button"
                      onClick={() => {
                        setFacing((f) => (f === 'environment' ? 'user' : 'environment'));
                        playSound('click');
                        triggerHaptic('select');
                      }}
                      aria-label="Switch camera"
                      className="w-11 h-11 rounded-full border border-white/15 text-white/80 flex items-center justify-center hover:bg-white/10 transition-colors"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
};
