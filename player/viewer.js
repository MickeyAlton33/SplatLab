import * as assets from './assets.js';
import * as T from 'three';
import { rendererFor } from './renderer.js';
import { at, cuts, frames, length, tour } from './shots.js';
const $ = (id) => document.getElementById(id);
const canvas = $('studio'),
  buttons = [],
  held = new Set(),
  touches = new Map(),
  params = new URLSearchParams(location.search);
const limit = T.MathUtils.clamp,
  help = $('guide');
let out,
  which = 0,
  yaw,
  pitch,
  eye,
  fov,
  shooting = false,
  clock = -1,
  last = 0,
  idle = 0,
  busy = false,
  toastTimer,
  level = false;
const say = (s) => {
  $('notice').textContent = s;
  $('notice').classList.add('open');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('notice').classList.remove('open'), 1900);
};
const fresh = () => (idle = performance.now() + 650);
const direction = () => [
  Math.sin(yaw) * Math.cos(pitch),
  Math.cos(yaw) * Math.cos(pitch),
  Math.sin(pitch),
];
const apply = () =>
  out.aim({
    eye,
    dir: direction(),
    fov: Math.min(116, fov + (innerWidth / innerHeight < 0.85 ? 12 : 0)),
  });
function setPose(p) {
  eye = p.eye.slice();
  yaw = Math.atan2(p.dir[0], p.dir[1]);
  pitch = Math.atan2(p.dir[2], Math.hypot(...p.dir.slice(0, 2)));
  fov = p.fov;
  apply();
  fresh();
}
function caption(id) {
  which = id;
  $('view').textContent = cuts[id][0];
  buttons.forEach((b, i) => b.setAttribute('aria-current', String(i === which)));
}
function jump(id) {
  if (shooting) return;
  if (clock >= 0) play(false);
  held.clear();
  caption(id);
  setPose(at(id));
  canvas.focus({ preventScroll: true });
}
function play(enable) {
  if (shooting) return;
  clock = enable ? 0 : -1;
  held.clear();
  document.body.classList.toggle('touring', enable);
  const label = enable ? 'End tour' : 'Play tour';
  $('tour').querySelector('span').textContent = label;
  $('tour').setAttribute('aria-label', label);
  $('tour')
    .querySelector('path')
    .setAttribute('d', enable ? 'M6 6h12v12H6Z' : 'M6 4.5L19 12 6 19.5Z');
  $('time').style.width = '0%';
  if (enable) {
    out.dots(false);
    out.view.detail = true;
    caption(0);
    setPose(tour(0));
  }
  canvas.focus({ preventScroll: true });
  fresh();
}
function takeControl() {
  if (clock >= 0) play(false);
  fresh();
}
function size() {
  const scale = Math.min(
    window.devicePixelRatio || 1,
    Math.sqrt(5650000 / (innerHeight * innerWidth)),
    2,
  );
  out.resize(Math.round(innerWidth * scale), Math.round(innerHeight * scale));
  apply();
  fresh();
}
async function photo() {
  if (shooting) return;
  takeControl();
  shooting = true;
  $('save').disabled = true;
  try {
    const scale = 3840 / Math.max(innerWidth, innerHeight);
    out.resize(Math.round(innerWidth * scale), Math.round(innerHeight * scale));
    await out.stable(95);
    const data = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!data) throw Error('Picture unavailable');
    const link = document.createElement('a');
    link.download = 'SplatLab - ' + cuts[which][0] + '.png';
    link.href = URL.createObjectURL(data);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    say('Saved a 3840 px picture');
  } catch (e) {
    say('Could not save. Try a smaller window.');
  } finally {
    shooting = false;
    $('save').disabled = false;
    size();
  }
}
function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => say('Full screen is unavailable'));
}
function compare() {
  takeControl();
  out.dots(false);
  out.view.detail = !out.view.detail;
  say(out.view.detail ? 'Splats with photographed detail' : 'Raw Gaussian splats');
}
function toggleHelp() {
  held.clear();
  touches.clear();
  if (help.open) {
    help.close();
    return;
  }
  takeControl();
  $('compare').textContent = out.view.detail ? 'Show raw splats' : 'Restore photo detail';
  help.showModal();
}
function controls() {
  for (const [i, [name]] of cuts.entries()) {
    const b = document.createElement('button');
    const img = new Image();
    b.type = 'button';
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-keyshortcuts', String(i + 1));
    img.src = assets.picture('/cuts/' + i + '.jpg');
    img.alt = '';
    b.appendChild(img);
    b.onclick = () => jump(i);
    buttons.push(b);
    $('strip').appendChild(b);
  }
  $('tour').onclick = () => play(clock < 0);
  $('help').onclick = $('dismiss').onclick = toggleHelp;
  $('full').onclick = fullscreen;
  $('save').onclick = photo;
  $('home').onclick = () => {
    if (!window.showMenu) return jump(0);
    takeControl();
    held.clear();
    window.showMenu();
  };
  $('compare').onclick = () => {
    help.close();
    compare();
  };
  help.addEventListener('close', () => {
    canvas.focus({ preventScroll: true });
    fresh();
  });
  window.addEventListener('resize', () => {
    if (!shooting) size();
  });
  window.addEventListener('blur', () => {
    touches.clear();
    held.clear();
  });
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    held.clear();
    fresh();
  });
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || shooting) return;
    const k = e.key.toLowerCase();
    if (help.open) {
      if (k === '?') toggleHelp();
      return;
    }
    if (
      [
        'w',
        'a',
        's',
        'd',
        'shift',
        'e',
        'q',
        'arrowup',
        'arrowdown',
        'arrowleft',
        'arrowright',
      ].includes(k)
    ) {
      e.preventDefault();
      takeControl();
      held.add(k);
      return;
    }
    if (e.repeat) return;
    if (/^[1-8]$/.test(k)) jump(Number(k) - 1);
    if (k === 'c') play(clock < 0);
    if (k === 'p') photo();
    if (k === 'r') jump(0);
    if (k === 'h') document.body.classList.toggle('quiet');
    if (k === 'f') fullscreen();
    if (k === 'b') compare();
    if (k === '?') toggleHelp();
    if (k === 'g') {
      takeControl();
      out.dots(!out.view.dots);
      say(out.view.dots ? 'Gaussian centers' : 'Scene view');
    }
    if (k === 'escape') {
      document.body.classList.remove('quiet');
      takeControl();
    }
  });
  window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
  canvas.addEventListener('pointerdown', (e) => {
    if (shooting) return;
    takeControl();
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
  });
  function spread() {
    const [a, b] = [...touches.values()];
    return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  canvas.addEventListener('pointermove', (e) => {
    const a = touches.get(e.pointerId);
    if (!a || shooting) return;
    if (touches.size === 2) {
      const d = spread();
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      fov = limit((fov * d) / spread(), 28, 84);
    } else {
      const gain = Math.min(0.008, (fov * 0.026) / innerHeight);
      yaw -= (e.clientX - a[0]) * gain;
      pitch = limit(pitch + (e.clientY - a[1]) * gain, -1.52, 1.32);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
    }
    fresh();
    apply();
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(name, (e) => touches.delete(e.pointerId));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (shooting) return;
      takeControl();
      fov = limit(fov + e.deltaY * 0.029, 28, 84);
      apply();
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', () => jump(which));
}
// Allow exploration close to the recorded trajectory without assuming a floor plan.
function walkable(x, y) {
  return out.lens.sources.some((s) => Math.hypot(x - s.p.x, y - s.p.y) < 0.86);
}
function step(dt) {
  const has = (k) => Number(held.has(k));
  const f = (has('w') || has('arrowup')) - (has('s') || has('arrowdown')),
    r = has('d') - has('a');
  yaw += (has('arrowright') - has('arrowleft')) * dt * 1.27;
  const delta = (dt * (held.has('shift') ? 1.28 : 0.61)) / Math.max(1, Math.hypot(f, r));
  let x = eye[0] + (Math.sin(yaw) * f + Math.cos(yaw) * r) * delta;
  let y = eye[1] + (Math.cos(yaw) * f - Math.sin(yaw) * r) * delta;
  if (walkable(x, eye[1])) eye[0] = x;
  if (walkable(eye[0], y)) eye[1] = y;
  eye[2] = limit(eye[2] + (has('e') - has('q')) * 0.52 * dt, out.info.low, out.info.high);
  apply();
  fresh();
}
function tick(now) {
  requestAnimationFrame(tick);
  const dt = limit((now - last) / 1000, 0, 0.12);
  last = now;
  if (
    document.body.classList.contains('menu') ||
    shooting ||
    help.open ||
    document.hidden ||
    window.state?.pause
  )
    return;
  if (clock >= 0) {
    clock += dt * 24;
    if (clock >= frames) {
      play(false);
      jump(0);
    } else {
      const index = Math.floor(clock / length);
      if (which !== index) caption(index);
      setPose(tour(clock));
      $('time').style.width = (100 * clock) / frames + '%';
    }
  } else if (held.size) step(Math.min(dt, 0.06));
  // Stop drawing on idle and when this tab is hidden. Render again once pending resources settle.
  if (out.lens.output.userData.changed) {
    out.lens.output.userData.changed = false;
    fresh();
  }
  if (now < idle) out.draw();
}
async function init() {
  out = await rendererFor(canvas, (x) => {
    $('meter').style.width = 5 + 85 * x + '%';
  });
  $('msg').textContent = 'Focusing the cameras';
  controls();
  jump(0);
  size();
  $('facts').textContent =
    out.info.count.toLocaleString('en-US') +
    ' Gaussians from ' +
    out.info.train +
    ' views. The viewer adds detail from ' +
    out.lens.sources.length +
    ' depth-tested camera views.';
  await out.stable(70);
  $('meter').style.width = '100%';
  if (params.has('test'))
    window.state = {
      out,
      jump,
      step,
      setPose,
      get eye() {
        return eye;
      },
      get index() {
        return which;
      },
      get clock() {
        return clock;
      },
      get fov() {
        return fov;
      },
      get yaw() {
        return yaw;
      },
      walkable,
      play,
      pause: false,
    };
  document.body.dataset.ready = 'yes';
  last = performance.now();
  fresh();
  requestAnimationFrame(tick);
  if (params.has('tour')) play(true);
}
init().catch((err) => {
  console.error(err);
  $('msg').textContent =
    'Could not load the 3D scene. Open SplatLab in Chrome with graphics acceleration enabled.';
  document.body.dataset.ready = 'error';
  window.shareFail?.();
});
