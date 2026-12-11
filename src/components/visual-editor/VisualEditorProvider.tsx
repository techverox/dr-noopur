"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import { usePathname } from "next/navigation";
import {
  ResolvedVisualOverride,
  UpsertVisualDraftInput,
  VisualImageConfig,
  VisualStyleConfig,
} from "@/types/visualEditor";
import {
  applySingleOverrideToElement,
  applyVisualOverridesToDom,
  captureOriginalSnapshot,
  findEditableImageTarget,
  findEditableTextTarget,
  getElementKey,
  getElementScopePath,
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
  href: string;
  initialStyle: VisualStyleConfig;
  style: VisualStyleConfig;
  rect: DOMRect;
}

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

  const commitActiveTextEdit = useCallback(
    async (targetState: ActiveTextState) => {
      const {
        el,
        elementKey,
        scopePath,
        initialText,
        isLink,
        href,
        initialStyle,
        style,
      } = targetState;
      el.removeAttribute("contenteditable");
      el.style.outline = "";
      el.style.outlineOffset = "";

      const newText = (el.innerText || "").trim();
      const newHref = isLink ? el.getAttribute("href") || href : undefined;
      const styleChanged =
        style.color !== initialStyle.color ||
        style.fontWeight !== initialStyle.fontWeight ||
        style.textAlign !== initialStyle.textAlign;

      if (newText !== initialText || (isLink && newHref !== href) || styleChanged) {
        const saved = await saveDraft({
          pagePath: scopePath,
          elementKey,
          type: isLink ? "link" : "text",
          text: newText,
          href: isLink ? newHref : undefined,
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
        return;
      }
      if (isInsideEditorUi(e.target as Element | null)) {
        return;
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
          label: textTarget.tagName === "A" ? "Edit Link / Text" : "Edit Text",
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
        const isLink = textTarget.tagName === "A";
        const href = isLink ? textTarget.getAttribute("href") || "" : "";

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

          {activeText.isLink && (
            <div className="flex items-center gap-1 pr-1.5 border-r border-slate-700">
              <Link2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              <input
                type="text"
                value={activeText.href}
                onChange={(e) => {
                  const val = e.target.value;
                  activeText.el.setAttribute("href", val);
                  setActiveText((prev) => (prev ? { ...prev, href: val } : null));
                }}
                placeholder="/path"
                className="w-28 bg-slate-800 border border-slate-600 rounded px-1.5 py-0.5 text-[11px] text-white focus:outline-none focus:border-rose-400"
              />
            </div>
          )}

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
