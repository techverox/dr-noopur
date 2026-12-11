"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ResolvedVisualOverride,
  SectionLayoutConfig,
  UpsertVisualDraftInput,
  VisualImageConfig,
  VisualStyleConfig,
} from "@/types/visualEditor";
import {
  applySectionLayoutToDom,
  applySingleOverrideToElement,
  applyVisualOverridesToDom,
  captureOriginalSnapshot,
  cleanSectionHtmlForClipboard,
  findEditableImageTarget,
  findEditableSectionTarget,
  findEditableTextTarget,
  getElementKey,
  getElementScopePath,
  getSectionKey,
  getSectionLabel,
  isInsideEditorUi,
  OriginalElementSnapshot,
  restoreElementFromSnapshot,
} from "@/lib/visual-editor/domUtils";
import VisualEditorImageModal from "./VisualEditorImageModal";
import VisualEditorToolbar from "./VisualEditorToolbar";
import {
  Link2,
  RotateCcw,
  Check,
  Type,
  Image as ImageIcon,
  Bold,
  AlignLeft,
  AlignCenter,
  AlignRight,
  ArrowUp,
  ArrowDown,
  Copy,
  Scissors,
  ClipboardPaste,
  Trash2,
  Layers,
} from "lucide-react";

interface VisualEditorContextValue {
  isEditMode: boolean;
  currentPagePath: string;
  overrides: ResolvedVisualOverride[];
  pendingDraftCount: number;
  isSaving: boolean;
  isPublishing: boolean;
  previewDevice: "desktop" | "mobile";
  setPreviewDevice: (device: "desktop" | "mobile") => void;
  publishAll: () => Promise<void>;
  discardAll: () => Promise<void>;
  refreshOverrides: () => Promise<void>;
  toastMessage: string | null;
}

const VisualEditorContext = createContext<VisualEditorContextValue>({
  isEditMode: false,
  currentPagePath: "/",
  overrides: [],
  pendingDraftCount: 0,
  isSaving: false,
  isPublishing: false,
  previewDevice: "desktop",
  setPreviewDevice: () => {},
  publishAll: async () => {},
  discardAll: async () => {},
  refreshOverrides: async () => {},
  toastMessage: null,
});

export function useVisualEditor() {
  return useContext(VisualEditorContext);
}

function normalizeClientPath(rawPathname: string): string {
  if (!rawPathname || rawPathname === "/edit" || rawPathname === "/edit/") {
    return "/";
  }
  if (rawPathname.startsWith("/edit/")) {
    return rawPathname.slice("/edit".length) || "/";
  }
  return rawPathname;
}

interface HoverTargetState {
  rect: DOMRect;
  kind: "text" | "image";
  label: string;
}

interface ActiveTextState {
  el: HTMLElement;
  elementKey: string;
  scopePath: string;
  initialText: string;
  isLink: boolean;
  initialHref: string;
  href: string;
  initialStyle: VisualStyleConfig;
  style: VisualStyleConfig;
  rect: DOMRect;
}

interface HoveredSectionState {
  el: HTMLElement;
  rect: DOMRect;
  key: string;
  label: string;
}

interface SectionClipboard {
  sourcePagePath: string;
  sectionKey: string;
  html: string;
  label: string;
  mode: "copy" | "cut";
}

const SECTION_CLIPBOARD_KEY = "ve_section_clipboard_v1";

interface ActiveImageState {
  el: HTMLImageElement;
  elementKey: string;
  scopePath: string;
  initialConfig: VisualImageConfig;
  containerSize?: { width: number; height: number };
}

