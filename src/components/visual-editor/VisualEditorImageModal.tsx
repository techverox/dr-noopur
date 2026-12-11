"use client";

import React, { useState, useRef } from "react";
import {
  X,
  Upload,
  RotateCcw,
  EyeOff,
  Eye,
  Check,
  Loader2,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  Move,
  ChevronDown,
  ChevronUp,
  Crosshair,
} from "lucide-react";
import { VisualImageConfig } from "@/types/visualEditor";
import { compressImageFile } from "@/lib/utils/compressImage";

interface VisualEditorImageModalProps {
  initialConfig: VisualImageConfig;
  pagePath: string;
  elementKey: string;
  containerSize?: { width: number; height: number };
  onClose: () => void;
  onSaveDraft: (config: VisualImageConfig) => Promise<void>;
  onResetOriginal: () => Promise<void>;
}

function parseObjectPosition(pos?: string): { x: number; y: number } {
  if (!pos) return { x: 50, y: 50 };
  const normalized = pos.trim().toLowerCase();
  if (normalized === "center") return { x: 50, y: 50 };
  if (normalized === "top") return { x: 50, y: 0 };
  if (normalized === "bottom") return { x: 50, y: 100 };
  if (normalized === "left") return { x: 0, y: 50 };
  if (normalized === "right") return { x: 100, y: 50 };

  const matches = normalized.match(/(-?\d+(?:\.\d+)?)%/g);
  if (matches && matches.length >= 2) {
    return {
      x: Math.min(100, Math.max(0, parseFloat(matches[0]))),
      y: Math.min(100, Math.max(0, parseFloat(matches[1]))),
    };
  }
  return { x: 50, y: 50 };
}

