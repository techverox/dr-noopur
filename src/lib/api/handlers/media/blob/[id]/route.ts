import { NextRequest, NextResponse } from "next/server";
import { getMediaBlobFromFirestore } from "@/lib/services/mediaBlobService";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const blob = await getMediaBlobFromFirestore(id);

    if (!blob) {
      return NextResponse.json({ error: "Media blob not found" }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(blob.buffer), {
      status: 200,
      headers: {
        "Content-Type": blob.mimeType,
        "Content-Length": String(blob.buffer.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[api/media/blob GET] Error:", error);
    return NextResponse.json({ error: "Failed to load media" }, { status: 500 });
  }
}
