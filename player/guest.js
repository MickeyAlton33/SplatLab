/* All dependencies come from this document. The tour does not load the WebGL renderer. */
const by = (id) => document.getElementById(id);
const welcome = by('welcome'),
  movie = by('movie'),
  film = by('film'),
  watch = by('watch'),
  start = by('enter');
const byteView = (s) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const b = atob(s),
    bytes = new Uint8Array(b.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = b.charCodeAt(i);
  return bytes;
};
const media = new Map();
function unpack(key, keep = false) {
  let node = by('embed' + key);
  if (!node) throw Error('Missing local asset ' + key);
  const out = byteView(node.textContent);
  if (!keep) node.remove();
  return out;
}
function localResource(key, type = 'image/jpeg') {
  if (!media.has(key)) media.set(key, URL.createObjectURL(new Blob([unpack(key)], { type })));
  return media.get(key);
}
window.localResource = localResource;
window.localBytes = unpack;
function front() {
  movie.pause();
  film.hidden = true;
  welcome.hidden = false;
  document.body.classList.add('menu');
  by('controls').inert = by('studio').inert = true;
  document.body.classList.remove('quiet');
  watch.focus({ preventScroll: true });
}
window.showMenu = front;
function back() {
  movie.pause();
  movie.currentTime = 0;
  front();
}
document.body.classList.add('menu');
by('controls').inert = by('studio').inert = true;
by('hidefilm').onclick = back;
watch.onclick = () => {
  film.hidden = false;
  welcome.hidden = true;
  movie.src = localResource('/walk.mp4', 'video/mp4');
  movie.play().catch(() => {
    movie.controls = true;
  });
  by('hidefilm').focus({ preventScroll: true });
};
movie.onended = back;
window.addEventListener(
  'keydown',
  (e) => {
    if (!document.body.classList.contains('menu')) return;
    if (!film.hidden && e.key === 'Escape') back();
    if (!film.hidden && e.code === 'Space' && e.target !== movie) {
      e.preventDefault();
      movie.paused ? movie.play() : movie.pause();
    }
    if (!welcome.hidden && e.key === 'Escape' && document.body.dataset.ready === 'yes') start.click();
    e.stopImmediatePropagation();
  },
  true,
);
let launched = false;
function failed(e) {
  if (e) console.error(e);
  start.hidden = true;
  watch.disabled = false;
  by('reason').textContent =
    '3D needs a browser with WebGL 2 and graphics acceleration. The filmed tour is still available.';
  front();
}
window.shareFail = failed;
start.onclick = async () => {
  welcome.hidden = film.hidden = true;
  document.body.classList.remove('menu');
  by('controls').inert = by('studio').inert = false;
  if (launched) {
    window.dispatchEvent(new Event('resize'));
    by('studio').focus({ preventScroll: true });
    return;
  }
  launched = true;
  try {
    const modules = JSON.parse(by('package').textContent);
    by('package').remove();
    const paths = {};
    for (const [key, text, imports] of modules) {
      let source = text;
      for (const k of imports) {
        if (!paths[k]) throw Error('Dependency ' + k);
        for (const q of ['"', "'"])
          source = source.replaceAll('from ' + q + k + q, 'from ' + q + paths[k] + q);
      }
      paths[key] = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    }
    await import(paths['viewer']);
  } catch (e) {
    failed(e);
  }
};
