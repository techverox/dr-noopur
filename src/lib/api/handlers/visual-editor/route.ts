import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/rbac";
import { recordAuditLog } from "@/lib/services/auditLogService";
import { uploadMediaFile } from "@/lib/services/mediaService";
import {
  getVisualOverridesForPage,
  upsertVisualDraft,
  publishVisualChanges,
  discardVisualDrafts,
  resetVisualOverride,
  normalizePagePath,
} from "@/lib/services/visualEditorService";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

const imageConfigSchema = z.object({
  src: z.string().min(1),
  alt: z.string().optional(),
  objectFit: z.enum(["cover", "contain", "fill"]).optional(),
  objectPosition: z.string().optional(),
  width: z.string().optional(),
  height: z.string().optional(),
  scale: z.number().min(0.5).max(3).optional(),
  hidden: z.boolean().optional(),
});

const styleConfigSchema = z.object({
  color: z.string().optional(),
  backgroundColor: z.string().optional(),
  fontSize: z.string().optional(),
  fontWeight: z.string().optional(),
  textAlign: z.enum(["left", "center", "right", "justify"]).optional(),
});

const insertedSectionSchema = z.object({
  id: z.string().min(1),
  anchorKey: z.string().min(1),
  position: z.enum(["before", "after"]),
  html: z.string().min(1).max(300_000),
  label: z.string().optional(),
});

const sectionLayoutSchema = z.object({
  order: z.array(z.string()).optional(),
  removed: z.array(z.string()).optional(),
  inserted: z.array(insertedSectionSchema).optional(),
});

const draftItemSchema = z.object({
  pagePath: z.string().min(1),
  elementKey: z.string().min(1),
  type: z.enum(["text", "image", "link", "style", "section_layout"]),
  text: z.string().optional(),
  href: z.string().optional(),
  image: imageConfigSchema.optional(),
  style: styleConfigSchema.optional(),
  sectionLayout: sectionLayoutSchema.optional(),
});

const postActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("publish"),
    pagePath: z.string().optional(),
    elementKeys: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal("discard"),
    pagePath: z.string().optional(),
    elementKeys: z.array(z.string()).optional(),
  }),
  z.object({
    action: z.literal("reset"),
    pagePath: z.string().min(1),
    elementKey: z.string().min(1),
  }),
  z.object({
    action: z.literal("batch-draft"),
    items: z.array(draftItemSchema).min(1).max(100),
  }),
]);

/**
 * GET /api/visual-editor?page=/about&mode=published|draft
 * - mode=published (default): Publicly readable for live site rendering.
 * - mode=draft: Strictly requires admin `pages.edit` permission.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const pageParam = searchParams.get("page") || "/";
    const modeParam = searchParams.get("mode") === "draft" ? "draft" : "published";

    if (modeParam === "draft") {
      const guard = await requirePermission(request, "pages.edit");
      if (!guard.authorized) return guard.response!;
    }

    const pagePath = normalizePagePath(pageParam);
    const items = await getVisualOverridesForPage(pagePath, modeParam);
    const pendingDraftCount = items.filter((item) => item.hasDraftChanges).length;

    return NextResponse.json(
      {
        success: true,
        pagePath,
        mode: modeParam,
        pendingDraftCount,
        items,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch (error) {
    console.error("[/api/visual-editor GET] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to load visual overrides." },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/visual-editor
 * Saves a single element's draft override in Firestore `visual_overrides`.
 */
