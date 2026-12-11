import crypto from "crypto";
import { getAdminFirestore, FieldValue } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/config/firebase";

const CHUNK_BYTE_SIZE = 500_000; // ~666KB base64, safely below Firestore 1MB doc limit
const VALID_BLOB_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export interface MediaBlobResult {
  buffer: Buffer;
  mimeType: string;
  fileName?: string;
}

/**
 * Persists an image buffer into Firestore (inline for <= 500KB, chunked for larger files)
 * so uploads succeed on serverless/read-only platforms like Vercel even without a Storage bucket.
 */
export async function saveMediaBlobToFirestore(
  buffer: Buffer,
  mimeType: string,
  fileName: string
): Promise<string | null> {
  const adminDb = getAdminFirestore();
  if (!adminDb) return null;

  const blobId = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
  const blobRef = adminDb.collection(COLLECTIONS.MEDIA_BLOBS).doc(blobId);

  const totalBytes = buffer.length;
  const chunkCount = Math.max(1, Math.ceil(totalBytes / CHUNK_BYTE_SIZE));

  if (chunkCount === 1) {
    await blobRef.set({
      mimeType,
      fileName,
      size: totalBytes,
      chunkCount: 1,
      data: buffer.toString("base64"),
      createdAt: FieldValue.serverTimestamp(),
    });
    return blobId;
  }

  const batch = adminDb.batch();
  batch.set(blobRef, {
    mimeType,
    fileName,
    size: totalBytes,
    chunkCount,
    createdAt: FieldValue.serverTimestamp(),
  });

  for (let i = 0; i < chunkCount; i++) {
    const start = i * CHUNK_BYTE_SIZE;
    const end = Math.min(start + CHUNK_BYTE_SIZE, totalBytes);
    const chunkBase64 = buffer.subarray(start, end).toString("base64");
    const chunkRef = blobRef.collection("chunks").doc(String(i));
    batch.set(chunkRef, {
      index: i,
      data: chunkBase64,
    });
  }

  await batch.commit();
  return blobId;
}

/**
 * Retrieves a stored binary blob from Firestore by ID.
 */
export async function getMediaBlobFromFirestore(
  blobId: string
): Promise<MediaBlobResult | null> {
  if (!VALID_BLOB_ID_REGEX.test(blobId)) return null;

  const adminDb = getAdminFirestore();
  if (!adminDb) return null;

  const blobRef = adminDb.collection(COLLECTIONS.MEDIA_BLOBS).doc(blobId);
  const snap = await blobRef.get();
  if (!snap.exists) return null;

  const docData = snap.data();
  if (!docData || typeof docData.mimeType !== "string") return null;

  if (docData.chunkCount === 1 && typeof docData.data === "string") {
    return {
      buffer: Buffer.from(docData.data, "base64"),
      mimeType: docData.mimeType,
      fileName: typeof docData.fileName === "string" ? docData.fileName : undefined,
    };
  }

  const chunksSnap = await blobRef.collection("chunks").orderBy("index", "asc").get();
  if (chunksSnap.empty) return null;

  const parts: Buffer[] = [];
  for (const chunkDoc of chunksSnap.docs) {
    const chunkData = chunkDoc.data();
    if (typeof chunkData?.data === "string") {
      parts.push(Buffer.from(chunkData.data, "base64"));
    }
  }

  if (parts.length === 0) return null;

  return {
    buffer: Buffer.concat(parts),
    mimeType: docData.mimeType,
    fileName: typeof docData.fileName === "string" ? docData.fileName : undefined,
  };
}

/**
 * Deletes a stored binary blob and any chunk subdocuments from Firestore.
 */
export async function deleteMediaBlobFromFirestore(blobId: string): Promise<void> {
  if (!VALID_BLOB_ID_REGEX.test(blobId)) return;

  const adminDb = getAdminFirestore();
  if (!adminDb) return;

  const blobRef = adminDb.collection(COLLECTIONS.MEDIA_BLOBS).doc(blobId);
  const chunksSnap = await blobRef.collection("chunks").get();

  const batch = adminDb.batch();
  chunksSnap.docs.forEach((doc) => batch.delete(doc.ref));
  batch.delete(blobRef);
  await batch.commit();
}
