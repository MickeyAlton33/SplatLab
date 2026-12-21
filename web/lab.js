import * as T from 'three';
import { SparkRenderer, SplatMesh } from 'spark';
const $ = (id) => document.getElementById(id);
const clamp = T.MathUtils.clamp,
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
const names = {
  photo: 'Photo',
  sharp: 'SHARP · Research',
  panorama: '360° panorama',
  imagine: '360° · AI extension',
};
const stage = $('stage'),
  canvas = $('canvas'),
  flat = $('flat'),
  sheet = $('new');
let renderer,
  camera,
  spark,
  scene,
  layer,
  current,
  lib,
  drag,
  time = 0,
  playing = false,
  view = '3d',
  track = 'orbit',
  x = 0,
  y = 0;
let timer,
  loading = false,
  busy = false,
  previewUrl,
  dirty = 0;
const fields = {};
const notice = (v, duration = 3200) => {
  clearTimeout(timer);
  $('message').hidden = !v;
  $('message').textContent = v;
  if (duration) timer = setTimeout(() => ($('message').hidden = true), duration);
};
function slider(section, id, text, value, min, max, suffix = '%') {
  const label = document.createElement('label');
  label.className = 'slider';
  const out = document.createElement('output'),
    input = document.createElement('input');
  input.id = id;
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = value;
  out.htmlFor = id;
  out.textContent = value + suffix;
  label.append(text, out, input);
  $(section).append(label);
  fields[id] = {
    value,
    reset: () => {
      input.value = value;
      out.textContent = value + suffix;
    },
  };
  input.oninput = () => {
    out.textContent = input.value + suffix;
    refresh();
  };
}
slider('moves', 'amt', 'Motion', 42, 0, 100);
slider('moves', 'zoom', 'Zoom', 108, 100, 210);
slider('grades', 'brightness', 'Exposure', 0, -45, 45);
slider('grades', 'contrast', 'Contrast', 0, -35, 50);
slider('grades', 'saturation', 'Saturation', 0, -100, 100);
slider('grades', 'blur', 'Lens blur', 0, 0, 100);
const val = (id) => Number($(id).value);
const path = (file, s = current) => '/scenes/' + s.id + '/' + file;
const filter = () =>
  'brightness(' +
  Math.pow(2, val('brightness') / 50) +
  ') contrast(' +
  (100 + val('contrast')) +
  '%) saturate(' +
  (100 + val('saturation')) +
  '%)';
