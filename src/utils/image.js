// The server accepts at most this many characters of image data
const MAX_CHARS = 700000;

const load = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Not an image'));
    };
    img.src = url;
  });

// Shrink a photo until it is small enough to send. Redrawing also drops its metadata (GPS etc).
export async function shrinkImage(file) {
  const img = await load(file);
  for (const [side, quality] of [[1800, 0.82], [1400, 0.75], [1100, 0.65], [800, 0.55]]) {
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const src = canvas.toDataURL('image/jpeg', quality);
    if (src.length <= MAX_CHARS) return { src, ratio: canvas.width / canvas.height };
  }
  throw new Error('Too large');
}
