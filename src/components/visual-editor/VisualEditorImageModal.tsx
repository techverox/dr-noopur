"use client";

import React, { useState, useRef } from "react";
import {
  X,
  Upload,
  RotateCcw,
  EyeOff,
  Eye,
  Maximize2,
  Check,
  Loader2,
  Image as ImageIcon,
} from "lucide-react";
import { VisualImageConfig } from "@/types/visualEditor";

interface VisualEditorImageModalProps {
  initialConfig: VisualImageConfig;
  pagePath: string;
  elementKey: string;
  onClose: () => void;
  onSaveDraft: (config: VisualImageConfig) => Promise<void>;
  onResetOriginal: () => Promise<void>;
}

const POSITIONS = [
  { label: "Center", value: "center" },
  { label: "Top", value: "top" },
  { label: "Bottom", value: "bottom" },
  { label: "Left", value: "left" },
  { label: "Right", value: "right" },
];

export default function VisualEditorImageModal({
  initialConfig,
  pagePath,
  elementKey,
  onClose,
  onSaveDraft,
  onResetOriginal,
}: VisualEditorImageModalProps) {
  const [src, setSrc] = useState(initialConfig.src || "");
  const [alt, setAlt] = useState(initialConfig.alt || "");
  const [objectFit, setObjectFit] = useState<"cover" | "contain" | "fill">(
    initialConfig.objectFit || "cover"
  );
  const [objectPosition, setObjectPosition] = useState(
    initialConfig.objectPosition || "center"
  );
  const [width, setWidth] = useState(initialConfig.width || "");
  const [height, setHeight] = useState(initialConfig.height || "");
  const [hidden, setHidden] = useState(Boolean(initialConfig.hidden));
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (file: File) => {
    setError(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setIsUploading(false);
    }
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
      className="fixed inset-0 z-[99999] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-rose-400" />
            <span className="font-semibold text-sm">Edit Image</span>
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
        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Preview + Drag & Drop */}
          <div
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
            className={`relative w-full h-44 rounded-xl bg-slate-100 border-2 overflow-hidden flex items-center justify-center transition-colors ${
              isDragging ? "border-dashed border-[#88213B] bg-rose-50/60" : "border-slate-200"
            }`}
          >
            {hidden ? (
              <div className="text-center text-slate-400 text-xs space-y-1">
                <EyeOff className="w-6 h-6 mx-auto" />
                <p>Image Hidden (Deleted from view)</p>
              </div>
            ) : src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={alt || "Preview"}
                style={{ objectFit, objectPosition }}
                className="w-full h-full"
              />
            ) : (
              <span className="text-xs text-slate-400">No image selected</span>
            )}

            {isUploading && (
              <div className="absolute inset-0 bg-white/80 flex items-center justify-center gap-2 text-xs font-semibold text-slate-700">
                <Loader2 className="w-4 h-4 animate-spin text-[#88213B]" />
                <span>Uploading...</span>
              </div>
            )}
          </div>

          {/* Upload Button */}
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
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                hidden
                  ? "bg-amber-50 border-amber-300 text-amber-800"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{hidden ? "Show" : "Hide"}</span>
            </button>
          </div>

          {/* Direct URL & Alt Text */}
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Image URL
              </label>
              <input
                type="text"
                value={src}
                onChange={(e) => setSrc(e.target.value)}
                placeholder="/images/... or https://..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#88213B]"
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
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#88213B]"
              />
            </div>
          </div>

          {/* Fit, Focal Point & Resize */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Image Fit
              </label>
              <div className="flex rounded-lg border border-slate-200 overflow-hidden">
                {(["cover", "contain", "fill"] as const).map((fit) => (
                  <button
                    key={fit}
                    type="button"
                    onClick={() => setObjectFit(fit)}
                    className={`flex-1 py-1.5 text-[11px] font-semibold capitalize transition-colors ${
                      objectFit === fit
                        ? "bg-[#88213B] text-white"
                        : "bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {fit}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Focal Position
              </label>
              <select
                value={objectPosition}
                onChange={(e) => setObjectPosition(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:border-[#88213B]"
              >
                {POSITIONS.map((pos) => (
                  <option key={pos.value} value={pos.value}>
                    {pos.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Maximize2 className="w-3 h-3" />
                  <span>Height ({height || "Auto"})</span>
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
                value={parseInt(height, 10) || 280}
                onChange={(e) => setHeight(`${e.target.value}px`)}
                className="w-full accent-[#88213B]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Maximize2 className="w-3 h-3" />
                  <span>Width ({width || "Auto"})</span>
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
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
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
