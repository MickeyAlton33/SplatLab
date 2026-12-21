import * as T from 'three';

// Two camera-space surfaces keep the original photographed color and Gaussian
// depth while allowing a small dolly even on machines with limited GPU memory.
async function load(renderer, id, model) {
  const { w, h, aspect, fov, focus } = model;
  const [photo, response] = await Promise.all([
    new T.TextureLoader().loadAsync('/private/' + id + '.jpg'),
    fetch('/private/' + id + '.depth'),
  ]);
  if (!response.ok) throw Error('Capture depth unavailable');
  const depth = new Uint16Array(await response.arrayBuffer());
  if (depth.length !== w * h) throw Error('Incomplete capture surface');
  photo.colorSpace = T.SRGBColorSpace;
  photo.anisotropy = Math.min(6, renderer.capabilities.getMaxAnisotropy());
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(fov, aspect, 0.04, 35);
  const mesh = new T.PlaneGeometry(1, 1, w - 1, h - 1);
  const positions = mesh.attributes.position;
  const span = Math.tan((fov * Math.PI) / 360) * 2;
  for (let i = 0; i < depth.length; i++) {
    const x = (i % w) / (w - 1) - 0.5,
      y = 0.5 - Math.floor(i / w) / (h - 1);
    const z = Math.max(0.12, depth[i] / 1000);
    positions.setXYZ(i, z * x * span * aspect, z * y * span, -z);
  }
  const material = new T.MeshBasicMaterial({ map: photo, toneMapped: false, side: T.DoubleSide });
  scene.add(new T.Mesh(mesh, material));
  function draw(target, t) {
    const q = (t * Math.PI) / 12;
    const aspectOut = target.width / target.height;
    camera.aspect = aspectOut;
    camera.fov = (360 / Math.PI) * Math.atan(span * 0.455 * Math.min(1, aspect / aspectOut));
    camera.position.set(
      focus * 0.023 * Math.sin(q),
      focus * 0.009 * Math.cos(q),
      -focus * (0.021 + 0.018 * Math.cos(q)),
    );
    camera.lookAt(0, 0, -focus);
    camera.updateProjectionMatrix();
    const old = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(old);
  }
  return {
    draw,
    camera,
    dispose() {
      mesh.dispose();
      material.dispose();
      photo.dispose();
    },
  };
}

async function readPair() {
  const response = await fetch('/private/pair.json');
  if (!response.ok) throw Error('Connect two local scans first.');
  return response.json();
}

export async function makeRoom(renderer) {
  return load(renderer, 'a', (await readPair()).a);
}
export async function makePair(renderer) {
  const data = await readPair();
  const a = await load(renderer, 'a', data.a);
  const b = await load(renderer, 'b', data.b);
  return {
    draw(targetA, targetB, t) {
      a.draw(targetA, t);
      b.draw(targetB, t);
    },
    dispose() {
      a.dispose();
      b.dispose();
    },
  };
}
