// A Lens into Yesterday
// A pair of still lifes in the same coordinate frame, optically joined at the eyepiece.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makePair } from './rooms.js';

const { sin, cos, PI, pow, sqrt, min, max, abs } = Math;
const TAU = 2 * PI;
const V = (...p) => new T.Vector3(...p);
const C = (c) => new T.Color(c);
const clamp = T.MathUtils.clamp;
const generator = (seed) => () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
let grain;

function paint(w, h, draw, gray = false) {
  const sheet = document.createElement('canvas');
  sheet.width = w;
  sheet.height = h;
  const c = sheet.getContext('2d');
  draw(c, w, h);
  const map = new T.CanvasTexture(sheet);
  if (!gray) map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}

function circle(c, x, y, r, color) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = color;
  c.fill();
}
function line(c, x1, y1, x2, y2, color, width = 1) {
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y2);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
function grainMap() {
  return paint(
    256,
    256,
    (c, w, h) => {
      const texture = c.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const v = grain() * 105 + 90;
        texture.data.set([v, v, v, 255], i * 4);
      }
      c.putImageData(texture, 0, 0);
    },
    true,
  );
}

// Resist-dyed linen and hand-brushed majolica. The blue bands follow the potter's profile.
function clothMap() {
  const linen = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#f5ead1';
    c.fillRect(0, 0, w, h);
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 2; i++) {
        const x = i * 256;
        c.fillStyle = 'rgba(47,100,142,.13)';
        c.fillRect(x + 53, 0, 102, h);
        for (const d of [42, 47, 53, 60, 148, 155, 161])
          line(c, x + d, 0, x + d, h, '#477287bb', d === 53 || d === 155 ? 4 : 1.3);
        for (let y = 0; y < h; y++) {
          const m = grain();
          line(c, x + (y % 256), 0, x + (y % 256), h, m > 0.66 ? '#ffe8ba28' : '#5531150a', 1);
        }
      }
      c.rotate(PI / 2);
      c.translate(0, -w);
    }
    for (let i = 0; i < 42000; i++) {
      const x = grain() * w,
        y = grain() * h;
      line(c, x, y, x + 3 * grain(), y + 0.5, grain() > 0.5 ? '#653f2113' : '#fffce929');
    }
  });
  linen.repeat.set(6, 3.6);
  return linen;
}
function ceramicMap() {
  return paint(1024, 512, (c, w, h) => {
    c.fillStyle = '#fff5dc';
    c.fillRect(0, 0, w, h);
    for (const y of [20, 32, 55, 70, 90, 130, 144, 172, 181, 193, 373, 392, 402, 419, 438, 475, 481]) {
      line(c, 0, y, w, y, '#164499', [55, 90, 172, 392, 438].includes(y) ? 12 : 3);
    }
    for (let i = 0; i < 24; i++) {
      const x = (w * i) / 24;
      circle(c, x, 113, 9, '#0e4099');
      circle(c, x, 113, 4, '#f1b948');
      c.save();
      c.translate(x, 458);
      c.scale(0.93, 0.73);
      c.rotate(PI / 4);
      c.fillStyle = '#235d9d';
      c.fillRect(-12, -12, 24, 24);
      c.restore();
    }
    for (let i = 0; i < 8; i++) {
      const x = 64 + 128 * i;
      c.save();
      c.translate(x, 284 + 3 * sin(i));
      for (let j = 0; j < 8; j++) {
        c.save();
        c.rotate((TAU * j) / 8);
        c.beginPath();
        c.moveTo(1, 7);
        c.bezierCurveTo(-20, 23, -19, 37, 0, 49 + 3 * cos(i + j));
        c.bezierCurveTo(20, 37, 17, 21, 1, 7);
        c.fillStyle = j % 2 ? '#153887' : '#2e71ad';
        c.fill();
        line(c, 0, 17, 0, 40, '#fbefbf', 2);
        circle(c, 0, 56, 4, '#17488a');
        c.restore();
      }
      circle(c, 0, 0, 14, '#d78e17');
      circle(c, 0, 0, 6, '#1a376e');
      for (let j = -2; j <= 2; j++) {
        for (const sign of [-1, 1]) {
          c.save();
          c.translate(26 * j, sign * 71);
          c.rotate(sign * j * 0.43);
          c.beginPath();
          c.ellipse(0, 0, 10, 5, 0, 0, TAU);
          c.fillStyle = '#268e8f';
          c.fill();
          c.restore();
        }
      }
      c.restore();
    }
    for (let i = 0; i < 12500; i++) circle(c, grain() * w, grain() * h, grain() * 0.95, '#98613125');
  });
}

function segmentMap(blood) {
  return paint(512, 512, (c) => {
    const palette = blood
      ? ['#af1822', '#e74119', '#f97228', '#932925']
      : ['#f5800c', '#ffac0b', '#f3a32c', '#ef6e05'];
    c.fillStyle = '#ea6b11';
    c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    circle(c, 0, 0, 247, '#fff1bc');
    for (let j = 0; j < 10; j++) {
      const a = (TAU * j) / 10 + 0.015;
      c.save();
      c.rotate(a);
      c.beginPath();
      c.moveTo(18, 5);
      c.arc(0, 0, 225, 0.003, 0.603);
      c.closePath();
      c.fillStyle = palette[j % 4];
      c.fill();
      c.clip();
      for (let n = 0; n < 2700; n++) {
        const r = 228 * sqrt(grain()),
          theta = 0.61 * grain();
        const x = r * cos(theta),
          y = r * sin(theta);
        line(
          c,
          x,
          y,
          x + cos(theta) * 15,
          y + sin(theta) * 15,
          grain() < 0.57 ? '#ffe6a521' : '#7620061c',
          1 + 3 * grain(),
        );
        if (n % 19 === 0) circle(c, x, y, grain() * 2.8, '#fffec89e');
      }
      c.restore();
    }
    circle(c, 0, 0, 19, '#fff2ca');
  });
}

function shadeMap() {
  return paint(192, 192, (c) => {
    const g = c.createRadialGradient(96, 96, 0, 96, 96, 96);
    for (const [p, v] of [
      [0, 1],
      [0.25, 0.88],
      [0.5, 0.49],
      [0.75, 0.115],
      [1, 0],
    ])
      g.addColorStop(p, 'rgba(255,255,255,' + v + ')');
    c.fillStyle = g;
    c.fillRect(0, 0, 192, 192);
  });
}

