"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  Monitor,
  Smartphone,
  UploadCloud,
  Trash2,
  ExternalLink,
  LayoutDashboard,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { useVisualEditor } from "./VisualEditorProvider";

const EDITABLE_PAGES = [
  { label: "Home Page", path: "/" },
  { label: "About Doctor", path: "/about" },
  { label: "Professional Journey", path: "/about/journey" },
  { label: "Breast Conditions", path: "/breast-conditions" },
  { label: "Screening & Diagnosis", path: "/screening-diagnosis" },
  { label: "Treatments & Surgery", path: "/treatments" },
  { label: "Patient Education", path: "/patient-education" },
  { label: "Appointments", path: "/appointments" },
  { label: "Contact", path: "/contact" },
  { label: "Services", path: "/services" },
  { label: "Blog", path: "/blog" },
  { label: "FAQs", path: "/faq" },
  { label: "Patient Guide", path: "/patient-guide" },
  { label: "Patient Resources", path: "/patient-resources" },
  { label: "Case Studies", path: "/case-studies" },
  { label: "Portfolio", path: "/portfolio" },
  { label: "Medical Disclaimer", path: "/medical-disclaimer" },
  { label: "Privacy Policy", path: "/privacy-policy" },
  { label: "Terms & Conditions", path: "/terms-and-conditions" },
];

export default function VisualEditorToolbar() {
  const router = useRouter();
  const {
    isEditMode,
    currentPagePath,
    pendingDraftCount,
    isSaving,
    isPublishing,
    previewDevice,
    setPreviewDevice,
    publishAll,
    discardAll,
  } = useVisualEditor();

  if (!isEditMode) return null;

  const handlePageSelect = (targetPath: string) => {
    const editTarget = targetPath === "/" ? "/edit" : `/edit${targetPath}`;
    router.push(editTarget);
  };

  const selectedValue = EDITABLE_PAGES.some((p) => p.path === currentPagePath)
    ? currentPagePath
    : "";

  return (
    <div
      data-ve-ui="true"
      className="fixed top-0 left-0 right-0 z-[99998] h-14 bg-slate-950 text-white border-b border-slate-800 shadow-lg px-3 sm:px-5 flex items-center justify-between gap-2"
    >
      {/* Left: Brand + Page Switcher */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#88213B] text-white text-xs font-bold shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-rose-200" />
          <span>Visual Editor</span>
        </div>

        <select
          aria-label="Select page to edit"
          value={selectedValue}
          onChange={(e) => {
            if (e.target.value) handlePageSelect(e.target.value);
          }}
          className="bg-slate-900 border border-slate-700 text-white text-xs font-medium rounded-lg px-2.5 py-1.5 max-w-[160px] sm:max-w-[220px] focus:outline-none focus:border-rose-400"
        >
          {!selectedValue && (
            <option value="">{currentPagePath}</option>
          )}
          {EDITABLE_PAGES.map((page) => (
            <option key={page.path} value={page.path}>
              {page.label} ({page.path})
            </option>
          ))}
        </select>

        <span className="hidden lg:inline-block text-[11px] text-slate-400 truncate">
          Click any text or image on the page to edit
        </span>
      </div>

      {/* Center: Device Preview Switch */}
      <div className="hidden md:flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
        <button
          type="button"
          onClick={() => setPreviewDevice("desktop")}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
            previewDevice === "desktop"
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>Desktop</span>
        </button>
        <button
          type="button"
          onClick={() => setPreviewDevice("mobile")}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
            previewDevice === "mobile"
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Mobile</span>
        </button>
      </div>

      {/* Right: Draft Status, Discard, Publish, Exit */}
      <div className="flex items-center gap-2 shrink-0">
        {isSaving ? (
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
            <Loader2 className="w-3 h-3 animate-spin" />
            Saving...
          </span>
        ) : pendingDraftCount > 0 ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10.5px] font-bold">
            {pendingDraftCount} Draft{pendingDraftCount > 1 ? "s" : ""}
          </span>
        ) : (
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Live Synced
          </span>
        )}

        {pendingDraftCount > 0 && (
          <button
            type="button"
            disabled={isSaving || isPublishing}
            onClick={discardAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-950 hover:text-red-200 border border-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
            title="Discard unpublished drafts on this page"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Discard</span>
          </button>
        )}

        <button
          type="button"
          disabled={isPublishing || isSaving}
          onClick={publishAll}
          className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition-colors disabled:opacity-50"
        >
          {isPublishing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <UploadCloud className="w-3.5 h-3.5" />
          )}
          <span>Publish Live</span>
        </button>

        <Link
          href={currentPagePath}
          target="_blank"
          rel="noopener noreferrer"
          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          title="Open live website page"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Live</span>
        </Link>

        <Link
          href="/admin"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
          title="Back to Admin Dashboard"
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Admin</span>
        </Link>
      </div>
    </div>
  );
}
