import { ResolvedVisualOverride, SectionLayoutConfig } from "@/types/visualEditor";

export interface OriginalElementSnapshot {
  text?: string;
  href?: string | null;
  src?: string | null;
  srcset?: string | null;
  alt?: string | null;
  objectFit?: string;
  objectPosition?: string;
  width?: string;
  height?: string;
  transform?: string;
  transformOrigin?: string;
  display?: string;
  color?: string;
  backgroundColor?: string;
  fontSize?: string;
  fontWeight?: string;
  textAlign?: string;
}

const EDITABLE_TEXT_TAGS = new Set([
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "P",
  "SPAN",
  "A",
  "BUTTON",
  "LI",
  "LABEL",
  "BLOCKQUOTE",
  "FIGCAPTION",
  "TD",
  "TH",
  "STRONG",
  "EM",
]);

const SKIP_CONTAINER_SELECTORS = [
  "[data-ve-ui]",
  "script",
  "style",
  "noscript",
  "svg",
  "input",
  "textarea",
  "select",
];

export function isInsideEditorUi(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(el.closest("[data-ve-ui]"));
}

/**
 * Determines whether an element is inside global header/footer (`*`) or page-specific.
 */
export function getElementScopePath(el: Element, currentPagePath: string): string {
  if (el.closest("header") || el.closest("footer")) {
    return "*";
  }
  return currentPagePath;
}

/**
 * Generates a deterministic structural key for any DOM element.
 * Respects explicit `data-edit-key` if present.
 */
export function getElementKey(el: Element): string {
  const explicit = el.getAttribute("data-edit-key");
  if (explicit) return explicit;

  const parts: string[] = [];
  let current: Element | null = el;

  while (current && current !== document.body && current !== document.documentElement) {
    if (current.hasAttribute("data-ve-root")) break;

    const tag = current.tagName.toLowerCase();
    const id = current.getAttribute("id");

    // Use stable id if it doesn't look auto-generated
    if (id && !id.startsWith(":r") && !id.startsWith("radix-")) {
      parts.unshift(`${tag}#${id}`);
      break;
    }

    let index = 0;
    let sibling = current.previousElementSibling;
    while (sibling) {
      if (sibling.tagName === current.tagName && !sibling.hasAttribute("data-ve-ui")) {
        index++;
      }
      sibling = sibling.previousElementSibling;
    }

    parts.unshift(`${tag}:${index}`);
    current = current.parentElement;
  }

  return parts.join(">");
}

/**
 * Finds an element on the page matching a stored `elementKey`.
 */
export function findElementByKey(
  elementKey: string,
  scopePath: string
): Element | null {
  if (!elementKey) return null;

  // 1. Direct data-edit-key lookup
  const explicitMatch = document.querySelector(`[data-edit-key="${CSS.escape(elementKey)}"]`);
  if (explicitMatch) return explicitMatch;

  // 2. Structural path lookup (must start at [data-ve-root="true"] to match getElementKey)
  const segments = elementKey.split(">");
  const veRoot = document.querySelector('[data-ve-root="true"]');
  let root: Element | null = veRoot || document.body;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!root) return null;

    if (seg.includes("#")) {
      const id = seg.split("#")[1];
      const byId = document.getElementById(id);
      if (!byId) return null;
      root = byId;
      continue;
    }

    const [tag, idxStr] = seg.split(":");
    const targetIdx = Number(idxStr) || 0;
    const children: Element[] = Array.from(root.children).filter(
      (c) => c.tagName.toLowerCase() === tag && !c.hasAttribute("data-ve-ui")
    );
    root = children[targetIdx] || null;
  }

  if (!root || root === document.body || root === veRoot) return null;

  // Verify scope matches when global
  if (scopePath === "*" && !root.closest("header") && !root.closest("footer")) {
    return null;
  }

  return root;
}

/**
 * Checks if an element is a clean, editable text node container.
 */