export async function PUT(request: NextRequest) {
  const guard = await requirePermission(request, "pages.edit");
  if (!guard.authorized) return guard.response!;

  try {
    const rawBody = await request.json();
    const parsed = draftItemSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid visual override payload.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const saved = await upsertVisualDraft({
      ...parsed.data,
      updatedBy: guard.user?.email || "admin",
    });

    return NextResponse.json({
      success: true,
      item: saved,
    });
  } catch (error) {
    console.error("[/api/visual-editor PUT] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to save draft change." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/visual-editor
 * Supports:
 * 1) Multipart image upload (stores image and optionally saves draft override)
 * 2) JSON actions: publish, discard, reset, batch-draft
 */
export async function POST(request: NextRequest) {
  const guard = await requirePermission(request, "pages.edit");
  if (!guard.authorized) return guard.response!;

  try {
    const contentType = request.headers.get("content-type") || "";

    // 1. Multipart Image Upload
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      const pagePath = (formData.get("pagePath") as string | null) || undefined;
      const elementKey = (formData.get("elementKey") as string | null) || undefined;
      const alt = (formData.get("alt") as string | null) || undefined;

      if (!file || typeof file === "string") {
        return NextResponse.json(
          { success: false, error: "Valid image file is required." },
          { status: 400 }
        );
      }

      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        return NextResponse.json(
          { success: false, error: `Unsupported image type: ${file.type}` },
          { status: 400 }
        );
      }

      if (file.size > MAX_UPLOAD_BYTES) {
        return NextResponse.json(
          { success: false, error: "Image file size must be 10MB or smaller." },
          { status: 400 }
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const uploadRes = await uploadMediaFile({
        buffer,
        fileName: file.name,
        mimeType: file.type,
        altText: alt || "",
        title: `Visual Editor Upload (${elementKey || "image"})`,
        uploadedBy: guard.user?.email || "admin",
      });

      if (!uploadRes.success || !uploadRes.item?.url) {
        return NextResponse.json(
          { success: false, error: uploadRes.error || "Image upload failed." },
          { status: 400 }
        );
      }

      const publicUrl = uploadRes.item.url;

      let savedItem = null;
      if (pagePath && elementKey) {
        savedItem = await upsertVisualDraft({
          pagePath,
          elementKey,
          type: "image",
          image: {
            src: publicUrl,
            alt,
          },
          updatedBy: guard.user?.email || "admin",
        });
      }

      return NextResponse.json({
        success: true,
        url: publicUrl,
        item: savedItem,
      });
    }

    // 2. JSON Actions (publish, discard, reset, batch-draft)
    const rawBody = await request.json();
    const parsed = postActionSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid visual editor action.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const payload = parsed.data;

    if (payload.action === "publish") {
      const result = await publishVisualChanges(
        payload.pagePath,
        payload.elementKeys,
        guard.user?.email
      );

      if (guard.user) {
        void recordAuditLog({
          actor: {
            uid: guard.user.uid,
            email: guard.user.email,
            displayName: guard.user.displayName || guard.user.email.split("@")[0],
            role: guard.user.role,
            roleName: guard.user.roleName,
          },
          action: "PUBLISH",
          resourceType: "page",
          resourceId: result.pagePath || "all",
          resourceTitle: `Visual Editor Publish (${result.pagePath || "All Pages"})`,
          summary: `Published ${result.publishedCount} visual override(s) to live site`,
          status: "success",
        }).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        action: "publish",
        ...result,
      });
    }

    if (payload.action === "discard") {
      const result = await discardVisualDrafts(payload.pagePath, payload.elementKeys);
      return NextResponse.json({
        success: true,
        action: "discard",
        ...result,
      });
    }

    if (payload.action === "reset") {
      const result = await resetVisualOverride(payload.pagePath, payload.elementKey);
      return NextResponse.json({
        success: true,
        action: "reset",
        ...result,
      });
    }

    if (payload.action === "batch-draft") {
      const savedItems = [];
      for (const item of payload.items) {
        const saved = await upsertVisualDraft({
          ...item,
          updatedBy: guard.user?.email || "admin",
        });
        savedItems.push(saved);
      }
      return NextResponse.json({
        success: true,
        action: "batch-draft",
        items: savedItems,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    console.error("[/api/visual-editor POST] Error:", error);
    return NextResponse.json(
      { success: false, error: "Visual editor operation failed." },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/visual-editor?page=/about&elementKey=...
 * Resets a specific element override back to its canonical default.
 */
export async function DELETE(request: NextRequest) {
  const guard = await requirePermission(request, "pages.edit");
  if (!guard.authorized) return guard.response!;

  try {
    const { searchParams } = new URL(request.url);
    const pagePath = searchParams.get("page");
    const elementKey = searchParams.get("elementKey");

    if (!pagePath || !elementKey) {
      return NextResponse.json(
        { success: false, error: "Both 'page' and 'elementKey' query parameters are required." },
        { status: 400 }
      );
    }

    const result = await resetVisualOverride(pagePath, elementKey);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("[/api/visual-editor DELETE] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to reset visual override." },
      { status: 500 }
    );
  }
}
