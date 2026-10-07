// Normalized keyframe times keep animation attached to a retimed clip.
export const animatedProperties = { x: [-100, 100], y: [-100, 100], scale: [10, 300], opacity: [0, 100], volume: [0, 200] };
export function valueAt(clip, key, progress) {
  const points = clip.keyframes?.[key];
  if (!points?.length) return clip[key];
  if (progress <= points[0].time) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (progress <= b.time) return a.value + (b.value - a.value) * (progress - a.time) / (b.time - a.time);
  }
  return points.at(-1).value;
}
export function animatedClip(clip, time) {
  if (!clip.keyframes) return clip;
  const next = { ...clip }, progress = (time - clip.start) / clip.duration;
  for (const key of Object.keys(animatedProperties)) next[key] = valueAt(clip, key, progress);
  return next;
}
export function setKeyframe(clip, key, progress, value) {
  if (!Object.hasOwn(animatedProperties, key)) return;
  clip.keyframes ??= {};
  const points = clip.keyframes[key] ??= [];
  const time = Math.max(0, Math.min(1, progress));
  const index = points.findIndex(p => Math.abs(p.time - time) < 1e-6);
  if (index >= 0) points[index].value = value;
  else if (points.length < 100) points.push({ time, value });
  points.sort((a, b) => a.time - b.time);
}
export function sliceKeyframes(clip, from, to) {
  const result = {};
  for (const [key, points] of Object.entries(clip.keyframes || {})) {
    if (!points.length) continue;
    result[key] = [{ time: 0, value: valueAt(clip, key, from) },
      ...points.filter(p => p.time > from && p.time < to).map(p => ({ time: (p.time - from) / (to - from), value: p.value })),
      { time: 1, value: valueAt(clip, key, to) }];
  }
  return result;
}
const n = value => Number(value.toFixed(8));
export function animationExpression(clip, key, clock = 't') {
  const points = clip.keyframes?.[key];
  if (!points?.length) return String(n(clip[key]));
  let expression = String(n(points.at(-1).value));
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1], b = points[i];
    expression = `if(lt(${clock},${n(b.time * clip.duration)}),${n(a.value)}+(${n(b.value - a.value)})*(${clock}-${n(a.time * clip.duration)})/${n((b.time - a.time) * clip.duration)},${expression})`;
  }
  return `if(lte(${clock},${n(points[0].time * clip.duration)}),${n(points[0].value)},${expression})`;
}
