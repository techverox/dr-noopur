/**
 * Client-side image compression and resizing using HTML5 Canvas.
 * Keeps uploads fast (< 1s) and well within serverless payload limits.
 */
export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number; skipBelowBytes?: number } = {}
): Promise<File> {
  const { maxDimension = 1920, quality = 0.85, skipBelowBytes = 180 * 1024 } = options;

  // Do not alter vector SVGs or animated GIFs
  const type = file.type.toLowerCase();
  if (type === "image/svg+xml" || type === "image/gif" || !type.startsWith("image/")) {
    return file;
  }

  // Already small enough — still check dimensions only if needed
  if (file.size <= skipBelowBytes) {
    return file;
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      // Prefer WebP for best compression + transparency support; fallback to JPEG
      const targetMime = type === "image/png" || type === "image/webp" ? "image/webp" : "image/jpeg";
      const targetExt = targetMime === "image/webp" ? ".webp" : ".jpg";

      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
          resolve(new File([blob], `${baseName}${targetExt}`, { type: targetMime }));
        },
        targetMime,
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
