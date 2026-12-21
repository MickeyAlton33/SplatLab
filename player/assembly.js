// A moving camera travels from one real, calibrated frame out to the
// reconstruction and then back inside the finished radiance field.
import * as T from 'three';
import { sources } from './assets.js';

const v = (a) => new T.Vector3(...a);
const smooth = (a, b, t) => T.MathUtils.smoothstep(t, a, b);
const pose = (pos, dir, up) => {
  const m = new T.Matrix4().lookAt(pos, pos.clone().add(dir), up);
  return new T.Quaternion().setFromRotationMatrix(m);
};

async function cloud(scene, name, size) {
  const response = await fetch('/process/' + name + '.bin');
  const data = new Float32Array(await response.arrayBuffer());
  const attr = new T.InterleavedBuffer(data, 7);
  const geo = new T.BufferGeometry();
  for (const [k, start, count] of [
    ['position', 0, 3],
    ['rgb', 3, 3],
    ['rank', 6, 1],
  ]) {
    geo.setAttribute(k, new T.InterleavedBufferAttribute(attr, count, start));
  }
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      stage: { value: 0 },
      alpha: { value: 1 },
      radius: {
        value: ((size * innerHeight) / 1080) * Math.min(2.6, Math.pow(260000 / (data.length / 7), 0.24)),
      },
    },
    vertexShader: [
      'attribute vec3 rgb; attribute float rank; varying vec3 c;',
      'uniform float stage,radius; void main(){',
      'vec4 p=modelViewMatrix*vec4(position,1.);',
      'float d=smoothstep(0.,.085,stage-rank);',
      'c=mix(vec3(1.,.74,.31),min(vec3(1.),rgb*1.16+.064),d);',
      'gl_Position=projectionMatrix*p;',
      'gl_PointSize=clamp(radius*4./max(.1,-p.z),1.8,12.)*(1.55-.55*d);',
      'if(stage<rank)gl_Position=vec4(2.,2.,2.,1.);}',
    ].join('\n'),
    fragmentShader: [
      'varying vec3 c;uniform float alpha;void main(){',
      'float r=length(gl_PointCoord-.5);if(r>.5)discard;',
      'gl_FragColor=vec4(c,alpha*(1.-smoothstep(.29,.50,r)));}',
    ].join('\n'),
  });
  const obj = new T.Points(geo, mat);
  obj.frustumCulled = false;
  scene.add(obj);
  return {
    data,
    show(t, a) {
      obj.visible = a > 0.003;
      mat.uniforms.stage.value = 1.1 * t;
      mat.uniforms.alpha.value = a;
    },
  };
}