export function VisualEditorProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const isAdminOrApi =
    pathname.startsWith("/admin") || pathname.startsWith("/api");
  const isEditMode =
    !isAdminOrApi && (pathname === "/edit" || pathname.startsWith("/edit/"));
  const currentPagePath = normalizeClientPath(pathname);

  const [overrides, setOverrides] = useState<ResolvedVisualOverride[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">(
    "desktop"
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [hoverTarget, setHoverTarget] = useState<HoverTargetState | null>(null);
  const [hoveredSection, setHoveredSection] = useState<HoveredSectionState | null>(null);
  const [sectionClipboard, setSectionClipboard] = useState<SectionClipboard | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = localStorage.getItem(SECTION_CLIPBOARD_KEY);
      return raw ? (JSON.parse(raw) as SectionClipboard) : null;
    } catch {
      return null;
    }
  });
  const [activeText, setActiveText] = useState<ActiveTextState | null>(null);
  const [activeImage, setActiveImage] = useState<ActiveImageState | null>(null);

  const originalsRef = useRef<WeakMap<Element, OriginalElementSnapshot>>(
    new WeakMap()
  );
  const activeTextRef = useRef<ActiveTextState | null>(null);
  activeTextRef.current = activeText;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const refreshOverrides = useCallback(async () => {
    if (isAdminOrApi) return;
    const mode = isEditMode ? "draft" : "published";
    const cacheKey = `ve_published_v1:${currentPagePath}`;

    // Clear stale overrides from previous route, then hydrate from localStorage if available
    if (!isEditMode && typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
          const parsed = JSON.parse(cached);
          setOverrides(Array.isArray(parsed) ? parsed : []);
        } else {
          setOverrides([]);
        }
      } catch {
        setOverrides([]);
      }
    } else {
      setOverrides([]);
    }

    try {
      const res = await fetch(
        `/api/visual-editor?page=${encodeURIComponent(currentPagePath)}&mode=${mode}&_t=${Date.now()}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.items)) {
        setOverrides(data.items);
        if (!isEditMode && typeof window !== "undefined") {
          try {
            localStorage.setItem(cacheKey, JSON.stringify(data.items));
          } catch {}
        }
      }
    } catch {
      // Fail silently so normal site never breaks
    }
  }, [isAdminOrApi, isEditMode, currentPagePath]);

  useEffect(() => {
    refreshOverrides();
  }, [refreshOverrides]);

  // Real-time cross-tab sync via BroadcastChannel & localStorage
  useEffect(() => {
    if (isAdminOrApi || isEditMode || typeof window === "undefined") return;

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("drn_visual_editor_sync");
      channel.onmessage = (event) => {
        if (event.data?.type === "VISUAL_EDITOR_PUBLISHED") {
          refreshOverrides();
        }
      };
    } catch {}

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "drn_visual_editor_sync_ts") {
        refreshOverrides();
      }
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      try {
        channel?.close();
      } catch {}
      window.removeEventListener("storage", handleStorage);
    };
  }, [isAdminOrApi, isEditMode, refreshOverrides]);

  // Apply overrides to DOM + watch for dynamic client renders
  useEffect(() => {
    if (isAdminOrApi || overrides.length === 0) return;

    const applyNow = () => {
      applyVisualOverridesToDom(overrides, originalsRef.current);
    };

    applyNow();

    let rafId: number | null = null;
    const observer = new MutationObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(applyNow);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isAdminOrApi, overrides]);

  const saveDraft = useCallback(
    async (input: UpsertVisualDraftInput): Promise<ResolvedVisualOverride | null> => {
      // 0ms Optimistic UI update
      const optimisticId = `opt:${input.pagePath}:${input.elementKey}`;
      const optimisticItem: ResolvedVisualOverride = {
        id: optimisticId,
        pagePath: input.pagePath,
        elementKey: input.elementKey,
        type: input.type,
        text: input.text,
        href: input.href,
        image: input.image,
        style: input.style,
        hasDraftChanges: true,
        isPublished: false,
        updatedAt: new Date().toISOString(),
      };

      setOverrides((prev) => {
        const idx = prev.findIndex(
          (item) =>
            item.pagePath === input.pagePath &&
            item.elementKey === input.elementKey
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...optimisticItem, id: next[idx].id };
          return next;
        }
        return [...prev, optimisticItem];
      });
      showToast("Draft saved");

      setIsSaving(true);
      try {
        const res = await fetch("/api/visual-editor", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to save draft");
        }
        const saved: ResolvedVisualOverride = data.item;
        setOverrides((prev) => {
          const idx = prev.findIndex(
            (item) =>
              item.id === saved.id ||
              (item.pagePath === saved.pagePath &&
                item.elementKey === saved.elementKey)
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = saved;
            return next;
          }
          return [...prev, saved];
        });
        return saved;
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Error saving draft");
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [showToast, currentPagePath]
  );

  const resetElement = useCallback(
    async (el: HTMLElement, scopePath: string, elementKey: string) => {
      setIsSaving(true);
      try {
        const res = await fetch(
          `/api/visual-editor?page=${encodeURIComponent(scopePath)}&elementKey=${encodeURIComponent(elementKey)}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          restoreElementFromSnapshot(el, originalsRef.current);
          setOverrides((prev) =>
            prev.filter(
              (item) =>
                !(item.pagePath === scopePath && item.elementKey === elementKey)
            )
          );
          try {
            localStorage.removeItem(`ve_published_v1:${currentPagePath}`);
            localStorage.setItem("drn_visual_editor_sync_ts", String(Date.now()));
          } catch {}
          showToast("Restored original");
          window.location.reload();
        }
      } finally {
        setIsSaving(false);
      }
    },
    [showToast, currentPagePath]
  );

  // Live-site click handler for custom data-ve-href links added via Visual Editor
  useEffect(() => {
    if (isEditMode || isAdminOrApi) return;

    const handleLiveCustomLink = (e: MouseEvent) => {
      const target = (e.target as Element | null)?.closest("[data-ve-href]");
      if (!target) return;
      const href = target.getAttribute("data-ve-href");
      if (!href) return;

      e.preventDefault();
      if (href.startsWith("http://") || href.startsWith("https://") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        window.open(href, "_blank", "noopener,noreferrer");
      } else {
        router.push(href);
      }
    };

    document.addEventListener("click", handleLiveCustomLink);
    return () => document.removeEventListener("click", handleLiveCustomLink);
  }, [isEditMode, isAdminOrApi, router]);

  const commitActiveTextEdit = useCallback(
    async (targetState: ActiveTextState) => {
      const {
        el,
        elementKey,
        scopePath,
        initialText,
        isLink,
        initialHref,
        href,
        initialStyle,
        style,
      } = targetState;
      el.removeAttribute("contenteditable");
      el.style.outline = "";
      el.style.outlineOffset = "";

      const newText = (el.innerText || "").trim();
      const trimmedHref = href.trim();
      const hrefChanged = trimmedHref !== initialHref.trim();
      const styleChanged =
        style.color !== initialStyle.color ||
        style.fontWeight !== initialStyle.fontWeight ||
        style.textAlign !== initialStyle.textAlign;

      if (newText !== initialText || hrefChanged || styleChanged) {
        const saved = await saveDraft({
          pagePath: scopePath,
          elementKey,
          type: isLink || hrefChanged ? "link" : "text",
          text: newText,
          href: hrefChanged || isLink ? trimmedHref : undefined,
          style: styleChanged ? style : undefined,
        });
        if (saved) {
          applySingleOverrideToElement(el, saved, originalsRef.current);
        }
      }
      setActiveText(null);
    },
    [saveDraft]
  );

  const getCurrentSectionLayout = useCallback((): SectionLayoutConfig => {
    const existing = overrides.find(
      (o) => o.type === "section_layout" && o.elementKey === "__page_sections__"
    );
    return existing?.sectionLayout ? { ...existing.sectionLayout } : {};
  }, [overrides]);

  const saveSectionLayoutDraft = useCallback(
    async (nextLayout: SectionLayoutConfig, message: string) => {
      applySectionLayoutToDom(nextLayout);
      await saveDraft({
        pagePath: currentPagePath,
        elementKey: "__page_sections__",
        type: "section_layout",
        sectionLayout: nextLayout,
      });
      setHoveredSection(null);
      showToast(message);
    },
    [currentPagePath, saveDraft, showToast]
  );

  const handleMoveSection = useCallback(
    async (sectionEl: HTMLElement, direction: "up" | "down") => {
      const parent = sectionEl.parentElement;
      if (!parent) return;
      const visibleSections = (Array.from(parent.querySelectorAll(":scope > section")) as HTMLElement[]).filter(
        (s) => s.style.display !== "none"
      );
      const idx = visibleSections.indexOf(sectionEl);
      if (idx === -1) return;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= visibleSections.length) {
        showToast(direction === "up" ? "Already at top" : "Already at bottom");
        return;
      }

      const allKeys = (Array.from(parent.querySelectorAll(":scope > section")) as HTMLElement[]).map(
        (s) => getSectionKey(s)
      );
      const keyA = getSectionKey(visibleSections[idx]);
      const keyB = getSectionKey(visibleSections[swapIdx]);
      const posA = allKeys.indexOf(keyA);
      const posB = allKeys.indexOf(keyB);
      if (posA === -1 || posB === -1) return;

      [allKeys[posA], allKeys[posB]] = [allKeys[posB], allKeys[posA]];
      const prev = getCurrentSectionLayout();
      await saveSectionLayoutDraft(
        { ...prev, order: allKeys },
        direction === "up" ? "Section moved up (Draft)" : "Section moved down (Draft)"
      );
    },
    [getCurrentSectionLayout, saveSectionLayoutDraft, showToast]
  );

  const handleCopyOrCutSection = useCallback(
    (sectionEl: HTMLElement, mode: "copy" | "cut") => {
      const clip: SectionClipboard = {
        sourcePagePath: currentPagePath,
        sectionKey: getSectionKey(sectionEl),
        html: cleanSectionHtmlForClipboard(sectionEl),
        label: getSectionLabel(sectionEl),
        mode,
      };
      setSectionClipboard(clip);
      try {
        localStorage.setItem(SECTION_CLIPBOARD_KEY, JSON.stringify(clip));
      } catch {}
      showToast(
        mode === "cut"
          ? `Cut "${clip.label}" — navigate anywhere & click Paste`
          : `Copied "${clip.label}" — navigate anywhere & click Paste`
      );
    },
    [currentPagePath, showToast]
  );

  const handleRemoveSection = useCallback(
    async (sectionEl: HTMLElement) => {
      const key = getSectionKey(sectionEl);
      const prev = getCurrentSectionLayout();
      const removed = Array.from(new Set([...(prev.removed || []), key]));
      const inserted = (prev.inserted || []).filter((item) => `inserted:${item.id}` !== key);
      await saveSectionLayoutDraft(
        { ...prev, removed, inserted },
        "Section removed (Draft)"
      );
    },
    [getCurrentSectionLayout, saveSectionLayoutDraft]
  );

  const handlePasteSection = useCallback(
    async (anchorSectionEl: HTMLElement, position: "before" | "after") => {
      if (!sectionClipboard) return;
      const anchorKey = getSectionKey(anchorSectionEl);
      const newId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const prev = getCurrentSectionLayout();
      const inserted = [
        ...(prev.inserted || []),
        {
          id: newId,
          anchorKey,
          position,
          html: sectionClipboard.html,
          label: sectionClipboard.label,
        },
      ];

      let removed = prev.removed || [];
      // If cutting within the same page, hide the original section
      if (sectionClipboard.mode === "cut" && sectionClipboard.sourcePagePath === currentPagePath) {
        removed = Array.from(new Set([...removed, sectionClipboard.sectionKey]));
      }

      await saveSectionLayoutDraft(
        { ...prev, inserted, removed },
        `Pasted "${sectionClipboard.label}" ${position} section (Draft)`
      );

      // If cutting from ANOTHER page, also mark the source section removed on that source page
      if (sectionClipboard.mode === "cut" && sectionClipboard.sourcePagePath !== currentPagePath) {
        try {
          const res = await fetch(
            `/api/visual-editor?page=${encodeURIComponent(sectionClipboard.sourcePagePath)}&mode=draft`
          );
          const data = await res.json();
          const sourceLayoutObj = Array.isArray(data.overrides)
            ? data.overrides.find((o: ResolvedVisualOverride) => o.elementKey === "__page_sections__")?.sectionLayout || {}
            : {};
          const sourceRemoved = Array.from(
            new Set([...(sourceLayoutObj.removed || []), sectionClipboard.sectionKey])
          );
          await fetch("/api/visual-editor", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "batch-draft",
              items: [
                {
                  pagePath: sectionClipboard.sourcePagePath,
                  elementKey: "__page_sections__",
                  type: "section_layout",
                  sectionLayout: { ...sourceLayoutObj, removed: sourceRemoved },
                },
              ],
            }),
          });
        } catch (err) {
          console.warn("[VisualEditor] Cross-page cut cleanup failed:", err);
        }
      }

      if (sectionClipboard.mode === "cut") {
        setSectionClipboard(null);
        try {
          localStorage.removeItem(SECTION_CLIPBOARD_KEY);
        } catch {}
      }
    },
    [sectionClipboard, getCurrentSectionLayout, currentPagePath, saveSectionLayoutDraft]
  );

  // Interactive hover & click handlers — active ONLY in Edit Mode
  useEffect(() => {
    if (!isEditMode) {
      setHoverTarget(null);
      setActiveText(null);
      setActiveImage(null);
      return;
    }

    let rafId: number | null = null;
    let lastMouseEvent: MouseEvent | null = null;

    const processMouseMove = () => {
      rafId = null;
      const e = lastMouseEvent;
      if (!e) return;

      if (activeImage) {
        setHoverTarget(null);
        setHoveredSection(null);
        return;
      }
      if (isInsideEditorUi(e.target as Element | null)) {
        return;
      }

      const secTarget = findEditableSectionTarget(e.target);
      if (secTarget) {
        setHoveredSection({
          el: secTarget,
          rect: secTarget.getBoundingClientRect(),
          key: getSectionKey(secTarget),
          label: getSectionLabel(secTarget),
        });
      } else {
        setHoveredSection(null);
      }

      if (activeTextRef.current && e.target === activeTextRef.current.el) {
        setHoverTarget(null);
        return;
      }

      const imgTarget = findEditableImageTarget(e.target);
      if (imgTarget) {
        const isHidden = imgTarget.style.display === "none";
        const imgRect = imgTarget.getBoundingClientRect();
        const rect =
          isHidden || imgRect.width < 4 || imgRect.height < 4
            ? imgTarget.parentElement?.getBoundingClientRect() || imgRect
            : imgRect;

        setHoverTarget({
          rect,
          kind: "image",
          label: isHidden ? "Edit Hidden Image" : "Edit Image",
        });
        return;
      }

      const textTarget = findEditableTextTarget(e.target);
      if (textTarget) {
        setHoverTarget({
          rect: textTarget.getBoundingClientRect(),
          kind: "text",
          label:
            textTarget.tagName === "A" || textTarget.closest("a")
              ? "Edit Link / Text"
              : "Edit Text / Add Link",
        });
        return;
      }

      setHoverTarget(null);
    };

    const handleMouseMove = (e: MouseEvent) => {
      lastMouseEvent = e;
      if (rafId === null) {
        rafId = requestAnimationFrame(processMouseMove);
      }
    };

    const handleClick = (e: MouseEvent) => {
      if (isInsideEditorUi(e.target as Element | null)) return;

      // Commit previous text edit if clicking elsewhere
      if (
        activeTextRef.current &&
        e.target !== activeTextRef.current.el &&
        !activeTextRef.current.el.contains(e.target as Node)
      ) {
        commitActiveTextEdit(activeTextRef.current);
      }

      const imgTarget = findEditableImageTarget(e.target);
      if (imgTarget) {
        e.preventDefault();
        e.stopPropagation();
        captureOriginalSnapshot(imgTarget, originalsRef.current);
        const scopePath = getElementScopePath(imgTarget, currentPagePath);
        const elementKey = getElementKey(imgTarget);
        const containerEl = imgTarget.parentElement || imgTarget;
        const cRect = containerEl.getBoundingClientRect();
        const scaleMatch = imgTarget.style.transform.match(/scale\(([\d.]+)\)/);
        const parsedScale = scaleMatch ? parseFloat(scaleMatch[1]) : 1;

        setHoverTarget(null);
        setActiveImage({
          el: imgTarget,
          elementKey,
          scopePath,
          containerSize: {
            width: Math.max(100, Math.round(cRect.width)),
            height: Math.max(80, Math.round(cRect.height)),
          },
          initialConfig: {
            src: imgTarget.getAttribute("src") || "",
            alt: imgTarget.getAttribute("alt") || "",
            objectFit:
              (imgTarget.style.objectFit as "cover" | "contain" | "fill") ||
              "cover",
            objectPosition: imgTarget.style.objectPosition || "center",
            width: imgTarget.style.width || "",
            height: imgTarget.style.height || "",
            scale: Number.isFinite(parsedScale) ? parsedScale : 1,
            hidden: imgTarget.style.display === "none",
          },
        });
        return;
      }

      const textTarget = findEditableTextTarget(e.target);
      if (textTarget) {
        e.preventDefault();
        e.stopPropagation();

        if (activeTextRef.current?.el === textTarget) return;

        captureOriginalSnapshot(textTarget, originalsRef.current);
        const scopePath = getElementScopePath(textTarget, currentPagePath);
        const elementKey = getElementKey(textTarget);
        const closestAnchor = textTarget.tagName === "A" ? textTarget : textTarget.closest("a");
        const isLink = Boolean(closestAnchor);
        const href = closestAnchor
          ? closestAnchor.getAttribute("href") || ""
          : textTarget.getAttribute("data-ve-href") || "";

        textTarget.setAttribute("contenteditable", "true");
        textTarget.style.outline = "2px solid #88213B";
        textTarget.style.outlineOffset = "3px";
        textTarget.focus();

        const currentStyle: VisualStyleConfig = {
          color: textTarget.style.color || "",
          fontWeight: textTarget.style.fontWeight || "",
          textAlign: (textTarget.style.textAlign as VisualStyleConfig["textAlign"]) || undefined,
        };

        setHoverTarget(null);
        setActiveText({
          el: textTarget,
          elementKey,
          scopePath,
          initialText: (textTarget.innerText || "").trim(),
          isLink,
          initialHref: href,
          href,
          initialStyle: currentStyle,
          style: { ...currentStyle },
          rect: textTarget.getBoundingClientRect(),
        });
        return;
      }

      // Block normal link navigation inside /edit unless clicking editor UI
      const anchor = (e.target as Element | null)?.closest("a");
      if (anchor) {
        e.preventDefault();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!activeTextRef.current) return;
      if (e.key === "Escape") {
        e.preventDefault();
        const { el, initialText } = activeTextRef.current;
        el.innerText = initialText;
        el.removeAttribute("contenteditable");
        el.style.outline = "";
        el.style.outlineOffset = "";
        setActiveText(null);
      } else if (
        e.key === "Enter" &&
        !e.shiftKey &&
        !["P", "BLOCKQUOTE", "LI"].includes(activeTextRef.current.el.tagName)
      ) {
        e.preventDefault();
        commitActiveTextEdit(activeTextRef.current);
      }
    };

    const handleScroll = () => {
      setHoverTarget(null);
      setHoveredSection(null);
      if (activeTextRef.current) {
        setActiveText((prev) =>
          prev ? { ...prev, rect: prev.el.getBoundingClientRect() } : null
        );
      }
    };

    document.addEventListener("mousemove", handleMouseMove, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", handleScroll, true);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener("mousemove", handleMouseMove, true);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [isEditMode, currentPagePath, activeImage, commitActiveTextEdit]);

  const publishAll = useCallback(async () => {
    setIsPublishing(true);
    try {
      // Commit any currently focused inline text edit before publishing
      if (activeTextRef.current) {
        await commitActiveTextEdit(activeTextRef.current);
      }

      const res = await fetch("/api/visual-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "publish",
          pagePath: currentPagePath,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        await refreshOverrides();
        // Update localStorage + broadcast to any open live tabs immediately
        try {
          localStorage.removeItem(`ve_published_v1:${currentPagePath}`);
          localStorage.setItem("drn_visual_editor_sync_ts", String(Date.now()));
          const channel = new BroadcastChannel("drn_visual_editor_sync");
          channel.postMessage({
            type: "VISUAL_EDITOR_PUBLISHED",
            pagePath: currentPagePath,
          });
          channel.close();
        } catch {}
        showToast(`Published ${data.publishedCount || 0} change(s) live!`);
      } else {
        showToast(data.error || "Publish failed");
      }
    } finally {
      setIsPublishing(false);
    }
  }, [currentPagePath, refreshOverrides, showToast, commitActiveTextEdit]);

  const discardAll = useCallback(async () => {
    setIsSaving(true);
    try {
      const res = await fetch("/api/visual-editor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "discard",
          pagePath: currentPagePath,
        }),
      });
      if (res.ok) {
        window.location.reload();
      }
    } finally {
      setIsSaving(false);
    }
  }, [currentPagePath]);

  const pendingDraftCount = overrides.filter((o) => o.hasDraftChanges).length;

  return (
    <VisualEditorContext.Provider
      value={{
        isEditMode,
        currentPagePath,
        overrides,
        pendingDraftCount,
        isSaving,
        isPublishing,
        previewDevice,
        setPreviewDevice,
        publishAll,
        discardAll,
        refreshOverrides,
        toastMessage,
      }}
    >
      <VisualEditorToolbar />
      <div
        data-ve-root="true"
        className={`${isEditMode ? "pt-14 " : ""}${
          isEditMode && previewDevice === "mobile"
            ? "max-w-[430px] mx-auto shadow-2xl border-x border-slate-300 min-h-screen bg-white overflow-x-hidden transition-all"
            : ""
        }`}
      >
        {children}
      </div>

      {/* Section Hover Outline & Action Bar (Edit Mode only) */}
      {isEditMode && hoveredSection && !activeImage && (
        <>
          <div
            data-ve-ui="true"
            style={{
              position: "fixed",
              top: Math.max(56, hoveredSection.rect.top),
              left: Math.max(0, hoveredSection.rect.left),
              width: hoveredSection.rect.width,
              height: Math.min(
                hoveredSection.rect.height,
                Math.max(40, window.innerHeight - Math.max(56, hoveredSection.rect.top))
              ),
              pointerEvents: "none",
              zIndex: 99988,
            }}
            className="border-2 border-dashed border-[#88213B]/45"
          />
          <div
            data-ve-ui="true"
            style={{
              position: "fixed",
              top: Math.max(60, hoveredSection.rect.top + 8),
              right: Math.max(12, window.innerWidth - hoveredSection.rect.right + 8),
              zIndex: 99993,
            }}
            className="flex flex-wrap items-center gap-1 bg-slate-950/95 text-white px-2.5 py-1.5 rounded-xl shadow-xl border border-slate-700 text-[11px] font-semibold backdrop-blur-xs"
          >
            <span className="inline-flex items-center gap-1 pr-2 mr-1 border-r border-slate-700 text-rose-300 max-w-[160px] truncate">
              <Layers className="w-3 h-3 shrink-0" />
              <span className="truncate">{hoveredSection.label}</span>
            </span>

            <button
              type="button"
              title="Move Section Up"
              onClick={() => handleMoveSection(hoveredSection.el, "up")}
              className="p-1 rounded-md hover:bg-slate-800 text-slate-200 hover:text-white transition-colors"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Move Section Down"
              onClick={() => handleMoveSection(hoveredSection.el, "down")}
              className="p-1 rounded-md hover:bg-slate-800 text-slate-200 hover:text-white transition-colors"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title="Copy Section"
              onClick={() => handleCopyOrCutSection(hoveredSection.el, "copy")}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md hover:bg-slate-800 text-slate-200 hover:text-white transition-colors"
            >
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </button>

            <button
              type="button"
              title="Cut Section (Move to another position/page)"
              onClick={() => handleCopyOrCutSection(hoveredSection.el, "cut")}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md hover:bg-slate-800 text-amber-300 hover:text-amber-200 transition-colors"
            >
              <Scissors className="w-3 h-3" />
              <span>Cut</span>
            </button>

            {sectionClipboard && (
              <>
                <button
                  type="button"
                  title={`Paste "${sectionClipboard.label}" Above`}
                  onClick={() => handlePasteSection(hoveredSection.el, "before")}
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-emerald-600/90 hover:bg-emerald-500 text-white transition-colors"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Paste ↑</span>
                </button>
                <button
                  type="button"
                  title={`Paste "${sectionClipboard.label}" Below`}
                  onClick={() => handlePasteSection(hoveredSection.el, "after")}
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-emerald-600/90 hover:bg-emerald-500 text-white transition-colors"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Paste ↓</span>
                </button>
              </>
            )}

            <button
              type="button"
              title="Remove Section"
              onClick={() => handleRemoveSection(hoveredSection.el)}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md hover:bg-red-600/80 text-red-300 hover:text-white transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              <span>Remove</span>
            </button>
          </div>
        </>
      )}

      {/* Hover Highlight Box (Edit Mode only) */}
      {isEditMode && hoverTarget && (
        <div
          data-ve-ui="true"
          style={{
            position: "fixed",
            top: hoverTarget.rect.top - 2,
            left: hoverTarget.rect.left - 2,
            width: hoverTarget.rect.width + 4,
            height: hoverTarget.rect.height + 4,
            pointerEvents: "none",
            zIndex: 99990,
          }}
          className={`rounded border-2 border-dashed ${
            hoverTarget.kind === "image"
              ? "border-sky-500 bg-sky-500/5"
              : "border-[#D84C70] bg-[#D84C70]/5"
          }`}
        >
          <span
            className={`absolute -top-6 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold text-white shadow-sm ${
              hoverTarget.kind === "image" ? "bg-sky-600" : "bg-[#88213B]"
            }`}
          >
            {hoverTarget.kind === "image" ? (
              <ImageIcon className="w-3 h-3" />
            ) : (
              <Type className="w-3 h-3" />
            )}
            {hoverTarget.label}
          </span>
        </div>
      )}

      {/* Floating Inline Text Toolbar (when editing text) */}
      {isEditMode && activeText && (
        <div
          data-ve-ui="true"
          style={{
            position: "fixed",
            top: Math.max(60, activeText.rect.top - 50),
            left: Math.max(12, Math.min(window.innerWidth - 460, activeText.rect.left)),
            zIndex: 99995,
          }}
          className="flex flex-wrap items-center gap-1.5 bg-slate-900 text-white px-2.5 py-1.5 rounded-xl shadow-xl border border-slate-700 text-xs"
        >
          {/* Style Controls: Bold, Align, Color */}
          <div className="flex items-center gap-1 pr-1.5 border-r border-slate-700">
            <button
              type="button"
              onClick={() => {
                const nextWeight = activeText.style.fontWeight === "700" ? "400" : "700";
                activeText.el.style.fontWeight = nextWeight;
                setActiveText((prev) =>
                  prev ? { ...prev, style: { ...prev.style, fontWeight: nextWeight } } : null
                );
              }}
              className={`p-1 rounded hover:bg-slate-800 ${
                activeText.style.fontWeight === "700" ? "bg-slate-700 text-rose-300" : "text-slate-300"
              }`}
              title="Toggle Bold"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>

            {(
              [
                { align: "left", Icon: AlignLeft },
                { align: "center", Icon: AlignCenter },
                { align: "right", Icon: AlignRight },
              ] as const
            ).map(({ align, Icon }) => (
              <button
                key={align}
                type="button"
                onClick={() => {
                  activeText.el.style.textAlign = align;
                  setActiveText((prev) =>
                    prev ? { ...prev, style: { ...prev.style, textAlign: align } } : null
                  );
                }}
                className={`p-1 rounded hover:bg-slate-800 ${
                  activeText.style.textAlign === align ? "bg-slate-700 text-rose-300" : "text-slate-300"
                }`}
                title={`Align ${align}`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}

            <input
              type="color"
              title="Text Color"
              value={activeText.style.color?.startsWith("#") ? activeText.style.color : "#0f172a"}
              onChange={(e) => {
                const color = e.target.value;
                activeText.el.style.color = color;
                setActiveText((prev) =>
                  prev ? { ...prev, style: { ...prev.style, color } } : null
                );
              }}
              className="w-5 h-5 rounded cursor-pointer border border-slate-600 bg-transparent p-0"
            />
          </div>

          {/* Universal Link URL Input (works on links, buttons, and any text element) */}
          <div className="flex items-center gap-1 pr-1.5 border-r border-slate-700">
            <Link2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
            <input
              type="text"
              value={activeText.href}
              onChange={(e) => {
                const val = e.target.value;
                const anchor =
                  activeText.el.tagName === "A"
                    ? activeText.el
                    : activeText.el.closest("a");
                if (anchor) {
                  anchor.setAttribute("href", val);
                } else if (val.trim()) {
                  activeText.el.setAttribute("data-ve-href", val);
                } else {
                  activeText.el.removeAttribute("data-ve-href");
                }
                setActiveText((prev) => (prev ? { ...prev, href: val } : null));
              }}
              placeholder="Add/Edit link (/path or https://...)"
              className="w-40 bg-slate-800 border border-slate-600 rounded px-1.5 py-0.5 text-[11px] text-white focus:outline-none focus:border-rose-400"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              resetElement(activeText.el, activeText.scopePath, activeText.elementKey).then(
                () => {
                  activeText.el.removeAttribute("contenteditable");
                  activeText.el.style.outline = "";
                  setActiveText(null);
                }
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-800 text-slate-300 hover:text-white text-[11px] font-medium"
            title="Reset to original text"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={() => commitActiveTextEdit(activeText)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
          >
            <Check className="w-3 h-3" />
            <span>Done</span>
          </button>
        </div>
      )}

      {/* Image Editor Modal */}
      {isEditMode && activeImage && (
        <VisualEditorImageModal
          initialConfig={activeImage.initialConfig}
          pagePath={activeImage.scopePath}
          elementKey={activeImage.elementKey}
          containerSize={activeImage.containerSize}
          onClose={() => setActiveImage(null)}
          onSaveDraft={async (cfg) => {
            const saved = await saveDraft({
              pagePath: activeImage.scopePath,
              elementKey: activeImage.elementKey,
              type: "image",
              image: cfg,
            });
            if (saved) {
              applySingleOverrideToElement(
                activeImage.el,
                saved,
                originalsRef.current
              );
            }
          }}
          onResetOriginal={async () => {
            await resetElement(
              activeImage.el,
              activeImage.scopePath,
              activeImage.elementKey
            );
          }}
        />
      )}

      {/* Toast Notification (Edit Mode only) */}
      {isEditMode && toastMessage && (
        <div
          data-ve-ui="true"
          className="fixed bottom-5 right-5 z-[99999] bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg border border-slate-700"
        >
          {toastMessage}
        </div>
      )}
    </VisualEditorContext.Provider>
  );
}