export default function VisualEditorImageModal({
  initialConfig,
  pagePath,
  elementKey,
  containerSize,
  onClose,
  onSaveDraft,
  onResetOriginal,
}: VisualEditorImageModalProps) {
  const initialPos = parseObjectPosition(initialConfig.objectPosition);

  const [src, setSrc] = useState(initialConfig.src || "");
  const [alt, setAlt] = useState(initialConfig.alt || "");
  const [objectFit, setObjectFit] = useState<"cover" | "contain" | "fill">(
    initialConfig.objectFit || "cover"
  );
  const [posX, setPosX] = useState(initialPos.x);
  const [posY, setPosY] = useState(initialPos.y);
  const [scale, setScale] = useState(initialConfig.scale || 1);
  const [width, setWidth] = useState(initialConfig.width || "");
  const [height, setHeight] = useState(initialConfig.height || "");
  const [hidden, setHidden] = useState(Boolean(initialConfig.hidden));
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string>("Optimizing & Uploading...");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const objectPosition = `${Math.round(posX)}% ${Math.round(posY)}%`;

  // Compute proportional preview box dimensions matching the real container on the page
  const targetW = containerSize?.width || 560;
  const targetH = containerSize?.height || 320;
  const aspectRatio = Math.max(0.4, Math.min(3.5, targetW / targetH));

  const clampScale = (val: number) =>
    Math.round(Math.min(2.5, Math.max(0.5, val)) * 100) / 100;

  const handleFileUpload = async (rawFile: File) => {
    setError(null);
    setIsUploading(true);
    setUploadStatus("Optimizing image...");
    try {
      const optimizedFile = await compressImageFile(rawFile, {
        maxDimension: 1920,
        quality: 0.86,
      });

      setUploadStatus("Uploading...");
      const formData = new FormData();
      formData.append("file", optimizedFile);
      formData.append("pagePath", pagePath);
      formData.append("elementKey", elementKey);
      if (alt) formData.append("alt", alt);

      const res = await fetch("/api/visual-editor", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Upload failed");
      }

      setSrc(data.url);
      if (hidden) setHidden(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setIsUploading(false);
    }
  };

  const handlePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hidden || !src) return;
    e.preventDefault();
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: posX,
      startY: posY,
    };
  };

  const handlePanMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current || !previewBoxRef.current) return;
    const rect = previewBoxRef.current.getBoundingClientRect();
    const dx = ((e.clientX - panStartRef.current.clientX) / Math.max(1, rect.width)) * 100;
    const dy = ((e.clientY - panStartRef.current.clientY) / Math.max(1, rect.height)) * 100;
    setPosX(Math.min(100, Math.max(0, Math.round(panStartRef.current.startX - dx))));
    setPosY(Math.min(100, Math.max(0, Math.round(panStartRef.current.startY - dy))));
  };

  const handlePanEnd = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (hidden || !src) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    setScale((prev) => clampScale(prev + delta));
  };

  const handleApply = async () => {
    setError(null);
    setIsSaving(true);
    try {
      await onSaveDraft({
        src,
        alt,
        objectFit,
        objectPosition,
        width: width.trim() || undefined,
        height: height.trim() || undefined,
        scale: scale !== 1 ? scale : undefined,
        hidden,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save image settings");
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    setIsSaving(true);
    try {
      await onResetOriginal();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset image");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-ve-ui="true"
      className="fixed inset-0 z-[99999] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="w-4 h-4 text-rose-400" />
            <span className="font-semibold text-sm">Edit Image</span>
            {containerSize && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                {containerSize.width} × {containerSize.height} px
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Interactive Container-Matched Preview */}
          <div className="bg-slate-100 rounded-xl p-3 border border-slate-200 flex flex-col items-center gap-2.5">
            <div
              ref={previewBoxRef}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFileUpload(file);
              }}
              onMouseDown={handlePanStart}
              onMouseMove={handlePanMove}
              onMouseUp={handlePanEnd}
              onMouseLeave={handlePanEnd}
              onWheel={handleWheelZoom}
              style={{
                aspectRatio: `${aspectRatio}`,
                maxHeight: "340px",
                width: aspectRatio >= 1 ? "100%" : "auto",
                height: aspectRatio < 1 ? "320px" : "auto",
              }}
              className={`relative rounded-lg bg-slate-200/70 border-2 overflow-hidden flex items-center justify-center transition-colors select-none ${
                isDragging
                  ? "border-dashed border-[#88213B] bg-rose-50/60"
                  : isPanning
                    ? "border-[#88213B] cursor-grabbing"
                    : src && !hidden
                      ? "border-slate-300 cursor-grab"
                      : "border-slate-200"
              }`}
            >
              {hidden ? (
                <div className="text-center text-slate-500 text-xs space-y-1.5 p-4">
                  <EyeOff className="w-7 h-7 mx-auto text-amber-500" />
                  <p className="font-semibold">Image Hidden</p>
                  <p className="text-[11px] text-slate-400">
                    Click &quot;Show Image&quot; or upload a new photo to restore.
                  </p>
                </div>
              ) : src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={src}
                  alt={alt || "Preview"}
                  draggable={false}
                  style={{
                    objectFit,
                    objectPosition,
                    width: width || "100%",
                    height: height || "100%",
                    transform: scale !== 1 ? `scale(${scale})` : undefined,
                    transformOrigin: objectPosition,
                  }}
                  className="pointer-events-none"
                />
              ) : (
                <span className="text-xs text-slate-400">Drop or upload an image</span>
              )}

              {src && !hidden && !isUploading && (
                <div className="absolute bottom-2 left-2 px-2 py-1 rounded-md bg-slate-900/70 text-white text-[10px] font-medium flex items-center gap-1 pointer-events-none">
                  <Move className="w-3 h-3" />
                  <span>Drag to move • Scroll to zoom</span>
                </div>
              )}

              {isUploading && (
                <div className="absolute inset-0 bg-white/85 flex items-center justify-center gap-2 text-xs font-semibold text-slate-700">
                  <Loader2 className="w-4 h-4 animate-spin text-[#88213B]" />
                  <span>{uploadStatus}</span>
                </div>
              )}
            </div>

            {/* Quick Floating Zoom & Center Bar */}
            {src && !hidden && (
              <div className="flex items-center justify-between w-full gap-3 px-1">
                <div className="flex items-center gap-1.5 flex-1">
                  <button
                    type="button"
                    title="Zoom Out"
                    onClick={() => setScale((s) => clampScale(s - 0.1))}
                    className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={50}
                    max={250}
                    step={5}
                    value={Math.round(scale * 100)}
                    onChange={(e) => setScale(Number(e.target.value) / 100)}
                    className="flex-1 accent-[#88213B]"
                  />
                  <button
                    type="button"
                    title="Zoom In"
                    onClick={() => setScale((s) => clampScale(s + 0.1))}
                    className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] font-bold text-slate-700 w-10 text-right">
                    {Math.round(scale * 100)}%
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setScale(1);
                    setPosX(50);
                    setPosY(50);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Center</span>
                </button>
              </div>
            )}
          </div>

          {/* Warning banner if custom width/height is shrinking the image */}
          {(width || height) && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Custom size active ({width || "Auto"} × {height || "Auto"}) — isse image container se chhoti ho sakti hai.
              </span>
              <button
                type="button"
                onClick={() => {
                  setWidth("");
                  setHeight("");
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0"
              >
                Fit Full Box (Auto)
              </button>
            </div>
          )}

          {/* Primary Actions: Upload + Hide/Show */}
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
            />
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#88213B] hover:bg-[#731930] text-white text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              <span>Upload New Image</span>
            </button>

            <button
              type="button"
              onClick={() => setHidden(!hidden)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                hidden
                  ? "bg-amber-50 border-amber-300 text-amber-800"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{hidden ? "Show Image" : "Hide Image"}</span>
            </button>
          </div>

          {/* Simple Frame Fit Pills */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              Image Frame Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: "cover" as const, label: "Fill Frame (Crop)" },
                { key: "contain" as const, label: "Show Full Image" },
                { key: "fill" as const, label: "Stretch to Fit" },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setObjectFit(item.key)}
                  className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-colors ${
                    objectFit === item.key
                      ? "bg-[#88213B] border-[#88213B] text-white"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Collapsible Advanced Options */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-semibold text-slate-700 transition-colors"
            >
              <span>Advanced Options (Resize Container, URL &amp; SEO Alt Text)</span>
              {showAdvanced ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {showAdvanced && (
              <div className="p-3.5 space-y-3 bg-white border-t border-slate-200">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Height ({height || "Auto"})
                      </label>
                      {height && (
                        <button
                          type="button"
                          onClick={() => setHeight("")}
                          className="text-[10px] font-semibold text-[#88213B] hover:underline"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={700}
                      step={10}
                      value={parseInt(height, 10) || targetH}
                      onChange={(e) => setHeight(`${e.target.value}px`)}
                      className="w-full accent-[#88213B]"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-semibold text-slate-600">
                        Width ({width || "Auto"})
                      </label>
                      {width && (
                        <button
                          type="button"
                          onClick={() => setWidth("")}
                          className="text-[10px] font-semibold text-[#88213B] hover:underline"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={parseInt(width, 10) || 100}
                      onChange={(e) => setWidth(`${e.target.value}%`)}
                      className="w-full accent-[#88213B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Image URL
                    </label>
                    <input
                      type="text"
                      value={src}
                      onChange={(e) => setSrc(e.target.value)}
                      placeholder="/images/... or https://..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#88213B]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Alt Text (SEO &amp; Accessibility)
                    </label>
                    <input
                      type="text"
                      value={alt}
                      onChange={(e) => setAlt(e.target.value)}
                      placeholder="Describe this image..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#88213B]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Original</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving || isUploading}
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Save Draft</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
