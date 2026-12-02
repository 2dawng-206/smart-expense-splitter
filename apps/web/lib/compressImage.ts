const MAX_BYTES = 500 * 1024; // đích: 200–500 KB (server giới hạn cứng 3 MB)
const MAX_DIMENSION = 1600;

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không nén được ảnh'))), 'image/jpeg', quality));

/** Nén ảnh ở trình duyệt: thu nhỏ cạnh dài <= 1600px rồi giảm chất lượng JPEG dần cho tới khi <= 500 KB. */
export async function compressImage(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  let scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  let blob: Blob | null = null;

  for (let round = 0; round < 4; round++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ nén ảnh');
    ctx.fillStyle = '#fff'; // PNG trong suốt -> nền trắng khi chuyển JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.85, 0.7, 0.55, 0.4]) {
      blob = await toBlob(canvas, quality);
      if (blob.size <= MAX_BYTES) return new File([blob], 'proof.jpg', { type: 'image/jpeg' });
    }
    scale *= 0.75; // vẫn lớn: thu nhỏ thêm rồi thử lại
  }
  bitmap.close();
  return new File([blob!], 'proof.jpg', { type: 'image/jpeg' });
}
