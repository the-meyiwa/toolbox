export function artworkPalette(pixels) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const key = rgb.map(c => Math.round(c / 32) * 32).join(',');
    const entry = bins.get(key) || { count: 0, sum: [0,0,0] }; entry.count++; rgb.forEach((c,j) => entry.sum[j] += c); bins.set(key, entry);
  }
  const colors = [...bins.values()].sort((a,b) => b.count - a.count).slice(0,3).map(b => b.sum.map(c => Math.round(c / b.count)));
  return colors.length ? colors : [[128,128,128]];
}
function luminance(rgb) { return rgb.map(c => { const v = c / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((sum,v,i) => sum + v * [.2126,.7152,.0722][i],0); }
export function conicArtworkColor(colors, x, y, rotation = 0) {
  const angle = ((Math.atan2(x, -y) / (2 * Math.PI) - rotation / (2 * Math.PI) - 20 / 360) % 1 + 1) % 1 * 6;
  const stops = [0,1,2,0,2,1,0], left = colors[stops[Math.floor(angle)] % colors.length], right = colors[stops[Math.floor(angle) + 1] % colors.length];
  return left.map((value, i) => value + (right[i] - value) * (angle % 1));
}
export function paletteText(colors) {
  const values = colors.map(luminance), dark = luminance([17,17,17]); const black = Math.min(...values.map(l => (Math.max(l,dark) + .05) / (Math.min(l,dark) + .05))); const white = Math.min(...values.map(l => 1.05 / (l + .05)));
  return { color: black >= white ? '#111' : '#fff', glass: Math.max(black,white) < 4.5 };
}
const cache = new Map();
export async function readArtworkColors(url) {
  if (!url || typeof Image === 'undefined') return [[128,128,128]];
  if (cache.has(url)) return cache.get(url);
  const promise = new Promise(resolve => {
    const image = new Image(); image.crossOrigin = 'anonymous'; image.referrerPolicy = 'no-referrer';
    const finish = colors => { clearTimeout(timeout); image.onload = image.onerror = null; resolve(colors); };
    const timeout = setTimeout(() => finish([[128,128,128]]), 8000);
    image.onerror = () => finish([[128,128,128]]);
    image.onload = () => { try { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 24; const context = canvas.getContext('2d', {willReadFrequently:true}); context.drawImage(image,0,0,24,24); finish(artworkPalette(context.getImageData(0,0,24,24).data)); } catch { finish([[128,128,128]]); } };
    image.src = url;
  });
  if (cache.size >= 32) cache.delete(cache.keys().next().value); cache.set(url,promise); return promise;
}