function lines(points, color) {
  const geo = new T.BufferGeometry().setFromPoints(points);
  return new T.LineSegments(
    geo,
    new T.LineBasicMaterial({
      color,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
}

export async function assemble(demo) {
  const { renderer } = demo,
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(44, 16 / 9, 0.008, 75);
  const w = innerWidth,
    h = innerHeight;
  const composite = document.createElement('canvas');
  composite.width = w;
  composite.height = h;
  const ctx = composite.getContext('2d', { alpha: false });
  scene.background = new T.Color(0.002, 0.004, 0.009);
  const [info, sparse, dense] = await Promise.all([
    sources(),
    cloud(scene, 'sparse', 3.2),
    cloud(scene, 'dense', 2.3),
  ]);
  const up = v([0, 0, 1]);
  const loader = new T.TextureLoader(),
    count = Math.min(28, info.views.length);
  const first = demo.at(0, 0),
    end = v(first.eye),
    fwd = v(first.dir).normalize();
  const viewQ = pose(end, fwd, up);
  // Use an actual point on the final line of sight as an approximate orbit center.
  const ds = [];
  for (let i = 0; i < sparse.data.length; i += 7) {
    const p = new T.Vector3().fromArray(sparse.data, i).sub(end);
    const z = p.dot(fwd);
    if (z > 0.1 && z / p.length() > 0.88) ds.push(z);
  }
  ds.sort((a, b) => a - b);
  const distance = Math.min(4, ds[Math.floor(ds.length * 0.5)] || 2.2);
  const center = end.clone().addScaledVector(fwd, distance);
  const rig = [];
  for (let i = 0; i < count; i++) {
    const src = info.views[Math.round((i * (info.views.length - 1)) / (count - 1))];
    const eye = v(src.eye),
      dir = v(src.dir),
      vert = v(src.up),
      right = dir.clone().cross(vert);
    const q = pose(eye, dir, vert);
    const depth = 0.3,
      a = (depth * info.imageWidth) / src.f / 2,
      b = (depth * info.imageHeight) / src.f / 2;
    const mid = eye.clone().addScaledVector(dir, depth);
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) =>
      mid
        .clone()
        .addScaledVector(right, x * a)
        .addScaledVector(vert, y * b),
    );
    const rays = [];
    corners.forEach((p, j) => rays.push(eye, p, p, corners[(j + 1) % 4]));
    if (i) rays.push(eye, rig.at(-1).eye);
    const border = lines(rays, 0xffba61);
    const image = await loader.loadAsync('/detail/' + src.k + '.jpg');
    image.colorSpace = T.SRGBColorSpace;
    const photo = new T.Mesh(
      new T.PlaneGeometry(2 * a, 2 * b),
      new T.MeshBasicMaterial({
        map: image,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    );
    photo.position.copy(mid);
    photo.quaternion.copy(q);
    const hits = [];
    for (let j = i * 7; j < sparse.data.length && hits.length < 22; j += count * 7) {
      const p = new T.Vector3().fromArray(sparse.data, j),
        delta = p.clone().sub(eye);
      const z = delta.dot(dir);
      if (
        z > depth &&
        Math.abs(delta.dot(right)) * depth < a * z &&
        Math.abs(delta.dot(vert)) * depth < b * z
      )
        hits.push(eye, p);
    }
    const spokes = lines(hits, 0x65dcff);
    scene.add(photo, border, spokes);
    rig.push({ eye, mid, dir, q, a, b, photo, border, spokes });
  }
  const hero = rig[0];
  const start = hero.mid
    .clone()
    .addScaledVector(
      hero.dir,
      (-1.1 * Math.max(hero.b, (hero.a * 9) / 16)) / Math.tan((22 * Math.PI) / 180),
    );
  const right = fwd.clone().cross(up).normalize();
  return async (t) => {
    const lift = smooth(0.055, 0.37, t),
      land = smooth(0.51, 0.816, t),
      resolve = smooth(0.774, 0.864, t);
    const angle = 0.24 + 1.17 * smooth(0.125, 0.41, t) - 0.77 * smooth(0.41, 0.72, t);
    const wide = center
      .clone()
      .addScaledVector(fwd, -Math.cos(angle) * 4.45)
      .addScaledVector(right, -Math.sin(angle) * 4.45)
      .addScaledVector(up, 1.24 + 1.35 * Math.sin(t * Math.PI));
    const target = hero.mid.clone().lerp(center, smooth(0.175, 0.57, t));
    camera.position.copy(start).lerp(wide, lift).lerp(end, land);
    const gaze = pose(camera.position, target.clone().sub(camera.position), up);
    camera.quaternion
      .copy(hero.q)
      .slerp(gaze, smooth(0.04, 0.103, t))
      .slerp(viewQ, land);
    camera.fov = T.MathUtils.lerp(44, first.fov, land);
    camera.updateProjectionMatrix();
    rig.forEach(({ photo, border, spokes }, i) => {
      const k = i / (count - 1),
        age = t - 0.11 - 0.23 * k;
      photo.material.opacity =
        i === 0
          ? 1 - smooth(0.14, 0.35, t)
          : 0.78 * smooth(0, 0.035, age) * (1 - smooth(0.036, 0.175, age));
      border.material.opacity = 0.83 * smooth(0, 0.044, age) * (1 - smooth(0.41, 0.57, t));
      spokes.material.opacity = 0.23 * smooth(0.065, 0.107, age) * (1 - smooth(0.116, 0.185, age));
      for (const obj of [photo, border, spokes]) obj.visible = obj.material.opacity > 0.002;
    });
    sparse.show(smooth(0.21, 0.5, t), 1 - smooth(0.45, 0.62, t));
    dense.show(smooth(0.395, 0.704, t), 1);
    ctx.globalAlpha = 1;
    if (resolve < 1) {
      renderer.setRenderTarget(null);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, 0, 0);
    }
    if (resolve > 0) {
      demo.aim(demo.at(0, smooth(0.84, 1, t)));
      demo.draw(true);
      await demo.lens.settle(demo.camera);
      await new Promise((r) => setTimeout(r, 25));
      demo.draw(true);
      ctx.globalAlpha = resolve;
      ctx.drawImage(renderer.domElement, 0, 0);
    }
    ctx.globalAlpha = 1 - smooth(0, 0.032, t) + smooth(0.959, 1, t);
    ctx.fillStyle = '#030509';
    ctx.fillRect(0, 0, w, h);
    return composite.toDataURL('image/jpeg', 0.98).split(',')[1];
  };
}