export function findEditableTextTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!(rawTarget instanceof Element)) return null;
  if (isInsideEditorUi(rawTarget)) return null;
  for (const sel of SKIP_CONTAINER_SELECTORS) {
    if (rawTarget.closest(sel)) return null;
  }

  let current: Element | null = rawTarget;
  while (current && current !== document.body) {
    if (EDITABLE_TEXT_TAGS.has(current.tagName)) {
      const htmlEl = current as HTMLElement;
      const text = (htmlEl.innerText || "").trim();
      if (!text) {
        current = current.parentElement;
        continue;
      }

      // Avoid selecting huge wrapper spans/links that contain block-level cards
      const hasBlockChildren = Array.from(htmlEl.children).some((child) =>
        ["DIV", "SECTION", "ARTICLE", "UL", "OL", "GRID"].includes(child.tagName)
      );
      if (hasBlockChildren) {
        return null;
      }

      return htmlEl;
    }
    current = current.parentElement;
  }

  return null;
}

/**
 * Checks if the hovered/clicked target is an editable image.
 */
export function findEditableImageTarget(rawTarget: EventTarget | null): HTMLImageElement | null {
  if (!(rawTarget instanceof Element)) return null;
  if (isInsideEditorUi(rawTarget)) return null;

  if (rawTarget.tagName === "IMG") {
    return rawTarget as HTMLImageElement;
  }

  // Check if hovering over the direct container of an <img> (including when the <img> is hidden)
  const directImg = rawTarget.querySelector(":scope > img");
  if (directImg instanceof HTMLImageElement) {
    const rect = rawTarget.getBoundingClientRect();
    if (rect.width > 24 && rect.height > 24 && !rawTarget.querySelector("h1,h2,h3,section,article")) {
      return directImg;
    }
  }

  // Check if hovering over a sibling overlay inside an image container
  const parent = rawTarget.parentElement;
  if (parent) {
    const rect = parent.getBoundingClientRect();
    if (rect.width > 24 && rect.height > 24 && !parent.querySelector("h1,h2,h3,section,article")) {
      const img = parent.querySelector(":scope > img");
      if (img instanceof HTMLImageElement) {
        return img;
      }
    }
  }

  return null;
}

export function captureOriginalSnapshot(
  el: HTMLElement,
  originalsMap: WeakMap<Element, OriginalElementSnapshot>
): OriginalElementSnapshot {
  const existing = originalsMap.get(el);
  if (existing) return existing;

  const snap: OriginalElementSnapshot = {
    text: el.innerText,
    href: el.getAttribute("href"),
    color: el.style.color,
    backgroundColor: el.style.backgroundColor,
    fontSize: el.style.fontSize,
    fontWeight: el.style.fontWeight,
    textAlign: el.style.textAlign,
    display: el.style.display,
  };

  if (el instanceof HTMLImageElement) {
    snap.src = el.getAttribute("src");
    snap.srcset = el.getAttribute("srcset");
    snap.alt = el.getAttribute("alt");
    snap.objectFit = el.style.objectFit;
    snap.objectPosition = el.style.objectPosition;
    snap.width = el.style.width;
    snap.height = el.style.height;
    snap.transform = el.style.transform;
    snap.transformOrigin = el.style.transformOrigin;
  }

  originalsMap.set(el, snap);
  return snap;
}

export function restoreElementFromSnapshot(
  el: HTMLElement,
  originalsMap: WeakMap<Element, OriginalElementSnapshot>
): void {
  const snap = originalsMap.get(el);
  if (!snap) return;

  if (el instanceof HTMLImageElement) {
    if (snap.src !== undefined && snap.src !== null) el.setAttribute("src", snap.src);
    if (snap.srcset !== undefined) {
      if (snap.srcset === null) el.removeAttribute("srcset");
      else el.setAttribute("srcset", snap.srcset);
    }
    if (snap.alt !== undefined && snap.alt !== null) el.setAttribute("alt", snap.alt);
    el.style.objectFit = snap.objectFit || "";
    el.style.objectPosition = snap.objectPosition || "";
    el.style.width = snap.width || "";
    el.style.height = snap.height || "";
    el.style.transform = snap.transform || "";
    el.style.transformOrigin = snap.transformOrigin || "";
    el.style.display = snap.display || "";
  } else {
    if (snap.text !== undefined) el.innerText = snap.text;
    if (snap.href !== undefined) {
      if (snap.href === null) el.removeAttribute("href");
      else el.setAttribute("href", snap.href);
    }
  }

  el.style.color = snap.color || "";
  el.style.backgroundColor = snap.backgroundColor || "";
  el.style.fontSize = snap.fontSize || "";
  el.style.fontWeight = snap.fontWeight || "";
  el.style.textAlign = snap.textAlign || "";
  el.removeAttribute("data-ve-overridden");
}

