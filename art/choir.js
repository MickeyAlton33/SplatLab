// A Choir of One. Each figure follows a single six-second movement canon.
// All poses and trails are functions of time, including after a seek.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = 2 * Math.PI,
  COUNT = 12,
  PERIOD = 6,
  STEPS = 180;
const clamp = T.MathUtils.clamp;
const phase = (t) => t - Math.floor(t / PERIOD) * PERIOD;
const vector = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const unit = (x, y, z) => vector(x, y, z).normalize();
const key = (name) =>
  name
    .toLowerCase()
    .replace(/^mixamorig[:_]?/, '')
    .replace(/[^a-z0-9]/g, '');
const down = vector(0, -1, 0);

function mesh(parent, geometry, material) {
  const obj = new T.Mesh(geometry, material);
  parent.add(obj);
  return obj;
}

// Build one reusable articulated bronze figure for a checkout without a GLB.
function sculpture() {
  const root = new T.Group();
  const pearl = new T.MeshStandardMaterial({ color: 0xe7ccad, roughness: 0.43, metalness: 0.22 });
  const basalt = new T.MeshStandardMaterial({ color: 0x253743, roughness: 0.38, metalness: 0.42 });
  const gold = new T.MeshStandardMaterial({ color: 0xd3914e, roughness: 0.33, metalness: 0.58 });
  const sphere = new T.SphereGeometry(1, 18, 12);
  const joint = (parent, name, x, y, z) => {
    const bone = new T.Bone();
    bone.position.set(x, y, z);
    bone.name = name;
    parent.add(bone);
    return bone;
  };
  function form(parent, material, x, y, z, a, b, c) {
    const piece = mesh(parent, sphere, material);
    piece.position.set(x, y, z);
    piece.scale.set(a, b, c);
    return piece;
  }
  // Radial sections, with narrow pleats around the cloth.
  function profile(parent, material, rows, fold = 0) {
    const N = 40,
      vertices = [],
      index = [];
    for (let j = 0; j < rows.length; j++) {
      const [y, a, b, z = 0] = rows[j];
      for (let i = 0; i < N; i++) {
        const theta = (i * TAU) / N,
          fluting = 1 + fold * Math.cos(10 * theta + j * 0.22);
        vertices.push(a * Math.sin(theta) * fluting, y, z + b * Math.cos(theta) * fluting);
        if (j) {
          const k = j * N + i,
            l = j * N + ((i + 1) % N);
          index.push(k - N, l - N, k, l - N, l, k);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    mesh(parent, geo, material);
  }
  const hips = joint(root, 'pelvis', 0, 0.94, 0);
  form(hips, basalt, 0, 0.01, 0, 0.174, 0.14, 0.124);
  const spine = joint(hips, 'spine', 0, 0.105, 0);
  profile(
    spine,
    basalt,
    [
      [-0.07, 0.172, 0.122],
      [0.05, 0.122, 0.095],
      [0.16, 0.145, 0.101],
      [0.28, 0.16, 0.111],
    ],
    0.055,
  );
  profile(spine, gold, [
    [0.051, 0.129, 0.101],
    [0.068, 0.128, 0.1],
  ]);
  const chest = joint(spine, 'chest', 0, 0.205, 0);
  profile(
    chest,
    pearl,
    [
      [-0.04, 0.152, 0.113],
      [0.053, 0.176, 0.118, 0.008],
      [0.138, 0.2, 0.105],
      [0.185, 0.143, 0.09],
      [0.211, 0.056, 0.052],
    ],
    0.022,
  );
  const neck = joint(chest, 'neck', 0, 0.189, 0);
  form(neck, pearl, 0, 0.045, 0, 0.059, 0.1, 0.055);
  const head = joint(neck, 'head', 0, 0.118, 0);
  form(head, pearl, 0, 0.06, 0.011, 0.092, 0.13, 0.103);
  form(head, basalt, 0, 0.1, -0.014, 0.096, 0.118, 0.103);
  form(head, gold, 0, 0.067, 0.077, 0.087, 0.034, 0.044);
  form(head, basalt, 0, 0.07, -0.104, 0.057, 0.066, 0.052);
  for (const [s, side] of [
    [1, 'l'],
    [-1, 'r'],
  ]) {
    const shoulder = joint(chest, 'clavicle' + side, s * 0.045, 0.164, 0.006);
    const u = joint(shoulder, 'upperarm' + side, s * 0.15, -0.01, 0);
    form(u, pearl, 0, 0, 0, 0.073, 0.072, 0.069);
    profile(
      u,
      pearl,
      [
        [-0.298, 0.037, 0.039],
        [-0.227, 0.049, 0.051],
        [-0.134, 0.059, 0.067],
        [-0.036, 0.07, 0.069],
        [0.012, 0.068, 0.067],
      ],
      0.018,
    );
    const elbow = joint(u, 'forearm' + side, 0, -0.295, 0);
    form(elbow, gold, 0, 0, 0, 0.045, 0.046, 0.048);
    profile(elbow, pearl, [
      [-0.275, 0.026, 0.028],
      [-0.119, 0.044, 0.044],
      [-0.067, 0.047, 0.049],
      [-0.01, 0.041, 0.044],
    ]);
    const wrist = joint(elbow, 'hand' + side, 0, -0.274, 0);
    form(wrist, gold, 0, 0, 0, 0.033, 0.022, 0.034);
    form(wrist, pearl, 0, -0.047, 0, 0.027, 0.06, 0.043);
    for (let f = 0; f < 4; f++) {
      const length = [0.034, 0.044, 0.047, 0.043][f];
      form(wrist, pearl, -s * 0.004, -0.084 - length * 0.63, (f - 1.5) * 0.018, 0.009, length, 0.009);
    }
    form(wrist, pearl, -s * 0.018, -0.043, 0.038, 0.013, 0.042, 0.014).rotation.x = -0.47;
    const thigh = joint(hips, 'thigh' + side, 0.093 * s, -0.015, 0);
    profile(
      thigh,
      basalt,
      [
        [-0.43, 0.054, 0.06],
        [-0.21, 0.071, 0.08],
        [0, 0.091, 0.101],
        [0.047, 0.083, 0.097],
      ],
      0.015,
    );
    const knee = joint(thigh, 'shin' + side, 0, -0.415, 0);
    form(knee, basalt, 0, 0, 0, 0.055, 0.064, 0.063);
    profile(knee, basalt, [
      [-0.431, 0.035, 0.041],
      [-0.296, 0.044, 0.046],
      [-0.135, 0.062, 0.067, -0.014],
      [0, 0.049, 0.055],
    ]);
    const ankle = joint(knee, 'foot' + side, 0, -0.425, 0);
    form(ankle, gold, 0, 0.002, 0, 0.04, 0.028, 0.047);
    form(ankle, pearl, 0, -0.038, 0.057, 0.057, 0.046, 0.13);
  }
  return root;
}

// Combine static multi-material parts such as footwear before cloning the rig.
// The original vertex color is retained as a multiplier of the base color.
function batchRigid(root) {
  const groups = [];
  root.traverse((o) => {
    if (
      o.children.length >= 4 &&
      o.children.every(
        (c) =>
          c.isMesh &&
          !c.isSkinnedMesh &&
          !c.children.length &&
          !c.material.map &&
          c.material.color &&
          c.geometry.index &&
          !Object.keys(c.geometry.morphAttributes).length,
      )
    )
      groups.push(o);
  });
  for (const group of groups) {
    const parts = group.children.map((c) => {
      c.updateMatrix();
      const g = c.geometry.clone().applyMatrix4(c.matrix);
      const src = g.attributes.color;
      const color = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < color.length / 3; i++) {
        color[3 * i] = c.material.color.r * (src ? src.getX(i) : 1);
        color[3 * i + 1] = c.material.color.g * (src ? src.getY(i) : 1);
        color[3 * i + 2] = c.material.color.b * (src ? src.getZ(i) : 1);
      }
      for (const k of Object.keys(g.attributes))
        if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.setAttribute('color', new T.BufferAttribute(color, 3));
      return g;
    });
    const batch = mergeGeometries(parts);
    if (batch) {
      group.clear();
      mesh(group, batch, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
    }
    for (const p of parts) p.dispose();
  }
}

async function dancer(privateData) {
  if (!privateData?.performer) return sculpture();
  const [file, stance] = await Promise.all([
    new GLTFLoader().loadAsync('/private/performer.glb'),
    fetch('/private/stance.json').then((r) => (r.ok ? r.json() : {})),
  ]);
  const figure = file.scene,
    rest = new Map(Object.entries(stance).map(([k, q]) => [key(k), q]));
  batchRigid(figure);
  figure.traverse((o) => {
    if (o.isBone && rest.has(key(o.name))) o.quaternion.fromArray(rest.get(key(o.name)));
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    if (m.map) m.map.anisotropy = 4;
    if (/fiber|strand/i.test(m.name)) {
      m.side = T.DoubleSide;
      m.roughness = 0.87;
      m.metalness = 0;
      o.userData.strand = true;
      // Hair ribbons use pairs of triangles. Keep a sparse, representative
      // selection in the ensemble, retaining the full mesh for closer views.
      const g = o.geometry;
      if (g.index && g.index.count > 90000 && g.index.count % 6 === 0) {
        const idx = g.index.array,
          trimmed = [];
        for (let i = 0; i < idx.length; i += 6) {
          if (Math.imul(i / 6 + 13, 2654435761) >>> 0 < 1288490188) {
            for (let k = 0; k < 6; k++) trimmed.push(idx[i + k]);
          }
        }
        const reduced = new T.BufferGeometry();
        reduced.attributes = { ...g.attributes };
        reduced.setIndex(trimmed);
        o.userData.sparse = true;
        o.geometry = reduced;
        reduced.userData.dense = g;
      }
    }
  });
  return figure;
}

// Upper arm and forearm directions in the unrotated body frame. The
// asymmetric timings give a lift, an open palm, a gathering and a bow.
const score = [
  [0, 0.23, -0.96, 0.09, 0.11, -0.96, 0.26],
  [0.54, 0.39, -0.74, 0.55, -0.27, -0.14, 0.95],
  [1.02, 0.68, 0.08, 0.72, 0.15, 0.83, 0.53],
  [1.55, 0.32, 0.82, 0.45, 0.09, 0.98, 0.15],
  [2.25, 0.45, 0.81, 0.36, -0.35, 0.93, 0.14],
  [2.82, 0.77, 0.47, 0.34, 0.47, 0.82, 0.31],
  [3.31, 0.96, 0.04, 0.29, 0.88, 0.04, 0.47],
  [3.92, 0.83, -0.43, 0.37, -0.24, 0.33, 0.91],
  [4.45, 0.31, -0.85, 0.43, -0.82, 0.49, 0.29],
  [5.04, 0.2, -0.92, 0.31, -0.65, -0.58, 0.5],
  [5.59, 0.22, -0.96, 0.16, -0.22, -0.91, 0.4],
];
function armVector(t, side, j, v) {
  let i = 0;
  while (i < score.length - 1 && score[i + 1][0] <= t) i++;
  const n = score.length,
    a = score[(i + n - 1) % n],
    b = score[i],
    c = score[(i + 1) % n],
    d = score[(i + 2) % n];
  const u = (t - b[0]) / ((c[0] || PERIOD) - b[0]);
  const mix = (k) =>
    b[k] +
    0.5 *
      u *
      (c[k] -
        a[k] +
        u * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + u * (3 * b[k] - a[k] - 3 * c[k] + d[k])));
  return v.set(side * mix(j), mix(j + 1), mix(j + 2)).normalize();
}

function instrument(model) {
  const frame = new T.Group();
  frame.add(model);
  frame.updateMatrixWorld(true);
  const bones = {},
    strands = [];
  model.traverse((b) => {
    if (b.isBone) bones[key(b.name)] = b;
    if (b.userData.strand)
      strands.push({ mesh: b, sparse: b.geometry, dense: b.geometry.userData.dense });
  });
  for (const k of [
    'pelvis',
    'head',
    'upperarml',
    'upperarmr',
    'forearml',
    'forearmr',
    'handl',
    'handr',
  ]) {
    if (!bones[k]) throw new Error('The performer requires a humanoid rig with paired arm chains.');
  }
  const axes = {};
  for (const [k, bone] of Object.entries(bones)) {
    const basis = bone.getWorldQuaternion(new T.Quaternion());
    axes[k] = { basis, pre: bone.quaternion.clone().multiply(basis.clone().invert()) };
  }
  const delta = new T.Quaternion(),
    angles = new T.Euler();
  const apply = (k, q) => {
    const b = bones[k],
      a = axes[k];
    if (b) b.quaternion.copy(a.pre).multiply(q).multiply(a.basis);
  };
  function turn(k, x, y = 0, z = 0) {
    apply(k, delta.setFromEuler(angles.set(x, y, z, 'YXZ')));
  }
  function direction(a, b) {
    return bones[b].getWorldPosition(vector()).sub(bones[a].getWorldPosition(vector())).normalize();
  }
  const arms = [
    [1, 'l'],
    [-1, 'r'],
  ].map(([side, k]) => ({
    side,
    k,
    upper: direction('upperarm' + k, 'forearm' + k),
    lower: direction('forearm' + k, 'hand' + k),
  }));
  const hip = bones.pelvis.position.clone();
  // Calibrate sole clearance from the rig when possible. The procedural
  // dancer's ankles sit just above the stage.
  let bottom = 0;
  for (const ankle of [bones.footl, bones.footr])
    if (ankle) {
      const box = new T.Box3().setFromObject(ankle);
      if (!box.isEmpty() && Math.abs(box.min.y) < 0.13) bottom = Math.min(0.1, box.min.y);
    }
  model.position.y -= bottom;
  const upper = new T.Quaternion(),
    lower = new T.Quaternion(),
    a = vector(),
    b = vector();
  function move(t) {
    const s = phase(t),
      u = (s * TAU) / PERIOD;
    const bow = Math.exp(-3.1 * (s - 5.05) ** 2) * Math.sin((Math.PI * s) / PERIOD) ** 0.55;
    const settle = 0.5 + 0.5 * Math.cos(u + 0.55);
    const knee = 0.06 + 0.18 * settle + 0.22 * bow;
    bones.pelvis.position.copy(hip);
    bones.pelvis.position.y -= 0.81 * (1 - Math.cos(0.5 * knee)) + 0.025 * knee;
    const sway = 0.034 * Math.sin(u - 0.53);
    turn('spine', -0.061 * Math.sin(u - 0.4) + 0.12 * bow, 0.16 * Math.sin(u + 0.12), sway);
    turn('chest', -0.032 * Math.sin(u) + 0.125 * bow, 0.145 * Math.sin(u - 0.43), sway * 0.68);
    turn('neck', 0.022 * Math.cos(u) - 0.073 * Math.sin(u), 0.058 * Math.cos(u));
    turn(
      'head',
      0.086 * Math.cos(u + 0.98) + 0.11 * bow,
      0.18 * Math.sin(u + 0.16),
      -0.042 * Math.cos(u + 0.35),
    );
    for (const arm of arms) {
      const { side, k } = arm;
      const beat = phase(s - (side > 0 ? 0.65 : 0));
      const wave = (TAU * beat) / PERIOD;
      turn('thigh' + k, -0.5 * knee, 0, 0);
      turn('shin' + k, knee);
      turn('foot' + k, -0.5 * knee);
      turn('clavicle' + k, 0, -side * 0.04 * Math.sin(wave), side * 0.075 * (1 - Math.cos(wave)));
      armVector(beat, side, 1, a);
      armVector(beat, side, 4, b);
      upper.setFromUnitVectors(arm.upper, a);
      apply('upperarm' + k, upper);
      // Bend relative to the already rotated upper arm, preserving bone roll.
      b.applyQuaternion(upper.invert());
      lower.setFromUnitVectors(arm.lower, b);
      apply('forearm' + k, lower);
      turn(
        'hand' + k,
        -0.115 * Math.sin(wave + 0.25),
        side * 0.2 * Math.sin(wave - 0.42),
        side * 0.19 * Math.sin(wave - 0.4),
      );
    }
  }
  function fingers(side, out) {
    const bone = bones['hand' + side];
    const index = bones['middle3' + side];
    if (index) return out.set(0, 0.018, 0).applyMatrix4(index.matrixWorld);
    return out.copy(down).multiplyScalar(0.147).applyMatrix4(bone.matrixWorld);
  }
  return { frame, move, strands, fingers };
}

const vertex = `varying vec3 world; varying vec2 tc;
void main(){tc=uv;vec4 w=modelMatrix*vec4(position,1.);world=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
function stage(scene, mirror) {
  const clock = { value: 0 },
    radius = { value: 3.5 },
    size = { value: new T.Vector2() };
  const surface = new T.ShaderMaterial({
    uniforms: { clock, radius, size, water: { value: mirror.texture } },
    vertexShader: vertex,
    fragmentShader: `
    varying vec3 world;uniform float clock,radius;uniform vec2 size;uniform sampler2D water;
    float ring(float z,float w){return 1.-smoothstep(w,w+fwidth(z)*1.4,abs(z));}
    void main(){
      vec2 p=world.xz;
      float r=length(p),a=atan(p.x,p.y),t=clock;
      float spoke=mod(a+.261799,.523599)-.261799;
      vec2 foot=vec2(sin(spoke),cos(spoke))*r-vec2(0.,radius);
      float dist=length(foot);
      vec2 uv=gl_FragCoord.xy/size;
      float wave=sin(33.*r+sin(p.x*8.-3.*t)+.8*sin(p.y*8.+4.*t)-6.*t);
      float glint=sin(40.*p.y+8.*p.x+3.*sin(p.y*7.+4.*t)+wave);
      vec2 ripple=vec2(wave,glint)*(.0018+.0018*smoothstep(.4,3.5,dist));
      vec3 ref=texture2D(water,vec2(1.-uv.x,uv.y)+ripple).rgb;
      vec3 base=vec3(.008,.023,.034)+vec3(.015,.055,.07)*(.5+.5*sin(2.*a+2.*t))*exp(-.14*r);
      vec3 c=mix(base,ref,.38+.10*wave);
      vec3 gold=vec3(1.,.49,.17);
      float line=ring(r-radius-.63,.007)+ring(r-radius+.59,.004)+ring(r-radius-.71,.002);
      float arc=ring(dist-.423,.004)*.42+ring(dist-.449,.002)*.22;
      float rim=ring(r-1.05,.005)+ring(r-1.14,.004)*.33;
      float light=pow(.5+.5*cos(a-4.*t),5.);
      c+=gold*((.18+.58*light)*(line+rim+arc)+.35*exp(-dist*dist*3.)*(.3+light));
      c+=vec3(.36,.23,.092)*exp(-r*.93)*(.45+.19*wave+.14*glint);
      c+=vec3(.1,.16,.17)*pow(max(glint*wave,0.),5.)*exp(-.17*r);
      c*=1.-.81*exp(-dot(foot*vec2(3.6,4.3),foot*vec2(3.6,4.3)));
      c=mix(c,vec3(.067,.114,.137),smoothstep(8.,55.,r));
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
  });
  const water = mesh(scene, new T.PlaneGeometry(160, 160), surface);
  water.rotation.x = -Math.PI / 2;
  const sky = mesh(
    scene,
    new T.SphereGeometry(64, 40, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: vertex,
      uniforms: { clock },
      fragmentShader: `varying vec3 world; uniform float clock;
    void main(){
      vec3 d=normalize(world-cameraPosition);
      float az=atan(d.x,d.z),y=abs(d.y);
      float beam=.3*pow(.5+.5*sin(17.*az+2.*sin(5.*az+clock)+6.*y),4.);
      vec3 c=mix(vec3(.068,.114,.137),vec3(.002,.005,.018),smoothstep(0.,.44,y));
      c+=vec3(.044,.102,.145)*beam*exp(-6.*y);
      c+=vec3(.22,.075,.029)*pow(.5+.5*cos(az+.8),5.)*exp(-9.*y);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  sky.renderOrder = -2;
  const center = new T.Group();
  scene.add(center);
  mesh(
    center,
    new T.SphereGeometry(0.81, 64, 48),
    new T.ShaderMaterial({
      uniforms: { clock },
      vertexShader: vertex,
      fragmentShader: `varying vec3 world; uniform float clock;
    void main(){
      vec3 n=normalize(world-modelMatrix[3].xyz);
      float edge=1.-max(0.,dot(normalize(cameraPosition-world),n));
      float v=sin(n.x*12.+n.z*5.+clock)+sin(n.z*8.-3.*clock);
      float marble=pow(.5+.5*sin(n.y*20.+v*2.+clock),3.);
      float l=dot(n,normalize(vec3(sin(clock),.68,cos(clock))));
      vec3 c=vec3(.004,.012,.022)+vec3(.026,.079,.093)*(.38+marble)*max(l,0.);
      c+=vec3(1.,.51,.15)*pow(edge,5.)*(.48+.52*l)+vec3(1.,.86,.55)*pow(edge,15.)*2.;
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`.replace('varying vec3 world;', 'varying vec3 world; uniform mat4 modelMatrix;'),
    }),
  );
  const halo = mesh(
    center,
    new T.PlaneGeometry(4.3, 4.3),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: vertex,
      fragmentShader: `varying vec2 tc;
    void main(){
      float d=abs(length(tc-.5)-.189);
      gl_FragColor=vec4(1.,.65,.27,.32*exp(-d*22.)+.62*exp(-d*170.));
    }`,
    }),
  );
  const orbit = new T.Group();
  center.add(orbit);
  for (let i = 0; i < 2; i++) {
    const wire = mesh(
      orbit,
      new T.TorusGeometry(1.1 + 0.11 * i, 0.004, 5, 150),
      new T.MeshBasicMaterial({ color: i ? 0xe7a665 : 0xffda97 }),
    );
    wire.rotation.x = 1.23 + 0.75 * i;
    wire.rotation.y = i * 0.82 - 0.45;
  }
  const dust = [];
  for (let i = 1; i <= 1050; i++) {
    const a = i * 2.39996,
      r = 1.34 + Math.sqrt(i / 1050) * 9;
    dust.push(r * Math.cos(a), 0.11 + 5 * ((i * 0.311529) % 1) ** 2, r * Math.sin(a));
  }
  const ge = new T.BufferGeometry();
  ge.setAttribute('position', new T.Float32BufferAttribute(dust, 3));
  const fireflies = new T.Points(
    ge,
    new T.PointsMaterial({
      size: 0.015,
      color: 0xffdda0,
      transparent: true,
      opacity: 0.63,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  scene.add(fireflies);
  return {
    water,
    halo,
    size,
    radius,
    update(t) {
      clock.value = (TAU * t) / 24;
      center.position.y = 1.84 + 0.14 * Math.sin(clock.value * 4);
      orbit.rotation.y = clock.value * 2;
      fireflies.rotation.y = 0.15 * Math.sin(clock.value);
    },
  };
}

function traces(scene, source) {
  const samples = [];
  for (let i = 0; i < STEPS; i++) {
    source.move((i * PERIOD) / STEPS);
    source.frame.updateMatrixWorld(true);
    samples.push(['l', 'r'].map((side) => source.fingers(side, vector())));
  }
  const N = 38;
  const positions = new T.BufferAttribute(new Float32Array(COUNT * 2 * N * 3), 3);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', positions);
  const colors = [],
    indices = [];
  for (let i = 0; i < positions.count; i++) {
    const j = i % N,
      k = (1 - j / N) ** 2;
    colors.push(0.97 * k, 0.53 * k, 0.14 * k);
    if (j) indices.push(i - 1, i);
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const streaks = new T.LineSegments(
    geometry,
    new T.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      opacity: 0.83,
    }),
  );
  streaks.frustumCulled = false;
  scene.add(streaks);
  const pin = new T.InstancedMesh(
    new T.SphereGeometry(0.013, 8, 6),
    new T.MeshBasicMaterial({ color: 0xffdfa3 }),
    COUNT * 2,
  );
  pin.frustumCulled = false;
  scene.add(pin);
  const point = vector(),
    transform = new T.Matrix4();
  return (actor, i, beat) => {
    for (let side = 0; side < 2; side++) {
      for (let j = 0; j < N; j++) {
        const k = (phase(beat - (0.73 * j) / N) / PERIOD) * STEPS,
          f = Math.floor(k) % STEPS;
        point
          .copy(samples[f][side])
          .lerp(samples[(f + 1) % STEPS][side], k - Math.floor(k))
          .applyMatrix4(actor.frame.matrix);
        positions.setXYZ((i * 2 + side) * N + j, point.x, point.y, point.z);
        if (!j) pin.setMatrixAt(2 * i + side, transform.makeTranslation(point.x, point.y, point.z));
      }
    }
    positions.needsUpdate = true;
    pin.instanceMatrix.needsUpdate = true;
  };
}

export async function create({ renderer, privateData }) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38, 1, 0.05, 110);
  const mirrorCamera = camera.clone();
  const reflection = new T.WebGLRenderTarget(320, 180);
  const theater = stage(scene, reflection);
  const light = (type, color, power, x, y, z) => {
    const source = new type(color, power);
    source.position.set(x, y, z);
    scene.add(source);
    return source;
  };
  scene.add(new T.HemisphereLight(0xe2edff, 0x4b3b49, 1.03));
  const keyLight = light(T.DirectionalLight, 0xffdbb2, 2.72, 4, 5, 3);
  const rim = light(T.DirectionalLight, 0x8adbff, 3.4, -3, 2, -4);
  light(T.PointLight, 0xff994e, 23, 0, 1.8, 0);
  const template = await dancer(privateData);
  const ensemble = Array.from({ length: COUNT }, () => instrument(cloneRig(template)));
  const line = traces(scene, ensemble[0]);
  for (const actor of ensemble) scene.add(actor.frame);
  const target = vector();
  let orbit = 0,
    tilt = 0,
    zoom = 1,
    dragging = false;
  let radius = 3.5,
    delay = 0.5;
  function resize(w, h) {
    camera.aspect = mirrorCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    mirrorCamera.updateProjectionMatrix();
    theater.size.value.set(w, h);
    const scale = Math.min(0.44, 768 / w);
    reflection.setSize(Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)));
  }
  const px = renderer.getDrawingBufferSize(new T.Vector2());
  resize(px.x, px.y);
  function render(t) {
    const cycle = (t * TAU) / 24,
      arc = Math.cos(2 * cycle);
    const az = orbit + cycle + 0.256 - 0.128 * Math.sin(2 * cycle);
    const elevation = clamp(0.51 + 0.316 * arc - 0.241 * Math.cos(cycle) + tilt, 0.064, 1.516);
    const distance = Math.max(
      radius + 2.43,
      (10.52 +
        2.58 * arc -
        0.64 * Math.sin(cycle) +
        (radius - 3.5) * 1.58 +
        Math.max(0, 1 / camera.aspect - 0.81) * (radius + 1.1) * 2.73) *
        zoom,
    );
    target.set(0, 0.89 - 0.185 * arc, 0);
    const x = distance * Math.cos(elevation) * Math.sin(az),
      z = distance * Math.cos(elevation) * Math.cos(az);
    camera.position.set(x, distance * Math.sin(elevation) + target.y, z);
    camera.lookAt(target);
    mirrorCamera.position.copy(camera.position);
    mirrorCamera.position.y *= -1;
    mirrorCamera.up.set(0, -1, 0);
    mirrorCamera.lookAt(0, -target.y, 0);
    keyLight.position.set(Math.sin(az - 0.68), 0.91, Math.cos(az - 0.68));
    rim.position.set(-Math.sin(az - 0.4), 0.43, -Math.cos(az - 0.4));
    theater.update(t);
    theater.radius.value = radius;
    for (let i = 0; i < COUNT; i++) {
      const actor = ensemble[i],
        theta = (TAU * i) / COUNT,
        beat = t - delay * i;
      actor.frame.position.set(radius * Math.sin(theta), 0, radius * Math.cos(theta));
      actor.frame.rotation.y = theta;
      actor.frame.updateMatrix();
      actor.move(beat);
      line(actor, i, beat);
      const close = camera.position.distanceTo(actor.frame.position) < 6;
      for (const s of actor.strands) {
        s.mesh.visible = false;
        if (s.dense) s.mesh.geometry = close ? s.dense : s.sparse;
      }
    }
    const previous = renderer.getRenderTarget();
    theater.water.visible = false;
    theater.halo.quaternion.copy(mirrorCamera.quaternion);
    renderer.setRenderTarget(reflection);
    renderer.render(scene, mirrorCamera);
    for (const actor of ensemble) for (const s of actor.strands) s.mesh.visible = true;
    theater.water.visible = true;
    theater.halo.quaternion.copy(camera.quaternion);
    renderer.setRenderTarget(previous);
    renderer.render(scene, camera);
  }
  function pointer(kind, x, y, dx, dy) {
    if (kind === 'down') dragging = true;
    if (kind === 'up' || kind === 'cancel') dragging = false;
    if (kind === 'move' && dragging) {
      orbit -= TAU * dx;
      tilt = clamp(tilt + dy * 2.8, -1.2, 1.32);
    }
    if (kind === 'wheel') zoom = clamp(zoom * Math.exp(0.084 * Math.sign(dy)), 0.69, 1.72);
  }
  function control(k, v) {
    if (k === 'radius') radius = clamp(Number(v), 2.7, 4.5);
    if (k === 'delay') delay = clamp(Number(v), 0, 2);
  }
  function reset() {
    orbit = tilt = 0;
    zoom = 1;
    dragging = false;
    delay = 0.5;
    radius = 3.5;
  }
  function dispose() {
    const resources = new Set([reflection]);
    for (const actor of ensemble)
      for (const s of actor.strands) {
        resources.add(s.dense);
        resources.add(s.sparse);
      }
    scene.traverse((o) => {
      if (o.isInstancedMesh) resources.add(o);
      if (o.geometry) resources.add(o.geometry);
      if (o.skeleton) resources.add(o.skeleton);
      if (o.material) {
        resources.add(o.material);
        for (const value of Object.values(o.material)) if (value?.isTexture) resources.add(value);
      }
    });
    for (const r of resources) r?.dispose?.();
    scene.clear();
  }
  return { render, resize, pointer, control, reset, dispose };
}
