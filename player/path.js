export const length = path[0].length,
  frames = path.length * length;
export const cuts = path.map((s) => [s[0].name]);
export function at(i, t = 0.5) {
  const k = Math.min(1, Math.max(0, t)) * (length - 1),
    a = Math.floor(k);
  const p = path[i][a],
    q = path[i][Math.min(a + 1, length - 1)];
  const lerp = (x, y) => x + (y - x) * (k - a);
  return {
    eye: p.eye.map((x, j) => lerp(x, q.eye[j])),
    dir: p.dir.map((x, j) => lerp(x, q.dir[j])),
    fov: lerp(p.fov, q.fov),
    name: p.name,
  };
}
export function tour(frame) {
  const n = Math.min(frames - 1, Math.max(0, frame));
  return at(Math.floor(n / length), (n % length) / (length - 1));
}
