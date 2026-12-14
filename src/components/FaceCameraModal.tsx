import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, X } from 'lucide-react';
import { UI_TEXT } from '../data/translations';
import type { Language } from '../types/portal';

export type CameraCaptureMode = 'face' | 'id_card' | 'document';

interface FaceCameraModalProps {
  open: boolean;
  lang: Language;
  mode?: CameraCaptureMode;
  title?: string;
  hint?: string;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
}

// Box bounds in normalized container coordinates for cropping ID cards & documents precisely
const ID_BOX_NORM = { x: 0.08, y: 0.14, w: 0.84, h: 0.72 }; // matches SVG rect x=32 y=35 w=336 h=180 in 400x250 viewBox
const DOC_BOX_NORM = { x: 0.06, y: 0.05, w: 0.88, h: 0.90 }; // matches SVG rect x=18 y=20 w=264 h=360 in 300x400 viewBox

export const FaceCameraModal: React.FC<FaceCameraModalProps> = ({
  open,
  lang,
  mode = 'face',
  title,
  hint,
  onClose,
  onCapture,
}) => {
  const t = UI_TEXT[lang];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    mode === 'face' ? 'user' : 'environment',
  );

  // Reset facingMode & capture state whenever modal opens or mode changes
  useEffect(() => {
    if (open) {
      setFacingMode(mode === 'face' ? 'user' : 'environment');
      setCapturedUrl(null);
      setError(null);
    }
  }, [open, mode]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setReady(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCapturedUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    async function startCamera() {
      stopCamera();
      setError(null);
      const isDocLike = mode !== 'face';
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: isDocLike ? 1600 : 960 },
              height: { ideal: isDocLike ? 1200 : 960 },
            },
            audio: false,
          });
        } catch {
          // Graceful fallback for desktops/devices without the requested facingMode
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: isDocLike ? 1280 : 960 },
              height: { ideal: isDocLike ? 960 : 960 },
            },
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch {
        if (!cancelled) {
          setError(t.cameraError);
        }
      }
    }

    if (!capturedUrl) {
      void startCamera();
    }

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, capturedUrl, facingMode, mode, t.cameraError]);

  if (!open) return null;

  const isFace = mode === 'face';
  const isIdCard = mode === 'id_card';
  const isMirrorPreview = isFace && facingMode === 'user';

  const modalTitle =
    title ||
    (isFace
      ? t.cameraTitle
      : isIdCard
        ? t.cameraIdFrontTitle
        : t.cameraGradCertTitle);

  const modalHint =
    hint ||
    (isFace
      ? t.cameraHint
      : isIdCard
        ? t.cameraIdHint
        : t.cameraDocHint);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    // Container aspect ratio matches the preview box rendered on screen (object-cover)
    const containerAspect = isIdCard ? 400 / 250 : 3 / 4;

    // First calculate the visible crop region produced by CSS `object-cover`
    let visibleW = vw;
    let visibleH = vh;
    if (vw / vh > containerAspect) {
      visibleW = vh * containerAspect;
    } else {
      visibleH = vw / containerAspect;
    }
    const visX = (vw - visibleW) / 2;
    const visY = (vh - visibleH) / 2;

    let sx = visX;
    let sy = visY;
    let cropW = visibleW;
    let cropH = visibleH;
    let outW = 600;
    let outH = 800;

    if (isIdCard) {
      // Crop specifically to the National ID card box inside the preview
      sx = visX + visibleW * ID_BOX_NORM.x;
      sy = visY + visibleH * ID_BOX_NORM.y;
      cropW = visibleW * ID_BOX_NORM.w;
      cropH = visibleH * ID_BOX_NORM.h;
      outW = 1200;
      outH = 760;
    } else if (mode === 'document') {
      // Crop specifically to the document guide frame inside the preview
      sx = visX + visibleW * DOC_BOX_NORM.x;
      sy = visY + visibleH * DOC_BOX_NORM.y;
      cropW = visibleW * DOC_BOX_NORM.w;
      cropH = visibleH * DOC_BOX_NORM.h;
      outW = 1050;
      outH = 1400;
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (isMirrorPreview) {
      // Un-mirror selfie capture so photo reads naturally
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }

    ctx.drawImage(
      video,
      Math.round(sx),
      Math.round(sy),
      Math.round(cropW),
      Math.round(cropH),
      0,
      0,
      canvas.width,
      canvas.height,
    );

    const quality = isFace ? 0.85 : 0.9;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    stopCamera();
    setCapturedUrl(dataUrl);
  };

  const handleConfirm = () => {
    if (!capturedUrl) return;
    onCapture(capturedUrl);
    onClose();
  };

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
    >
      <div
        className={`bg-white border border-slate-200 rounded-xl w-full overflow-hidden ${
          isIdCard ? 'max-w-xl' : 'max-w-md'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
            {modalTitle}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg transition-colors shrink-0"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {modalHint}
            </p>
            {!capturedUrl && !error && (
              <button
                type="button"
                onClick={toggleFacingMode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title={t.switchCamera}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t.switchCamera}</span>
              </button>
            )}
          </div>

          {error ? (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-4 text-sm">
              {error}
            </div>
          ) : (
            <div
              className={`relative mx-auto w-full bg-slate-900 rounded-xl overflow-hidden ${
                isIdCard
                  ? 'max-w-[520px] aspect-[16/10]'
                  : 'max-w-[320px] aspect-[3/4]'
              }`}
            >
              {capturedUrl ? (
                <img
                  src={capturedUrl}
                  alt={modalTitle}
                  className="w-full h-full object-contain bg-slate-950"
                />
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      isMirrorPreview ? 'scale-x-[-1]' : ''
                    }`}
                  />

                  {/* Mode 1: Face-Fitting Elliptical Guide */}
                  {isFace && (
                    <>
                      <svg
                        viewBox="0 0 300 400"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <defs>
                          <mask id="face-cutout-mask">
                            <rect width="300" height="400" fill="white" />
                            <ellipse cx="150" cy="175" rx="88" ry="118" fill="black" />
                          </mask>
                        </defs>
                        <rect
                          width="300"
                          height="400"
                          fill="rgba(15, 23, 42, 0.52)"
                          mask="url(#face-cutout-mask)"
                        />
                        <ellipse
                          cx="150"
                          cy="175"
                          rx="88"
                          ry="118"
                          fill="none"
                          stroke="#14b8a6"
                          strokeWidth="3"
                          strokeDasharray="8 6"
                        />
                        <path
                          d="M 55 370 Q 150 310 245 370"
                          fill="none"
                          stroke="rgba(255,255,255,0.55)"
                          strokeWidth="2"
                        />
                        <line
                          x1="68"
                          y1="162"
                          x2="86"
                          y2="162"
                          stroke="#5eead4"
                          strokeWidth="2"
                        />
                        <line
                          x1="214"
                          y1="162"
                          x2="232"
                          y2="162"
                          stroke="#5eead4"
                          strokeWidth="2"
                        />
                      </svg>
                      <div className="absolute bottom-3 inset-x-3 text-center">
                        <span className="inline-block px-3 py-1 rounded-md bg-slate-950/75 text-white text-xs font-medium">
                          {lang === 'ar'
                            ? 'اجعل الوجه داخل الإطار البيضاوي'
                            : 'Fit face inside the oval guide'}
                        </span>
                      </div>
                    </>
                  )}

                  {/* Mode 2: Dedicated National ID Card / Passport Alignment Box */}
                  {isIdCard && (
                    <>
                      <svg
                        viewBox="0 0 400 250"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <defs>
                          <mask id="id-card-cutout-mask">
                            <rect width="400" height="250" fill="white" />
                            <rect
                              x="32"
                              y="35"
                              width="336"
                              height="180"
                              rx="12"
                              ry="12"
                              fill="black"
                            />
                          </mask>
                        </defs>
                        {/* Dim outside of card box */}
                        <rect
                          width="400"
                          height="250"
                          fill="rgba(15, 23, 42, 0.58)"
                          mask="url(#id-card-cutout-mask)"
                        />
                        {/* Crisp dashed card boundary */}
                        <rect
                          x="32"
                          y="35"
                          width="336"
                          height="180"
                          rx="12"
                          ry="12"
                          fill="none"
                          stroke="#14b8a6"
                          strokeWidth="2.5"
                          strokeDasharray="8 5"
                        />
                        {/* Bold corner brackets for easy alignment */}
                        <path
                          d="M 32 63 L 32 45 Q 32 35 42 35 L 62 35"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 338 35 L 358 35 Q 368 35 368 45 L 368 63"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 32 187 L 32 205 Q 32 215 42 215 L 62 215"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 338 215 L 358 215 Q 368 215 368 205 L 368 187"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="absolute bottom-2 inset-x-3 text-center">
                        <span className="inline-block px-3 py-1 rounded-md bg-slate-950/80 text-white text-xs font-medium">
                          {lang === 'ar'
                            ? 'ضع بطاقة الرقم القومي أو جواز السفر داخل المربع'
                            : 'Fit National ID card or passport inside the box'}
                        </span>
                      </div>
                    </>
                  )}

                  {/* Mode 3: Full Document Framing Box (Graduation Certificate / Internship Statement) */}
                  {mode === 'document' && (
                    <>
                      <svg
                        viewBox="0 0 300 400"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        aria-hidden="true"
                      >
                        <defs>
                          <mask id="doc-cutout-mask">
                            <rect width="300" height="400" fill="white" />
                            <rect
                              x="18"
                              y="20"
                              width="264"
                              height="360"
                              rx="8"
                              ry="8"
                              fill="black"
                            />
                          </mask>
                        </defs>
                        <rect
                          width="300"
                          height="400"
                          fill="rgba(15, 23, 42, 0.48)"
                          mask="url(#doc-cutout-mask)"
                        />
                        <rect
                          x="18"
                          y="20"
                          width="264"
                          height="360"
                          rx="8"
                          ry="8"
                          fill="none"
                          stroke="#14b8a6"
                          strokeWidth="2.5"
                          strokeDasharray="8 6"
                        />
                        {/* Document corner brackets */}
                        <path
                          d="M 18 46 L 18 28 Q 18 20 26 20 L 44 20"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 256 20 L 274 20 Q 282 20 282 28 L 282 46"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 18 354 L 18 372 Q 18 380 26 380 L 44 380"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                        <path
                          d="M 256 380 L 274 380 Q 282 380 282 372 L 282 354"
                          fill="none"
                          stroke="#5eead4"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="absolute bottom-3 inset-x-3 text-center">
                        <span className="inline-block px-3 py-1 rounded-md bg-slate-950/80 text-white text-xs font-medium">
                          {lang === 'ar'
                            ? 'اضبط حدود المستند بالكامل داخل الإطار'
                            : 'Align full document edges inside the frame'}
                        </span>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            {capturedUrl ? (
              <>
                <button
                  type="button"
                  onClick={() => setCapturedUrl(null)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t.retakePhoto}</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>{t.confirmPhoto}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  disabled={!ready}
                  onClick={handleCapture}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  <span>{t.capturePhoto}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