export function applySingleOverrideToElement(
  el: HTMLElement,
  override: ResolvedVisualOverride,
  originalsMap: WeakMap<Element, OriginalElementSnapshot>
): void {
  captureOriginalSnapshot(el, originalsMap);

  if (el instanceof HTMLImageElement && override.image) {
    const imgCfg = override.image;
    if (imgCfg.hidden) {
      el.style.display = "none";
    } else {
      el.style.display = "";
    }
    if (imgCfg.src) {
      el.removeAttribute("srcset");
      el.setAttribute("src", imgCfg.src);
    }
    if (imgCfg.alt !== undefined) {
      el.setAttribute("alt", imgCfg.alt);
    }
    if (imgCfg.objectFit) {
      el.style.objectFit = imgCfg.objectFit;
    }
    if (imgCfg.objectPosition) {
      el.style.objectPosition = imgCfg.objectPosition;
    }
    const snap = originalsMap.get(el);
    if (imgCfg.width) {
      el.style.width = imgCfg.width;
    } else {
      el.style.width = snap?.width || "";
    }
    if (imgCfg.height) {
      el.style.height = imgCfg.height;
    } else {
      el.style.height = snap?.height || "";
    }
    if (imgCfg.scale !== undefined && imgCfg.scale !== 1) {
      if (el.parentElement && getComputedStyle(el.parentElement).overflow !== "hidden") {
        el.parentElement.style.overflow = "hidden";
      }
      el.style.transform = `scale(${imgCfg.scale})`;
      el.style.transformOrigin = imgCfg.objectPosition || "center";
    } else {
      el.style.transform = "";
      el.style.transformOrigin = "";
    }
  } else {
    if (override.text !== undefined && document.activeElement !== el) {
      el.innerText = override.text;
    }
    if (override.href !== undefined) {
      const anchor = el.tagName === "A" ? el : el.closest("a");
      if (anchor) {
        if (override.href) {
          anchor.setAttribute("href", override.href);
        }
      } else if (override.href) {
        el.setAttribute("data-ve-href", override.href);
        el.style.cursor = "pointer";
      } else {
        el.removeAttribute("data-ve-href");
      }
    }
  }

  if (override.style) {
    if (override.style.color) el.style.color = override.style.color;
    if (override.style.backgroundColor) el.style.backgroundColor = override.style.backgroundColor;
    if (override.style.fontSize) el.style.fontSize = override.style.fontSize;
    if (override.style.fontWeight) el.style.fontWeight = override.style.fontWeight;
    if (override.style.textAlign) el.style.textAlign = override.style.textAlign;
  }

  el.setAttribute("data-ve-overridden", override.hasDraftChanges ? "draft" : "published");
}

export function findEditableSectionTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!(rawTarget instanceof Element)) return null;
  if (isInsideEditorUi(rawTarget)) return null;

  const section = rawTarget.closest("main section, [data-ve-root] section");
  if (!(section instanceof HTMLElement)) return null;
  if (section.closest("header") || section.closest("footer")) return null;
  return section;
}

export function getSectionKey(sectionEl: HTMLElement): string {
  const insertedId = sectionEl.getAttribute("data-ve-inserted-id");
  if (insertedId) return `inserted:${insertedId}`;

  const id = sectionEl.getAttribute("id");
  if (id && !id.startsWith(":r") && !id.startsWith("radix-")) {
    return `section#${id}`;
  }
  return getElementKey(sectionEl);
}

export function getSectionLabel(sectionEl: HTMLElement): string {
  const heading = sectionEl.querySelector("h1, h2, h3");
  const text = (heading?.textContent || "").trim().replace(/\s+/g, " ");
  if (text) return text.length > 36 ? `${text.slice(0, 36)}…` : text;
  const id = sectionEl.getAttribute("id");
  if (id) return id;
  return "Page Section";
}

export function cleanSectionHtmlForClipboard(sectionEl: HTMLElement): string {
  const clone = sectionEl.cloneNode(true) as HTMLElement;
  clone.removeAttribute("data-ve-inserted-id");
  clone.removeAttribute("data-ve-section-removed");
  clone.removeAttribute("data-ve-overridden");
  clone.style.outline = "";
  clone.style.outlineOffset = "";
  clone.style.display = "";
  clone.querySelectorAll("[contenteditable]").forEach((el) => {
    el.removeAttribute("contenteditable");
  });
  clone.querySelectorAll("[data-ve-ui]").forEach((el) => el.remove());
  return clone.outerHTML;
}