function refresh() {
  dirty = 7;
  const fx = filter();
  canvas.style.filter = fx;
}
function play(on) {
  playing = on;
  $('play').textContent = playing ? 'Ⅱ' : '▶';
  $('play').setAttribute('aria-label', playing ? 'Pause motion' : 'Play motion');
}
function reset(all = false) {
  play(false);
  time = x = y = 0;
  for (const [key, field] of Object.entries(fields)) if (all || key === 'zoom') field.reset();
  refresh();
}
function updateButtons(id, attr, active) {
  for (const b of $(id).children) b.setAttribute('aria-pressed', String(b.dataset[attr] === active));
}
function choose(mode) {
  view = mode;
  updateButtons('modes', 'mode', mode);
  const isFlat = ['depth', 'original'].includes(mode);
  if (isFlat) play(false);
  flat.hidden = !isFlat;
  canvas.hidden = isFlat;
  if (isFlat) flat.src = path(mode === 'depth' ? 'depth.png' : 'input.jpg');
  $('engine').textContent = isFlat
    ? mode === 'depth'
      ? 'Relative depth · white is closer'
      : 'Input image'
    : names[current.mode] + '   ·   ' + (current.count / 1e6).toFixed(2) + 'M';
  $('hint').textContent = current.pano
    ? 'Drag to look around  ·  Scroll to zoom'
    : 'Drag for parallax  ·  Scroll to zoom';
  $('hint').hidden = isFlat;
  spark.maxStdDev = mode === 'dots' ? 0.54 : Math.sqrt(8);
  spark.falloff = mode === 'dots' ? 0 : 1;
  refresh();
}
function size() {
  if (!current || busy) return;
  const w = stage.clientWidth,
    h = stage.clientHeight;
  const ratio = current.pano ? w / h : current.width / current.height;
  const width = Math.min(h * ratio, w),
    height = width / ratio;
  const res = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2100000 / (width * height)));
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  renderer.setSize(
    Math.max(2, 2 * Math.round((width * res) / 2)),
    Math.max(2, 2 * Math.round((height * res) / 2)),
    false,
  );
  camera.aspect = ratio;
  refresh();
}
function render() {
  if (!layer || !current || canvas.hidden) return;
  const a = time * 2 * Math.PI;
  const zoom = val('zoom') / 100,
    amp = val('amt') / 100;
  const loop = track === 'push' ? 0 : Math.sin(a) * amp;
  const lift = track === 'orbit' ? Math.sin(2 * a) * amp * 0.38 : 0;
  const push = track === 'push' ? (0.5 - 0.5 * Math.cos(a)) * amp : 0;
  const { pano, center, near, height, focal } = current;
  if (pano) {
    camera.fov = 73 / zoom / (1 + push * 0.38);
    camera.position.set(0, 0, 0);
    camera.rotation.set(
      clamp(y + lift * 0.41, -1.48, 1.48),
      x + loop * (track === 'slide' ? 1.52 : 0.59),
      0,
      'YXZ',
    );
  } else {
    const mag = near * 0.077;
    camera.position.set((x + loop) * mag, (y + lift) * mag, 0);
    camera.lookAt(0, 0, -center);
    camera.fov = (2 * Math.atan(height / (2 * focal * zoom * (1 + push * 0.29))) * 180) / Math.PI;
  }
  spark.focalDistance = center;
  spark.apertureAngle = 0.00032 * val('blur');
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  $('time').value = Math.round(time * 1000);
  $('clock').value = (time * 4).toFixed(1) + ' / 4 s';
}
function lock(b) {
  busy = b;
  document.querySelector('main').inert = b;
  $('add').disabled = b;
  if (!busy) size();
}
async function openScene(s) {
  if (!s || busy) return;
  play(false);
  loading = true;
  document.body.dataset.ready = '';
  $('title').textContent = s.name;
  $('loading').hidden = false;
  $('loading').textContent = 'Opening ' + s.name + '…';
  current = s;
  localStorage.last = s.id;
  for (const b of $('library').children) b.classList.toggle('active', b.dataset.id === s.id);
  if (layer) {
    scene.remove(layer);
    layer.dispose();
    layer = null;
  }
  lock(true);
  try {
    const next = new SplatMesh({
      url: path('scene.ply'),
      raycastable: false,
      lod: false,
      enableLod: false,
    });
    next.quaternion.set(1, 0, 0, 0);
    await next.initialized;
    layer = next;
    scene.add(layer);
    $('meta').textContent =
      (s.bytes / 1e6).toFixed(1) +
      ' MB PLY · ' +
      s.seconds +
      ' s on ' +
      s.device.toUpperCase() +
      (s.enhance ? ' · Enhanced' : '') +
      '. ' +
      (s.mode === 'imagine' ? 'Surroundings generated from seed ' + s.seed + '. ' : '') +
      'Image adjustments apply to PNG and MP4.';
    reset(true);
    choose('3d');
    $('tracks').firstElementChild.textContent = s.pano ? 'Pan' : 'Orbit';
    $('tracks').children[1].textContent = s.pano ? 'Sweep' : 'Slide';
    lock(false);
    render();
    await wait(290);
    if (layer === next) {
      $('loading').hidden = true;
      document.body.dataset.ready = 'yes';
      refresh();
    }
  } catch (e) {
    $('loading').textContent = e.message;
    document.body.dataset.ready = 'error';
    console.error(e);
  } finally {
    lock(false);
    loading = false;
  }
}
async function request(route, body) {
  const options = body === undefined ? {} : { method: 'POST', headers: { 'X-Studio': '1' }, body };
  const response = await fetch(route, options);
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || 'Local engine failed.');
  return data;
}
async function library(id = localStorage.last || '') {
  const result = await request('/library');
  lib = result.scenes;
  $('disk').textContent = 'On this Mac · ' + result.free + ' GB free';
  $('total').textContent = lib.length;
  $('library').replaceChildren();
  for (const s of lib) {
    const b = document.createElement('button'),
      img = new Image(),
      label = document.createElement('div');
    b.dataset.id = s.id;
    img.src = path('cover.jpg', s);
    img.alt = '';
    const name = document.createElement('b'),
      sub = document.createElement('small');
    name.textContent = s.name;
    sub.textContent = names[s.mode];
    label.append(name, sub);
    b.append(img, label);
    b.title = s.name;
    b.onclick = () => {
      if (!loading) openScene(s);
    };
    $('library').append(b);
  }
  if (!lib.length) {
    $('loading').textContent = 'Create a scene to begin.';
    return;
  }
  await openScene(lib.find((s) => s.id === id) || lib[0]);
  const active = $('library').querySelector('.active');
  if (active) $('library').scrollLeft = active.offsetLeft - $('library').offsetLeft;
}
function setupBuild() {
  const algo = $('algorithm'),
    file = $('file'),
    run = $('run');
  const notes = {
    photo: 'One photo with estimated depth and modest parallax. Good for a quick preview.',
    panorama: 'Use a full 2∶1 equirectangular photo. Look in every direction from the capture position.',
    imagine:
      'Generates the unseen surroundings on this Mac. The new views are fictional and can contain seams.',
    sharp: 'For non-commercial scientific research only. Predicts 3D Gaussians for nearby viewpoints. ',
  };
  algo.onchange = () => {
    $('generative').hidden = algo.value !== 'imagine';
    $('opNote').textContent = notes[algo.value];
    if (algo.value === 'sharp') {
      const a = document.createElement('a');
      a.href = '/model-license';
      a.target = '_blank';
      a.textContent = 'Model terms ↗';
      $('opNote').append(a);
    }
  };
  algo.onchange();
  const show = () => {
    if (!busy && !sheet.open) {
      sheet.showModal();
      $('error').textContent = '';
    }
  };
  $('add').onclick = show;
  $('cancel').onclick = () => sheet.close();
  sheet.oncancel = (e) => {
    if (run.disabled) e.preventDefault();
  };
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (run.disabled || busy || !e.dataTransfer.files.length) return;
    show();
    file.files = e.dataTransfer.files;
    file.onchange();
  });
  file.onchange = () => {
    const f = file.files[0];
    if (!f) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    $('filename').textContent = f.name;
    $('name').value = f.name.replace(/\.[^.]*$/, '').slice(0, 75);
    $('thumb').onerror = () => ($('thumb').hidden = true);
    $('thumb').hidden = false;
    $('thumb').src = previewUrl = URL.createObjectURL(f);
    $('error').textContent = '';
  };
  async function monitor(id) {
    sessionStorage.job = id;
    for (;;) {
      const action = await request('/jobs/' + id);
      if (action.done) break;
      run.textContent = action.step + '…';
      await wait(750);
    }
    sessionStorage.removeItem('job');
    sheet.close();
    $('filename').textContent = 'Choose or drop a photo';
    $('thumb').hidden = true;
    file.value = '';
    $('name').value = '';
    await library(id);
  }
  async function build(id) {
    play(false);
    $('error').textContent = '';
    run.disabled = $('cancel').disabled = true;
    $('create')
      .querySelectorAll('input,select')
      .forEach((el) => (el.disabled = true));
    const args = new URLSearchParams({
      mode: algo.value,
      name: $('name').value.trim() || 'Untitled',
      prompt: $('prompt').value,
      seed: $('seed').value || 42,
      enhance: +$('enhance').checked,
    });
    try {
      run.textContent = 'Reading photo…';
      if (!id) {
        const f = file.files[0];
        if (!f || f.size > 52 * 1024 * 1024) throw Error('Choose a photo up to 52 MB.');
        id = (await request('/build?' + args, f)).id;
      }
      await monitor(id);
    } catch (e) {
      sessionStorage.removeItem('job');
      $('error').textContent = e.message;
    } finally {
      run.disabled = $('cancel').disabled = false;
      run.textContent = 'Build on this Mac';
      $('create')
        .querySelectorAll('input,select')
        .forEach((el) => (el.disabled = false));
    }
  }
  $('create').onsubmit = (e) => {
    e.preventDefault();
    build();
  };
  if (sessionStorage.job) {
    show();
    build(sessionStorage.job);
  }
}
function save(file, href) {
  const a = document.createElement('a');
  a.download = file;
  a.href = href;
  a.click();
}
function frame() {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.filter = filter();
  ctx.drawImage(canvas, 0, 0);
  return out;
}
const jpeg = (out) =>
  new Promise((resolve, reject) =>
    out.toBlob((b) => (b ? resolve(b) : reject(Error('Could not encode frame'))), 'image/jpeg', 0.94),
  );
