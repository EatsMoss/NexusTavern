/**
 * Converts any uploaded image File (JPG, WEBP, PNG, GIF) into a clean PNG DataURL
 * for reliable server-side storage and PNG thumbnail generation.
 */
export function convertImageFileToPngBase64(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (file.type === 'image/png' && dataUrl.startsWith('data:image/png;base64,')) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width || 400;
        canvas.height = img.naturalHeight || img.height || 600;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

/**
 * Downscales and compresses a cropped square (1:1) cover image DataURL into a
 * lightweight WebP (or JPEG fallback) DataURL (~12–20 KB) suitable for embedding
 * directly inside a SillyTavern-compatible `worlds/*.json` document.
 */
export function compressDataUrlForBookCover(
  sourceDataUrl,
  { maxWidth = 256, aspectRatio = 1, quality = 0.84 } = {},
) {
  return new Promise((resolve, reject) => {
    const clean = String(sourceDataUrl || '').trim();
    if (!clean) {
      resolve('');
      return;
    }
    const img = new Image();
    img.onerror = () => reject(new Error('Failed to decode cover image'));
    img.onload = () => {
      const targetWidth = Math.max(
        96,
        Math.min(maxWidth, Math.round(img.naturalWidth || img.width || maxWidth)),
      );
      const safeAspect = Number(aspectRatio) > 0 ? Number(aspectRatio) : 2 / 3;
      const targetHeight = Math.max(96, Math.round(targetWidth / safeAspect));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(clean);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      let encoded = canvas.toDataURL('image/webp', quality);
      if (!encoded || !encoded.startsWith('data:image/webp')) {
        encoded = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(encoded);
    };
    img.src = clean;
  });
}
