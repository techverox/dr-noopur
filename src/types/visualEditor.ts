/**
 * Types for the Live Visual Editor & Firestore `visual_overrides` collection.
 * Supports safe Draft -> Publish workflow across all public website routes.
 */

export type VisualOverrideType = "text" | "image" | "link" | "style";

export type VisualEditorMode = "published" | "draft";

export interface VisualImageConfig {
  src: string;
  alt?: string;
  objectFit?: "cover" | "contain" | "fill";
  objectPosition?: string;
  width?: string;
  height?: string;
  scale?: number;
  hidden?: boolean;
}

export interface VisualStyleConfig {
  color?: string;
  backgroundColor?: string;
  fontSize?: string;
  fontWeight?: string;
  textAlign?: "left" | "center" | "right" | "justify";
}

export interface VisualOverrideItem {
  id: string;
  pagePath: string; // e.g., "/", "/about", "/contact", or "*" for global navbar/footer
  elementKey: string; // Deterministic selector or explicit data-edit-key
  type: VisualOverrideType;

  // Draft values (visible only inside /edit)
  draftText?: string;
  draftHref?: string;
  draftImage?: VisualImageConfig;
  draftStyle?: VisualStyleConfig;

  // Published values (live for all visitors)
  publishedText?: string;
  publishedHref?: string;
  publishedImage?: VisualImageConfig;
  publishedStyle?: VisualStyleConfig;

  hasDraftChanges: boolean;
  isPublished: boolean;
  updatedAt: string;
  publishedAt?: string;
  updatedBy?: string;
}

/**
 * Projected override returned to the client depending on mode ("published" vs "draft").
 */
export interface ResolvedVisualOverride {
  id: string;
  pagePath: string;
  elementKey: string;
  type: VisualOverrideType;
  text?: string;
  href?: string;
  image?: VisualImageConfig;
  style?: VisualStyleConfig;
  hasDraftChanges: boolean;
  isPublished: boolean;
  updatedAt: string;
  publishedAt?: string;
}

export interface UpsertVisualDraftInput {
  pagePath: string;
  elementKey: string;
  type: VisualOverrideType;
  text?: string;
  href?: string;
  image?: VisualImageConfig;
  style?: VisualStyleConfig;
  updatedBy?: string;
}