async function exportScene(kind) {
  if (busy || !layer) return;
  const s = current.id,
    old = time;
  const link = (file) => save(s + '-' + file, path(file) + '?download');
  if (kind === 'raw') return link('scene.ply');
  play(false);
  lock(true);
  try {
    if (kind === 'still' || kind === 'movie') {
      if (canvas.hidden) choose('3d');
      render();
      await wait(90);
      render();
      if (kind === 'still') return save(s + '.png', frame().toDataURL('image/png'));
      const parts = [],
        out = frame(),
        ctx = out.getContext('2d');
      for (let n = 0; n < 96; n++) {
        time = n / 96;
        render();
        ctx.drawImage(canvas, 0, 0);
        parts.push(await jpeg(out));
        if (n % 4 === 0) notice('Rendering frame ' + (n + 1) + ' of 96…', 0);
      }
      notice('Encoding H.264…', 0);
      await request('/video?id=' + s, new Blob(parts, { type: 'application/octet-stream' }));
      link('motion.mp4');
    } else {
      notice(
        kind === 'zip'
          ? 'Compressing scene…'
          : kind === 'html'
            ? 'Packing offline viewer…'
            : 'Opening Finder…',
        0,
      );
      const route = { zip: 'spz', html: 'html', reveal: 'reveal' }[kind];
      await request('/' + route + '?id=' + s, '');
      if (kind !== 'reveal') link(kind === 'zip' ? 'scene.spz' : 'viewer.html');
    }
    notice('');
  } catch (e) {
    notice(e.message, 5500);
  } finally {
    time = old;
    lock(false);
    refresh();
  }
}
function bind() {
  for (const b of $('modes').children)
    b.onclick = () => {
      if (layer) choose(b.dataset.mode);
    };
  for (const b of $('tracks').children)
    b.onclick = () => {
      track = b.dataset.path;
      updateButtons('tracks', 'path', track);
      choose('3d');
      time = 0;
      play(true);
    };
  for (const btn of [...$('outlets').children, $('reveal')]) btn.onclick = () => exportScene(btn.id);
  $('play').onclick = () => {
    if (!layer) return;
    if (canvas.hidden) choose('3d');
    play(!playing);
  };
  $('time').oninput = () => {
    if (!layer) return;
    if (canvas.hidden) choose('3d');
    play(false);
    time = val('time') / 1000;
    refresh();
  };
  $('center').onclick = canvas.ondblclick = () => {
    reset();
    choose('3d');
  };
  $('reset').onclick = () => {
    reset(true);
    track = 'orbit';
    updateButtons('tracks', 'path', track);
    choose('3d');
  };
  $('expand').onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen();
  window.addEventListener('keydown', (e) => {
    if (!sheet.open && !busy && e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      $('play').click();
    }
  });
  canvas.onpointerdown = (e) => {
    play(false);
    drag = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onpointermove = (e) => {
    if (!drag || busy) return;
    const dx = e.clientX - drag[0],
      dy = e.clientY - drag[1];
    if (current.pano) {
      x += dx * 0.0046;
      y = clamp(y + dy * 0.0046, -1.46, 1.46);
    } else {
      x = clamp(x - dx * 0.008, -1.3, 1.3);
      y = clamp(y + dy * 0.008, -0.9, 0.9);
    }
    drag = [e.clientX, e.clientY];
    refresh();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    $('zoom').value = val('zoom') - e.deltaY * 0.08;
    $('zoom').oninput();
  };
  new ResizeObserver(size).observe(stage);
}
async function start() {
  renderer = new T.WebGLRenderer({
    canvas,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  scene = new T.Scene();
  scene.background = new T.Color(0x10171b);
  camera = new T.PerspectiveCamera(60, 1, 0.008, 3000);
  spark = new SparkRenderer({ renderer, sortRadial: true, enableLod: false, blurAmount: 0.28 });
  scene.add(spark);
  bind();
  let then = performance.now();
  const tick = (now) => {
    if (!busy && !document.hidden && layer) {
      if (playing) time = (time + Math.min(0.1, (now - then) / 1000) / 4) % 1;
      if (playing || dirty > 0) {
        render();
        dirty = Math.max(0, dirty - 1);
      }
    }
    then = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await library();
  setupBuild();
}
start().catch((e) => {
  $('loading').textContent = e.message;
  console.error(e);
});