function assets() {
  grain = generator(4521);
  const peel = paint(512, 256, (c, w, h) => {
    const color = c.createLinearGradient(0, 0, 0, h);
    color.addColorStop(0, '#d9e290');
    color.addColorStop(0.34, '#fff3d1');
    color.addColorStop(0.63, '#ffefd7');
    color.addColorStop(1, '#c9933a');
    c.fillStyle = color;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 11200; i++) {
      const x = grain() * w,
        y = grain() * h,
        r = grain() + 0.45;
      circle(c, x, y, r, grain() < 0.12 ? '#67351361' : '#a069251b');
      circle(c, x - 0.5, y - 0.8, r * 0.76, '#fff8d179');
    }
  });
  const grainTexture = grainMap();
  const bark = grainTexture.clone();
  bark.repeat.set(4, 2);
  bark.needsUpdate = true;
  const shared = {
    peel,
    noise: grainTexture,
    lemon: bark,
    cloth: clothMap(),
    blue: ceramicMap(),
    orangeFace: segmentMap(false),
    rubyFace: segmentMap(true),
    soft: shadeMap(),
  };
  return shared;
}

function room(night, maps) {
  const scene = new T.Scene();
  const rng = generator(791);
  const update = [];
  const clusters = new Map();
  const materials = new Map();
  const ceramic = new T.MeshStandardMaterial({ color: 0xfff1d2, roughness: 0.25 });
  const china = new T.MeshStandardMaterial({
    map: maps.blue,
    bumpMap: maps.noise,
    bumpScale: 0.0018,
    roughness: 0.22,
    side: T.DoubleSide,
  });
  const metal = new T.MeshStandardMaterial({ color: 0xffc165, roughness: 0.19, metalness: 0.74 });
  // Reflected slats of the veranda window and the dark line of the horizon.
  metal.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 refl=normalize((vec4(reflect(-normalize(vViewPosition),normal),0.)*viewMatrix).xyz);
      float lightBand=exp(-pow(abs(refl.x-.52)*7.5,2.))+.58*exp(-pow(abs(refl.x+.72)*9.,2.));
      float floorBand=exp(-pow(abs(refl.y+.51)*11.,2.));
      float cut=1.-.84*exp(-pow(abs(refl.y-.14)*20.,2.));
      float sheen=.20+.72*smoothstep(.18,.43,refl.y)+floorBand+.97*lightBand;
      outgoingLight+=vec3(1.,.53,.166)*cut*sheen*` +
        (night ? '.21' : '.57') +
        `;
      outgoingLight+=vec3(1.,.86,.65)*1.9*pow(lightBand,8.)*smoothstep(-.24,.18,refl.y);
      #include <opaque_fragment>
    `,
    );
  };
  metal.customProgramCacheKey = () => (night ? 'evening-brass' : 'daylight-brass');
  const lapis = new T.MeshStandardMaterial({ color: 0x174292, roughness: 0.23 });
  const foliage = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.65,
  });
  const flowers = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.69,
  });
  const contact = new T.MeshBasicMaterial({
    color: night ? 0x040119 : 0x180711,
    map: maps.soft,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  function matte(color) {
    if (typeof color !== 'number') return color;
    if (!materials.has(color))
      materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.62 }));
    return materials.get(color);
  }

  function set(geo, mat, pos, rot = null, scale = null) {
    mat = matte(mat);
    if (scale) geo.scale(...scale);
    if (rot) geo.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)));
    geo.translate(...pos);
    if (!clusters.has(mat)) clusters.set(mat, []);
    clusters.get(mat).push(geo);
    return geo;
  }
  function bake(shadow = true) {
    for (const [material, geometries] of clusters) {
      const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
      const m = new T.Mesh(geometry, material);
      m.castShadow = m.receiveShadow = shadow && !material.transparent;
      scene.add(m);
      if (geometries.length > 1) geometries.forEach((g) => g.dispose());
    }
    clusters.clear();
  }
  function lathe(pos, profile, mat, scale = 1) {
    const g = new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r * scale, h * scale)),
      72,
    );
    set(g, mat, pos);
  }
  function rim(pos, r, d, m) {
    set(new T.TorusGeometry(r, d, 7, 72), m, pos, [PI / 2, 0, 0]);
  }
  function ball(pos, size, mat, detail = 12, rot = null) {
    set(new T.SphereGeometry(1, detail, Math.max(6, (detail * 0.667) | 0)), mat, pos, rot, size);
  }
  function twig(points, rad, mat, segments = 12, n = 6) {
    const path = new T.CatmullRomCurve3(points.map((p) => V(...p)));
    set(new T.TubeGeometry(path, segments, rad, n, false), mat, [0, 0, 0]);
  }
  function shadow(x, z, a, b, y = 0.013) {
    set(new T.PlaneGeometry(a * 2, b * 2), contact, [x, y, z], [-PI / 2, 0, 0]);
  }
  function coloredPatch(n, m, fn, material) {
    const geo = new T.PlaneGeometry(1, 1, n, m);
    const p = geo.attributes.position;
    const rgb = new Float32Array(p.count * 3);
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const [k, col] = fn(i / n, j / m),
          index = j * (n + 1) + i;
        p.setXYZ(index, k.x, k.y, k.z);
        col.toArray(rgb, 3 * index);
      }
    geo.setAttribute('color', new T.BufferAttribute(rgb, 3));
    geo.computeVertexNormals();
    set(geo, material, [0, 0, 0]);
  }

  function leaf(origin, end, width, roll = 0, color = 0x347549) {
    const a = V(...origin),
      axis = V(...end).sub(a),
      f = axis.clone().normalize();
    const b = f
      .clone()
      .cross(abs(f.y) < 0.92 ? V(0, 1, 0) : V(0, 0, 1))
      .normalize()
      .applyAxisAngle(f, roll);
    const n = b.clone().cross(f).normalize();
    coloredPatch(
      4,
      7,
      (u, v) => {
        const x = 2 * u - 1,
          w = width * pow(max(0, sin(PI * v)), 0.68);
        const k = a
          .clone()
          .addScaledVector(axis, v)
          .addScaledVector(b, x * w)
          .addScaledVector(n, w * (0.56 - 0.28 * abs(x)) + 0.035 * v * v * sin(roll + v * 3));
        const col = C(color).multiplyScalar(0.67 + 0.23 * x + 0.41 * v);
        if (abs(x) < 0.01) col.lerp(C(0xafbd4f), 0.18);
        return [k, col];
      },
      foliage,
    );
  }
  function sprig(a, b, num, w = 1) {
    const base = V(...a),
      axis = V(...b).sub(base);
    const stem = (t) =>
      base
        .clone()
        .addScaledVector(axis, t)
        .add(V(0.07 * sin(PI * t), 0.04 * sin(PI * t), 0));
    twig([a, stem(0.5).toArray(), b], 0.008 * w, 0x49562a);
    for (let i = 0; i < num; i++) {
      const p = stem(0.18 + (0.78 * i) / num),
        dir = i % 2 ? -1 : 1;
      const dr = axis
        .clone()
        .normalize()
        .multiplyScalar(0.12 * w);
      dr.x += dir * (0.115 + 0.077 * rng()) * w;
      dr.y += w * (rng() - 0.3) * 0.105;
      dr.z += w * (rng() - 0.45) * 0.26;
      leaf(
        p.toArray(),
        p.clone().add(dr).toArray(),
        (0.035 + 0.027 * rng()) * w,
        rng() * 4,
        rng() < 0.5 ? 0x446b26 : 0x17533d,
      );
    }
  }

  // All the distant silhouettes sit behind the balcony. The sky, sea and moon are painted
  // on the horizon plane; the headland, houses and windows have their own parallax.
  const sunX = 0.549,
    skyMap = paint(2048, 1024, (c, w, h) => {
      const light = generator(374);
      const g = c.createLinearGradient(0, 0, 0, h);
      const sky = night
        ? [
            [0, '#0b1034'],
            [0.27, '#344c9d'],
            [0.42, '#648bba'],
            [0.53, '#d7817d'],
            [0.535, '#34698b'],
            [0.7, '#042254'],
            [1, '#050c20'],
          ]
        : [
            [0, '#3691c6'],
            [0.27, '#73c1da'],
            [0.42, '#d3e6e2'],
            [0.53, '#fff0c8'],
            [0.535, '#51acb9'],
            [0.75, '#007e90'],
            [1, '#063c68'],
          ];
      for (const [p, v] of sky) g.addColorStop(p, v);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      if (night) {
        for (let i = 0; i < 820; i++) {
          c.globalAlpha = 0.18 + 0.82 * light();
          circle(c, w * light(), 0.465 * h * light(), light() * 1.46, '#fffbe2');
        }
        c.globalAlpha = 1;
        const moonY = 392;
        const glow = c.createRadialGradient(w * sunX, moonY, 14, w * sunX, moonY, 132);
        glow.addColorStop(0, '#fdffe377');
        glow.addColorStop(1, '#d3e5ff00');
        c.fillStyle = glow;
        c.fillRect(0, 0, w, h);
        circle(c, w * sunX, moonY, 26, '#fff8d6');
      } else {
        for (let i = 0; i < 36; i++) {
          const x = w * light(),
            y = 245 + 238 * light();
          c.fillStyle = '#fffcf135';
          c.beginPath();
          c.ellipse(x, y, 42 + 132 * light(), 4 + 7 * light(), -0.035, 0, TAU);
          c.fill();
        }
      }
      for (let i = 0; i < 17800; i++) {
        const y = 547 + light() * 475,
          x = w * light(),
          f = pow((y - 547) / 475, 0.65);
        const glint = abs(x - w * sunX) < (17 + f * 106) * light();
        line(
          c,
          x,
          y,
          x + (10 + 70 * f) * light(),
          y - light(),
          glint ? '#fff4d6ae' : light() < 0.5 ? '#f0fffc31' : '#13344930',
          0.9 + f * 2.1,
        );
      }
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (
          night
            ? ['#5167a3', '#3c578d', '#224371', '#183556']
            : ['#adc4cb', '#8caab6', '#7099a3', '#658b92']
        )[j];
        c.beginPath();
        c.moveTo(0, 548 + 13 * j);
        for (let x = 0; x < w; x += 3) {
          const n = x * 0.014 + 5 * j;
          const top =
            (30 + sin(n * 3.2) * 10 + cos(n * 1.32) * 16 + 17 * abs(sin(2 * n))) *
            (0.1 + max(0, 0.8 + cos(n * 0.143 - j * 0.37))) *
            (0.15 + min(1, abs(x / w - 0.47) * 6));
          c.lineTo(x, 548 + j * 13 - top);
        }
        c.lineTo(w, 548 + j * 13);
        c.closePath();
        c.fill();
      }
    });
  const sky = new T.MeshBasicMaterial({ map: skyMap, color: night ? 0xa1c4ff : 0xfffdf4 });
  set(new T.PlaneGeometry(42, 16), sky, [0, -1.4, -20]);
  const distant = generator(982);
  const windows = new T.MeshBasicMaterial({ color: night ? 0xffc76a : 0x244a59 });
  for (let i = 0; i < 19; i++) {
    const x = 1.8 + i * 0.43;
    ball([x, -1.3 + 0.104 * i, -8.6 - distant()], [1.42, 1.04, 1.22], night ? 0x254558 : 0x8f9479);
  }
  for (let j = 0; j < 5; j++) {
    for (let i = 0; i < 15; i++) {
      const x = 2.2 + i * 0.42 + distant() * 0.34;
      const y = -1.16 + 0.15 * x + 0.21 * j + distant() * 0.19;
      const z = -6.75 - j * 0.47 + 0.46 * distant();
      const wall = [0xb17d57, 0xf5d9b0, 0xf6efd9, 0xdfb979, 0xf3cf9b][i % 5];
      const sx = 0.34 + 0.26 * distant(),
        sy = 0.31 + 0.46 * distant();
      set(new T.BoxGeometry(sx, sy, 0.6), wall, [x, y - sy * 0.5, z]);
      set(new T.BoxGeometry(sx + 0.065, 0.075, 0.69), 0xb75231, [x, y + 0.029, z]);
      for (let k = -1; k <= 1; k += 2) {
        if (distant() > 0.28)
          set(new T.BoxGeometry(0.07, 0.127, 0.022), windows, [x + k * sx * 0.23, y - 0.119, z + 0.301]);
      }
      if (distant() > 0.7)
        ball([x + 0.34, y - 0.016, z + 0.16], [0.082, 0.43 + distant() * 0.28, 0.08], 0x244d31);
    }
  }
  for (let i = 0; i < 58; i++) {
    const x = 1.93 + 4.5 * distant(),
      r = 0.105 + 0.33 * distant();
    const y = -0.88 + 0.151 * x + 0.21 * distant();
    ball([x, y, -5.65 + 0.6 * distant()], [r, r * 0.96, r], i % 2 ? 0x67865f : 0x48653a, 8);
    if (i % 6 === 1) ball([x, y + 0.22, -5.8], [0.066, 0.52, 0.066], 0x24492d, 8);
  }
  bake(false);
  const stucco = new T.MeshStandardMaterial({
    color: 0xf7d6b5,
    roughness: 0.94,
    bumpMap: maps.noise,
    bumpScale: 0.008,
  });
  for (const sign of [-1, 1]) {
    const x = 3.12 * sign;
    set(new T.BoxGeometry(0.64, 5, 0.72), stucco, [x, 1.38, -1.95]);
    for (const y of [-0.02, 0.12, 2.32, 2.56]) {
      set(new T.BoxGeometry(0.79, 0.14, 0.82), stucco, [x, y, -1.95]);
    }
  }
  set(new T.BoxGeometry(8, 0.39, 0.22), stucco, [0, -0.11, -1.78]);
  set(new T.BoxGeometry(8, 0.052, 0.295), ceramic, [0, 0.098, -1.78]);

  // Cascading leaves cast the broken sunlight pattern on the fabric.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const b = [sign * (1.38 + 1.48 * rng()), 2.02 + 0.53 * rng(), -1.4 + 0.35 * rng()];
      sprig([sign * 3.24, 2.91 + rng() * 0.84, -1.14], b, 14, 1.31);
      for (let k = 0; k < 9; k++) {
        const berry = [
          b[0] + 0.32 * (rng() - 0.5),
          b[1] + 0.33 * (rng() - 0.5),
          b[2] + 0.14 * (rng() - 0.5),
        ];
        twig([b, berry], 0.0042, 0x6a5035, 2, 4);
        ball(berry, [0.042, 0.063, 0.035], k % 3 ? 0xcb2b5b : 0xf6455d, 7, [
          rng() * 2,
          rng(),
          rng() * PI,
        ]);
      }
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = -2.2 - 0.7 * rng(),
      y = 0.3 + i * 0.33 + 0.48 * rng();
    sprig([-3.31, 0.2 + i * 0.4, -1.175], [x, y, -1.16], 11, 1.15);
    sprig([3.31, 2.73 - i * 0.115, -1.167], [2.287 + 0.068 * i, 2.22 - 0.233 * i, -1.099], 13, 1.31);
  }
  twig(
    [
      [-3.23, 0.22, -1.16],
      [-3.039, 1.21, -1.155],
      [-3.16, 2.27, -1.187],
      [-2.787, 2.98, -1.185],
    ],
    0.036,
    0x594126,
  );
  const table = new T.PlaneGeometry(8, 4.8, 135, 120);
  const p = table.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i);
    const fold = 0.021 * sin(13 * x + y * 2) + 0.019 * cos(9 * x + 3 * y) + 0.01 * sin(32 * x - 3 * y);
    const edge = max(0.0, -y - 0.67);
    p.setZ(i, fold * min(1, 0.105 + pow(edge, 2) * 2.15 + max(0, abs(x) - 1.72)));
  }
  table.computeVertexNormals();
  set(
    table,
    new T.MeshStandardMaterial({
      map: maps.cloth,
      roughness: 0.95,
      bumpMap: maps.noise,
      bumpScale: 0.003,
    }),
    [0, -0.004, 0.8],
    [-PI / 2, 0, 0],
  );

  function bloom(pos, axis, r, color, layers = 2) {
    const center = V(...pos),
      n = V(...axis).normalize();
    const right = n
        .clone()
        .cross(V(0, 1, 0))
        .normalize(),
      up = right.clone().cross(n);
    const baseColor = C(color);
    const phase = TAU * rng();
    for (let ring = 0; ring < layers; ring++) {
      const count = ring ? 6 : 7;
      for (let j = 0; j < count; j++) {
        const a = (TAU * j) / count + phase + 0.61 * ring + 0.15 * rng();
        const fill = 1 + 0.27 * rng(),
          len = (0.87 + 0.24 * rng()) * r * (ring ? 0.73 : 1);
        coloredPatch(
          7,
          8,
          (u, v) => {
            const offset = (u - 0.5) * 2,
              angle = a + offset * (0.23 + 0.53 * sin(PI * v * 0.76));
            const s = len * v * (1 - 0.15 * offset * offset + 0.047 * sin(20 * u + j) * v);
            const wave = 0.043 * sin(14 * u + 2 * j + ring) * v * v;
            const dz =
              r *
              ((ring ? 0.48 : 0.17) * v +
                0.13 * sin(PI * v) +
                wave +
                0.17 * offset ** 2 * v +
                0.085 * cos(j) * v);
            const point = center
              .clone()
              .addScaledVector(right, s * cos(angle))
              .addScaledVector(up, s * sin(angle))
              .addScaledVector(n, dz);
            const col = baseColor
              .clone()
              .multiplyScalar(fill * (0.15 + 0.8 * sqrt(v)) * (1 + wave * 2.2));
            col.lerp(C(0xffdc9b), 0.115 * v * v * v);
            return [point, col];
          },
          flowers,
        );
      }
    }
    const heart = center.clone().addScaledVector(n, 0.175 * r);
    ball(heart.toArray(), [0.214 * r, 0.214 * r, 0.214 * r], 0x3c1921, 11);
    for (let i = 0; i < 21; i++) {
      const a = (i * TAU) / 21;
      const dot = heart
        .clone()
        .addScaledVector(n, 0.08 * r)
        .addScaledVector(right, 0.238 * r * cos(a))
        .addScaledVector(up, 0.238 * r * sin(a));
      ball(dot.toArray(), [r * 0.031, r * 0.028, r * 0.041], i % 3 ? 0xffb52c : 0xffdb60, 6);
    }
  }
  const vx = -1.22,
    vz = -0.16;
  shadow(vx, vz, 0.49, 0.46);
  lathe(
    [vx, 0, vz],
    [
      [0.04, 0],
      [0.19, 0.01],
      [0.234, 0.023],
      [0.24, 0.065],
      [0.222, 0.09],
      [0.26, 0.15],
      [0.319, 0.22],
      [0.366, 0.32],
      [0.385, 0.44],
      [0.366, 0.57],
      [0.316, 0.665],
      [0.226, 0.75],
      [0.17, 0.813],
      [0.154, 0.86],
      [0.156, 0.94],
      [0.214, 0.995],
      [0.225, 1.028],
      [0.19, 1.042],
      [0.163, 1.027],
      [0.139, 0.94],
    ],
    china,
  );
  rim([vx, 1.031, vz], 0.207, 0.017, metal);
  rim([vx, 0.086, vz], 0.235, 0.012, lapis);
  twig(
    [
      [vx - 0.179, 0.95, vz],
      [vx - 0.432, 0.95, vz],
      [vx - 0.524, 0.79, vz],
      [vx - 0.48, 0.63, vz],
      [vx - 0.361, 0.523, vz],
    ],
    0.046,
    lapis,
    21,
    11,
  );
  for (let i = 0; i < 12; i++) {
    const a = i * 2.39;
    sprig([vx, 0.955, vz], [vx + 0.82 * cos(a), 1.42 + 0.48 * rng(), vz + 0.452 * sin(a)], 8);
  }
  const centers = [
    [-1.89, 1.64, 0.06, 0.186, 0xff4546, -0.77, 0.12],
    [-1.58, 2.02, -0.1, 0.235, 0xf71f59, -0.24, 0.36],
    [-1.17, 1.6, 0.255, 0.216, 0xff7041, -0.1, 0.36],
    [-0.853, 1.99, 0.09, 0.236, 0xe72448, 0.41, 0.18],
    [-0.52, 1.42, -0.13, 0.173, 0xffbf27, 0.73, 0.03],
    [-1.101, 2.22, -0.395, 0.197, 0xffad27, 0.14, 0.81],
    [-1.514, 1.353, 0.183, 0.13, 0xffdda9, -0.45, -0.29],
    [-0.721, 1.66, 0.31, 0.143, 0xffd49a, 0.58, 0.06],
  ];
  for (let i = 0; i < centers.length; i++) {
    const [x0, y0, z, r, color, dx, dy] = centers[i];
    if (night && i % 2) continue;
    const x = x0 + (night ? 0.19 * dx : 0),
      y = y0 - (night ? 0.27 : 0);
    twig(
      [
        [vx + 0.1 * dx, 0.897, vz],
        [vx + 0.048 * dx, 1.11, vz],
        [0.5 * (vx + x), 0.5 * (1.15 + y), 0.5 * (vz + z)],
        [x, y, z],
      ],
      0.012,
      0x36482e,
    );
    bloom([x, y, z], [dx, dy - (night ? 1.25 : 0), 0.72], r, color);
  }
  for (let i = 0; i < 5; i++) {
    const x = -2.08 + 0.355 * i,
      y = 1.6 + 0.65 * rng();
    twig(
      [
        [vx, 0.97, vz],
        [0.44 * (vx + x) - 0.11, 1.46, vz - 0.14],
        [x, y, vz - 0.28],
      ],
      0.005,
      0x687143,
    );
    for (let n = 0; n < 18; n++) {
      const size = 0.011 + 0.018 * rng();
      ball(
        [x + 0.24 * (rng() - 0.5), y + 0.24 * (rng() - 0.5), vz - 0.31 + 0.16 * rng()],
        [size, size, size],
        ceramic,
        6,
      );
    }
  }

  const citrusColors = [0xff8506, 0xffc613, 0xf56312, 0xfad714];
  const skins = citrusColors.map(
    (color) =>
      new T.MeshStandardMaterial({
        color,
        map: maps.peel,
        bumpMap: maps.peel,
        bumpScale: 0.0074,
        roughness: 0.426,
      }),
  );
  function fruit(x, y, z, r, kind, angle = 0) {
    const lemon = kind % 2;
    const g = new T.SphereGeometry(1, 40, 30);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i),
        u = p.getX(i);
      p.setY(i, v * (lemon ? 1.14 + 0.236 * v ** 14 : 0.96 - 0.083 * v ** 18));
      p.setX(i, u * (1 + 0.013 * sin(v * 63 + u * 27) + 0.024 * sin(v * 7)));
    }
    g.computeVertexNormals();
    set(g, skins[kind], [x, y, z], [0.32, 0, angle], [r, r, r]);
    if (!lemon) {
      const a = [x - 0.88 * r * sin(angle), y + 0.84 * r * cos(angle), z + 0.25 * r * cos(angle)];
      const b = [a[0] - 0.043, a[1] + 0.06, a[2]];
      twig([a, b], 0.014, 0x617426, 3);
      leaf(b, [x - 0.231, y + r + 0.068, z + 0.14], 0.063, 0.811, 0x557736);
    }
  }
  function slice(x, y, z, r, kind, angle) {
    set(
      new T.SphereGeometry(1, 36, 18, 0, PI * 2, 0, PI / 2),
      skins[kind],
      [x, y, z],
      [-PI / 2 - 0.37, angle, 0, 'YXZ'],
      [r, r, r],
    );
    set(
      new T.TorusGeometry(r * 0.976, r * 0.031, 6, 52),
      skins[kind],
      [x, y, z],
      [-0.37, angle, 0, 'YXZ'],
    );
    const face = new T.MeshStandardMaterial({
      map: kind === 2 ? maps.rubyFace : maps.orangeFace,
      bumpMap: maps.noise,
      bumpScale: 0.005,
      roughness: 0.23,
      side: T.DoubleSide,
    });
    set(new T.CircleGeometry(r, 56), face, [x, y, z], [-0.37, angle, 0, 'YXZ']);
  }
  const bowl = 0.06,
    bz = 0.04;
  shadow(bowl, bz, 0.85, 0.61);
  shadow(bowl, bz, 0.56, 0.46);
  lathe(
    [bowl, 0, bz],
    [
      [0.013, 0.011],
      [0.256, 0.013],
      [0.273, 0.054],
      [0.24, 0.073],
      [0.09, 0.108],
      [0.12, 0.166],
      [0.39, 0.187],
      [0.56, 0.226],
      [0.68, 0.293],
      [0.739, 0.369],
      [0.744, 0.403],
      [0.701, 0.41],
      [0.557, 0.317],
      [0.38, 0.257],
      [0.151, 0.237],
      [0.002, 0.234],
    ],
    china,
  );
  rim([bowl, 0.407, bz], 0.729, 0.014, metal);
  rim([bowl, 0.05, bz], 0.262, 0.013, lapis);
  if (!night) {
    fruit(0.076, 0.552, -0.25, 0.288, 2, 0.1);
    fruit(0.426, 0.54, 0.124, 0.268, 0, -0.394);
    fruit(-0.32, 0.54, 0.033, 0.25, 1, 1.44);
    fruit(-0.052, 0.5, 0.343, 0.24, 2, -0.25);
    fruit(0.039, 0.918, 0.025, 0.267, 0, 0.27);
    sprig([0.066, 0.974, -0.004], [0.518, 1.32, -0.122], 5);
    leaf([0.051, 1.13, 0.053], [-0.343, 1.251, 0.091], 0.088, 0.987);
    fruit(1.884, 0.217, 0.061, 0.229, 1, 0.91);
    shadow(1.87, 0.078, 0.42, 0.364);
    leaf([1.703, 0.382, 0.01], [1.34, 0.46, 0.025], 0.074, 1.02);
    twig(
      [
        [1.727, 0.331, 0.039],
        [1.659, 0.413, -0.005],
      ],
      0.011,
      0x594126,
      3,
    );
    fruit(-1.78, 0.179, 0.684, 0.192, 0, -0.56);
    shadow(-1.78, 0.68, 0.41, 0.414);
  } else {
    slice(0.106, 0.477, 0.087, 0.224, 2, -0.07);
    leaf([0.158, 0.251, -0.05], [-0.522, 0.361, 0.024], 0.089, 0.324);
    coloredPatch(
      4,
      85,
      (u, v) => {
        const alpha = 13.82 * v,
          r = 0.175 + 0.205 * v + 0.082 * (u - 0.5);
        const point = V(
          0.345 + r * cos(alpha),
          0.742 - 0.414 * v + 0.03 * sin(3 * alpha) - 0.11 * (u - 0.5),
          0.122 + r * sin(alpha),
        );
        return [point, C(0xfa8612).lerp(C(0xffdf87), pow(u, 5))];
      },
      foliage,
    );
    for (let i = 0; i < 44; i++) {
      const a = rng() * TAU,
        r = 0.921 + rng() * 0.86;
      ball([r * cos(a), 0.023, 0.245 + sin(a) * r * 0.62], [0.031, 0.014, 0.021], 0xb87544, 7, [
        0.0,
        0,
        a,
      ]);
    }
  }
  slice(-0.763, 0.225, 0.704, 0.232, 2, 0.52);
  shadow(-0.763, 0.735, 0.382, 0.36);
  fruit(-0.442, 0.156, 0.921, 0.17, 1, PI / 2);
  shadow(-0.44, 0.921, 0.34, 0.291);
  sprig([-0.312, 0.146, 0.866], [0.21, 0.021, 1.049], 6, 0.833);
  // Glazed demitasse and a fluted saucer.
  const cx = 1.108,
    cz = 0.602;
  shadow(cx, cz, 0.731, 0.62);
  shadow(cx, cz, 0.47, 0.48);
  lathe(
    [cx, 0, cz],
    [
      [0.0, 0.013],
      [0.214, 0.015],
      [0.44, 0.051],
      [0.49, 0.073],
      [0.49, 0.092],
      [0.472, 0.09],
      [0.326, 0.081],
      [0.171, 0.049],
      [0.0, 0.059],
    ],
    ceramic,
  );
  rim([cx, 0.093, cz], 0.478, 0.012, lapis);
  rim([cx, 0.086, cz], 0.38, 0.006, metal);
  lathe(
    [cx, 0.055, cz],
    [
      [0.041, 0.012],
      [0.144, 0.019],
      [0.157, 0.048],
      [0.168, 0.085],
      [0.217, 0.124],
      [0.248, 0.201],
      [0.259, 0.322],
      [0.258, 0.366],
      [0.251, 0.382],
      [0.236, 0.38],
      [0.23, 0.28],
      [0.205, 0.178],
      [0.121, 0.101],
      [0.0, 0.097],
    ],
    china,
  );
  rim([cx, 0.436, cz], 0.246, 0.009, metal);
  if (!night) {
    const coffee = new T.MeshStandardMaterial({ color: 0x421b0e, roughness: 0.083 });
    ball([cx, 0.371, cz], [0.23, 0.009, 0.23], coffee, 32);
    rim([cx, 0.375, cz], 0.217, 0.008, 0x925532);
  }
  twig(
    [
      [cx + 0.24, 0.384, cz],
      [cx + 0.382, 0.357, cz],
      [cx + 0.403, 0.267, cz],
      [cx + 0.356, 0.204, cz],
      [cx + 0.193, 0.191, cz],
    ],
    0.027,
    ceramic,
    22,
    10,
  );
  ball([0.781, 0.115, 1.057], [0.081, 0.018, 0.126], metal, 16, [0, 1.025, 0]);
  twig(
    [
      [0.81, 0.106, 1.094],
      [1.21, 0.073, 1.281],
      [1.45, 0.021, 1.371],
    ],
    0.018,
    metal,
  );
  for (let i = 0; i < (night ? 41 : 12); i++) {
    const x = 3.91 * rng() - 1.94,
      z = 0.17 + 1.34 * rng();
    if (z < 0.76 && x < 0.68 && x > -0.65) continue;
    if ((x - cx) ** 2 + (z - cz) ** 2 < 0.26) continue;
    const angle = TAU * rng(),
      len = 0.078 + 0.072 * rng();
    coloredPatch(
      4,
      5,
      (u, v) => {
        const a = len * (u - 0.5) * sin(PI * v),
          b = len * v;
        const point = V(
          x + a * cos(angle) - b * sin(angle),
          0.014 + 0.025 * (u * 2 - 1) ** 2 + 0.028 * v ** 3,
          z + a * sin(angle) + b * cos(angle),
        );
        return [point, C(i % 3 === 1 ? 0xf45257 : 0xcd1a45).multiplyScalar(0.44 + v)];
      },
      flowers,
    );
  }

  function taper(x, z, h) {
    const h0 = h * 0.513;
    shadow(x, z, 0.32, 0.29);
    lathe(
      [x, 0, z],
      [
        [0, 0.0],
        [0.172, 0.007],
        [0.173, 0.051],
        [0.149, 0.063],
        [0.084, 0.094],
        [0.053, 0.133],
        [0.033, 0.21],
        [0.052, h0 * 0.723],
        [0.037, h0 - 0.117],
        [0.13, h0 - 0.09],
        [0.141, h0 - 0.069],
        [0.089, h0 - 0.061],
        [0.081, h0],
        [0.057, h0],
      ],
      metal,
    );
    for (const [y, r] of [
      [0.049, 0.172],
      [0.121, 0.062],
      [h0 * 0.72, 0.052],
      [h0 - 0.067, 0.14],
      [h0 - 0.017, 0.081],
    ]) {
      rim([x, y, z], r, 0.008, metal);
    }
    const y = h - (night ? 0.157 : 0);
    set(new T.CylinderGeometry(0.063, 0.07, y - h0, 30), ceramic, [x, (h0 + y) / 2, z]);
    for (let i = 0; i < 5; i++) {
      const a = rng() * TAU;
      ball(
        [x + 0.056 * cos(a), y - 0.027, z + 0.056 * sin(a)],
        [0.015, 0.066 * rng() + 0.018, 0.016],
        ceramic,
        9,
      );
    }
    twig(
      [
        [x, y, z],
        [x + 0.007, y + 0.059, z],
      ],
      0.008,
      0x35241b,
      4,
    );
    if (!night) return;
    const flame = new T.Mesh(
      new T.SphereGeometry(1, 13, 11),
      new T.MeshBasicMaterial({ color: C(0xffe78c).multiplyScalar(4) }),
    );
    flame.position.set(x, y + 0.122, z);
    const halo = new T.Sprite(
      new T.SpriteMaterial({
        color: 0xff8327,
        map: maps.soft,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    halo.position.set(x, y + 0.108, z + 0.004);
    halo.scale.set(0.816, 0.905, 1);
    const light = new T.PointLight(0xff872b, 1.24, 3.4, 2);
    light.position.set(x, y + 0.139, z + 0.018);
    scene.add(light, halo, flame);
    update.push((a) => {
      const f = sin(29 * a + z) + 0.49 * cos(63 * a + x);
      flame.scale.set(0.036, 0.094 + 0.01 * f, 0.035);
      flame.rotation.z = 0.12 * f;
      halo.material.opacity = 0.46 + f * 0.035;
      light.intensity = 1.32 + 0.082 * f;
    });
  }
  taper(1.053, -0.552, 1.654);
  taper(1.673, -0.299, 1.234);
  bake();

  const sun = new T.DirectionalLight(night ? 0xa8c3ff : 0xffe29e, night ? 0.95 : 4.37);
  sun.position.set(3.78, 5.54, -2.95);
  sun.castShadow = true;
  const s = sun.shadow;
  s.mapSize.set(1536, 1536);
  Object.assign(s.camera, { left: -3.8, right: 3.8, bottom: -3.8, top: 3.8, near: 0.4, far: 15 });
  s.camera.updateProjectionMatrix();
  s.radius = 3.3;
  s.normalBias = 0.007;
  s.bias = -0.00045;
  s.autoUpdate = false;
  s.needsUpdate = true;
  const fill = new T.DirectionalLight(night ? 0x87adff : 0xffe5d1, night ? 0.323 : 0.65);
  fill.position.set(-2.8, 2.2, 3.72);
  const bounce = new T.HemisphereLight(
    night ? 0x799aff : 0xe1eeff,
    night ? 0xa55d84 : 0xd69561,
    night ? 0.68 : 1.22,
  );
  scene.add(sun, fill, bounce);
  return { scene, animate: (a) => update.forEach((fn) => fn(a)) };
}

// Glass optics. Trace the view behind the ball with increasing displacement toward
// the silhouette. The two glints reflect a divided window and a low grazing light.
const fragment = `
  uniform sampler2D beforeImage,afterImage,beforeZ,afterZ;
  uniform vec2 center,metric;
  uniform float radius,phase;
  uniform bool reverseTime,localPair;
  varying vec2 st;
  float fall(float a,float b,float x){return 1.-smoothstep(a,b,x);}
  float bell(float x){return exp(-x*x);}
  float grain(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.005837))));}
  vec3 viewAt(sampler2D pic,sampler2D depths,vec2 uv){
    vec3 c=texture2D(pic,uv).rgb;
    if(localPair)return c;
    float z=.08/(1.-texture2D(depths,uv).r*.998);
    float spread=smoothstep(6.21,10.1,z)+.23*fall(3.76,5.13,z);
    if(spread>.01){
      vec3 sum=c;
      vec2 hl=metric*spread*.0045;
      for(int i=0;i<10;i++){
        float a=float(i)*2.399963;
        sum+=texture2D(pic,uv+hl*vec2(cos(a),sin(a))*sqrt((float(i)+.5)*.1)).rgb;
      }
      c=sum/11.;
    }
    return c;
  }
  vec3 film(vec3 rgb){
    vec3 x=max(vec3(0.),rgb);
    vec3 v=x*(1.39*x+.152)/(x*(1.34*x+.472)+.149);
    return mix(v,vec3(dot(v,vec3(.21,.72,.07))),.036);
  }
  void main(){
    vec2 p=(st-center)/(metric*radius);
    float r=length(p);
    float aa=max(.0006,fwidth(r));
    float edge=1.-smoothstep(.997-aa,1.+aa,r);
    float h=sqrt(max(0.,1.-r*r));
    vec2 refracted=st-(st-center)*(.036+.207*pow(1.-h,1.76));
    vec3 c;
    if(r>1.-aa*3.){
      c=reverseTime?viewAt(afterImage,afterZ,st):viewAt(beforeImage,beforeZ,st);
      c*=1.-.27*bell((r-1.024)/.037);
      c+=vec3(1.,.67,.39)*.096*bell((length(p+vec2(-.072,.066))-1.023)/.02);
    }else c=vec3(0.);
    if(edge>0.){
      vec3 v=reverseTime?viewAt(beforeImage,beforeZ,refracted):viewAt(afterImage,afterZ,refracted);
      float width=pow(r,6.)*.027;
      vec2 stripe=p*metric*radius*width;
      if(r>.66){
        vec3 red=reverseTime?texture2D(beforeImage,refracted+stripe).rgb:texture2D(afterImage,refracted+stripe).rgb;
        vec3 blue=reverseTime?texture2D(beforeImage,refracted-stripe).rgb:texture2D(afterImage,refracted-stripe).rgb;
        v.rb=mix(v.rb,vec2(red.r,blue.b),.79);
      }
      v*=1.-.27*pow(r,8.);
      vec2 normal=normalize(p+vec2(.00001));
      vec2 key=vec2(-.57,.821);
      float facing=dot(normal,key);
      vec3 fresnel=mix(vec3(.39,.73,1.),vec3(1.,.86,.57),.5+.5*sin(6.*normal.y+2.*normal.x));
      v+=fresnel*(.022+.219*pow(1.-h,2.86));
      float rim=bell((r-.989)/(.009+aa))*(.23+.95*pow(abs(facing),3.));
      float inner=bell((r-.947)/.006)*(.12+.48*pow(abs(facing),5.));
      v+=fresnel*(rim+inner);
      vec2 q=vec2(dot(p,vec2(.821,.57)),dot(p,key));
      q.y+=q.x*q.x*.58;
      float window=fall(.198,.25,abs(q.x+.061))*fall(.049,.103,abs(q.y-.783));
      window*=smoothstep(.004,.022,abs(q.x+.074))*smoothstep(.004,.018,abs(q.y-.8));
      v+=vec3(.93,.985,1.)*(.22*window+.14*bell((r-.87)/.093)*pow(max(facing,0.),20.));
      v+=vec3(1.,.75,.43)*.65*bell((r-.903)/.026)*pow(max(-facing,0.),18.);
      c=mix(c,v,edge);
    }
    vec2 sparkle=(p-vec2(-.57,.821)*.989);
    float twinkle=.78+.22*sin(phase*3.);
    c+=vec3(1.,.95,.79)*twinkle*(2.*bell(length(sparkle)/.027)+.20*bell(length(sparkle)/.09)
       + .35*(bell(sparkle.x/.006)*bell(sparkle.y/.139)+bell(sparkle.x/.189)*bell(sparkle.y/.006)));
    vec2 corner=st-.5;
    c*=1.-dot(corner,corner)*.45;
    if(!localPair)c=film(c);
    c+=.019*(grain(gl_FragCoord.xy)-.5)*sqrt(max(c,vec3(.022)));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;

export async function create({ renderer, privateData }) {
  const oldShadows = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = true;
  const maps = assets();
  const mornings = room(false, maps),
    evenings = room(true, maps);
  const camera = new T.PerspectiveCamera(31, 1, 0.08, 40);
  const type = renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType;
  const target = () => new T.WebGLRenderTarget(2, 2, { type, depthTexture: new T.DepthTexture(2, 2) });
  const a = target(),
    b = target();
  const post = new T.Scene(),
    flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const center = new T.Vector2(0.58, 0.48);
  const uniforms = {
    beforeImage: { value: a.texture },
    afterImage: { value: b.texture },
    beforeZ: { value: a.depthTexture },
    afterZ: { value: b.depthTexture },
    radius: { value: 0.32 },
    center: { value: center },
    metric: { value: new T.Vector2(1, 1) },
    reverseTime: { value: false },
    localPair: { value: false },
    phase: { value: 0 },
  };
  const lens = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms,
      vertexShader: 'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
    }),
  );
  post.add(lens);
  let pair = null,
    pending = null,
    manual = false,
    pressed = false,
    disposed = false,
    request = 0;
  function resize(w, h) {
    w = max(1, Math.round(w));
    h = max(1, Math.round(h));
    a.setSize(w, h);
    b.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = (2 * Math.atan(Math.tan((PI * 31) / 360) * max(1, 1.25 / camera.aspect)) * 180) / PI;
    camera.updateProjectionMatrix();
    uniforms.metric.value.set(min(w, h) / w, min(w, h) / h);
  }
  function frame(world, target, t) {
    world.animate(t);
    renderer.setRenderTarget(target);
    renderer.render(world.scene, camera);
  }
  function render(t) {
    const phase = (TAU * t) / 24;
    uniforms.phase.value = phase;
    if (!manual) center.set(0.516 + 0.236 * sin(phase + 0.408), 0.51 + 0.105 * sin(phase * 2 + 0.424));
    const old = renderer.getRenderTarget();
    if (pair && uniforms.localPair.value) pair.draw(a, b, t);
    else {
      camera.position.set(
        0.401 * sin(phase - 0.668),
        2.21 + 0.118 * sin(2 * phase + 0.68),
        5.44 + 0.21 * cos(phase),
      );
      camera.lookAt(0.037 * sin(phase), 0.982 + 0.043 * sin(phase + 0.22), 0);
      frame(mornings, a, phase);
      frame(evenings, b, phase);
    }
    renderer.setRenderTarget(old);
    renderer.render(post, flat);
  }
  function pointer(kind, x, y, dx, dy) {
    if (kind === 'wheel') {
      const value = clamp(Math.round(uniforms.radius.value * 100) - Math.sign(dy) * 2, 12, 64);
      uniforms.radius.value = value / 100;
      return { radius: value };
    }
    if (kind === 'down') pressed = true;
    if (kind === 'up') pressed = false;
    if (pressed) {
      manual = true;
      center.set(clamp(x, 0, 1), clamp(1 - y, 0, 1));
    }
  }
  async function control(key, value) {
    if (key === 'radius') uniforms.radius.value = clamp(Number(value), 12, 64) / 100;
    if (key === 'reverse') uniforms.reverseTime.value = !!Number(value);
    if (key === 'source') {
      const id = ++request;
      if (!Number(value) || !privateData?.pair) {
        uniforms.localPair.value = false;
        return;
      }
      if (!pair) {
        pending ??= makePair(renderer).finally(() => (pending = null));
        pair = await pending;
      }
      if (disposed) {
        pair.dispose();
        return;
      }
      if (id === request) uniforms.localPair.value = true;
    }
  }
  function reset() {
    manual = false;
    pressed = false;
    uniforms.radius.value = 0.32;
    uniforms.reverseTime.value = false;
  }
  function dispose() {
    disposed = true;
    renderer.shadowMap.enabled = oldShadows;
    for (const world of [mornings.scene, evenings.scene, post])
      world.traverse((o) => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
        o.shadow?.dispose();
      });
    Object.values(maps).forEach((m) => m.dispose());
    pair?.dispose();
    a.dispose();
    b.dispose();
  }
  resize(renderer.domElement.width, renderer.domElement.height);
  return { render, resize, pointer, control, reset, dispose };
}