export function findSectionByKey(sectionKey: string): HTMLElement | null {
  if (!sectionKey) return null;
  if (sectionKey.startsWith("inserted:")) {
    const id = sectionKey.slice("inserted:".length);
    const el = document.querySelector(`[data-ve-inserted-id="${CSS.escape(id)}"]`);
    return el instanceof HTMLElement ? el : null;
  }
  if (sectionKey.startsWith("section#")) {
    const id = sectionKey.slice("section#".length);
    const el = document.getElementById(id);
    return el instanceof HTMLElement ? el : null;
  }
  const el = findElementByKey(sectionKey, "");
  return el instanceof HTMLElement ? el : null;
}

export function applySectionLayoutToDom(layout: SectionLayoutConfig): void {
  const mainContainer =
    document.querySelector('[data-ve-root="true"] main') ||
    document.querySelector("main") ||
    document.querySelector('[data-ve-root="true"]');
  if (!(mainContainer instanceof HTMLElement)) return;

  // 1. Insert any copied/moved sections idempotently
  if (Array.isArray(layout.inserted)) {
    for (const item of layout.inserted) {
      if (document.querySelector(`[data-ve-inserted-id="${CSS.escape(item.id)}"]`)) {
        continue;
      }
      const anchor = findSectionByKey(item.anchorKey);
      const wrapper = document.createElement("div");
      wrapper.innerHTML = item.html.trim();
      const newSection = wrapper.firstElementChild;
      if (!(newSection instanceof HTMLElement)) continue;

      newSection.setAttribute("data-ve-inserted-id", item.id);
      if (anchor && anchor.parentElement) {
        if (item.position === "before") {
          anchor.parentElement.insertBefore(newSection, anchor);
        } else {
          anchor.parentElement.insertBefore(newSection, anchor.nextSibling);
        }
      } else {
        mainContainer.appendChild(newSection);
      }
    }
  }

  // 2. Apply removed state
  const removedSet = new Set(layout.removed || []);
  const allSections = Array.from(mainContainer.querySelectorAll(":scope > section")) as HTMLElement[];
  for (const sec of allSections) {
    const key = getSectionKey(sec);
    if (removedSet.has(key)) {
      sec.style.display = "none";
      sec.setAttribute("data-ve-section-removed", "true");
    } else if (sec.getAttribute("data-ve-section-removed") === "true") {
      sec.style.display = "";
      sec.removeAttribute("data-ve-section-removed");
    }
  }

  // 3. Reorder direct child sections if order is specified
  if (Array.isArray(layout.order) && layout.order.length > 0) {
    const byKey = new Map<string, HTMLElement>();
    for (const sec of allSections) {
      byKey.set(getSectionKey(sec), sec);
    }

    // Build target sequence: ordered keys first, then any remaining sections
    const orderedElements: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    for (const key of layout.order) {
      const el = byKey.get(key);
      if (el && !seen.has(el)) {
        orderedElements.push(el);
        seen.add(el);
      }
    }
    for (const sec of allSections) {
      if (!seen.has(sec)) {
        orderedElements.push(sec);
        seen.add(sec);
      }
    }

    // Only mutate DOM if order actually differs
    const currentOrder = Array.from(mainContainer.querySelectorAll(":scope > section"));
    const needsReorder = orderedElements.some((el, idx) => currentOrder[idx] !== el);
    if (needsReorder) {
      for (const el of orderedElements) {
        mainContainer.appendChild(el);
      }
    }
  }
}

export function applyVisualOverridesToDom(
  overrides: ResolvedVisualOverride[],
  originalsMap: WeakMap<Element, OriginalElementSnapshot>
): void {
  // Apply section layouts first so inserted/reordered sections exist before element overrides
  for (const override of overrides) {
    if (override.type === "section_layout" && override.sectionLayout) {
      applySectionLayoutToDom(override.sectionLayout);
    }
  }

  for (const override of overrides) {
    if (override.type === "section_layout") continue;
    const el = findElementByKey(override.elementKey, override.pagePath);
    if (el instanceof HTMLElement) {
      applySingleOverrideToElement(el, override, originalsMap);
    }
  }
}
