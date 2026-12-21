// Color Thief. The photograph or ceramic garden is first drawn in its
// original colors. Pigment is then sampled from that untouched color buffer.
// The depth buffer pins each spreading stroke to its point in the scene.
import * as T from 'three';
import { makeRoom } from './rooms.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const point = (x, y, z) => new T.Vector3(x, y, z);
const f = (value) => ({ value });
const C = (x, y, z) => new T.Color(x, y, z);
const MAX_STROKES = 6;
const noise = `
float hash21(vec2 p) {
  vec3 q = fract(p.xyx*vec3(.1031,.103,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float field(vec2 p) {
  vec2 i=floor(p), u=fract(p);
  u=u*u*(3.-2.*u);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),u.x),
             mix(hash21(i+vec2(0,1)),hash21(i+1.),u.x),u.y);
}
`;

// Polished slip over ridged porcelain. The soft boxes are evaluated in
// reflection space so their highlights track the folds as the eye moves.
const studio = `
vec3 lustre(vec3 n, vec3 eye, float glaze) {
  vec3 r=reflect(-eye,n);
  float rim=pow(clamp(1.-dot(n,eye),0.,1.),3.);
  float soft=pow(max(dot(r,normalize(vec3(-.7,1.,.35))),0.),10.);
  float silk=pow(max(dot(r,normalize(vec3(.87,.47,-.36))),0.),21.);
  float slot=1.-smoothstep(.018,.115,abs(r.x-.14*r.y+.54));
  float slat=(1.-smoothstep(.27,.54,abs(r.y-.44)))*smoothstep(.05,.48,r.z);
  float edge=pow(max(dot(r,normalize(vec3(-.74,.25,-.83))),0.),49.);
  vec3 light=vec3(1.,.89,.70)*(slot*slat*.92+.72*edge+.36*soft);
  light+=vec3(.68,.84,1.)*(.43*silk+.12*rim);
  light+=vec3(.28,.21,.14)*rim*smoothstep(-.2,.8,r.y);
  return light*glaze;
}
`;

function porcelain() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: `
      attribute vec3 albedo;
      attribute float fold;
      varying vec3 vWorld,vNorm,vHue;
      varying vec2 vUv;
      varying float vFold;
      void main(){
        vWorld=(modelMatrix*vec4(position,1.)).xyz;
        vNorm=mat3(modelMatrix)*normal;
        vUv=uv; vHue=albedo; vFold=fold;
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
      }`,
    fragmentShader:
      `
      varying vec3 vWorld,vNorm,vHue;
      varying vec2 vUv;
      varying float vFold;
      ` +
      noise +
      studio +
      `
      void main(){
        vec3 N=normalize(vNorm);
        vec3 V=normalize(cameraPosition-vWorld);
        if(dot(N,V)<0.) N=-N;
        float x=vUv.x, y=vUv.y;
        float grain=field(vec2(x*84.+y*8.,y*4.3+vFold));
        float vein=x*51.+sin(y*5.+vFold)*1.7+.21*grain;
        float aa=1.-smoothstep(.19, .54, fwidth(vein));
        float stripes=aa*(.5+.5*sin(6.2831853*vein));
        float l=dot(N, normalize(vec3(-.45,.86,.39)));
        float crossLight=max(0.,dot(N,normalize(vec3(.78,.24,-.28))));
        float grazing=pow(1.-clamp(dot(N,V),0.,1.),2.);
        float translucency=pow(abs(l),2.)*(.1+.9*y);
        float edge=min(min(x,1.-x),1.-y);
        float rim=1.-smoothstep(.0001,.003+min(.033,1.05*fwidth(edge)),edge);
        float stain=smoothstep(.27,1.,y)*(.4+.6*grain);
        vec3 hue=mix(vHue,vHue.gbr,.084*stain+.048*stripes);
        hue=mix(hue,vec3(1.,.54,.16),.16*smoothstep(.62,1.,y)*grain);
        float occlusion=.18+.82*smoothstep(.0,.69,y);
        float light=(.30+max(0.,l)*.59+.16*crossLight+.23*translucency);
        vec3 rgb=hue*(.24+.19*grain+.12*stripes+.66*light)*light;
        rgb+=lustre(N,V,.31+.28*grain+.32*grazing)+vec3(.030,.030,.039)*grazing;
        rgb+=vec3(.72,.59,.4)*pow(max(0.,grain-.66)*2.95,4.)*.09;
        rgb=mix(rgb,vec3(.96,.55,.12)*(.52+.48*light)+.1*rgb,rim*.84);
        rgb*=occlusion*(.72+.28*smoothstep(.045,.44,vWorld.y));
        gl_FragColor=vec4(rgb,1.);
      }`,
  });
}

// Tessellate several independent, overlapping surfaces into one draw call.
// UVs follow the growth direction, even at the rolled tips.
function sheet(parent, material) {
  const xyz = [],
    colors = [],
    shape = [],
    uv = [],
    indices = [];
  return {
    add(n, m, key, pigment, evalPoint) {
      const offset = xyz.length / 3;
      for (let j = 0; j <= m; j++) {
        for (let i = 0; i <= n; i++) {
          const u = i / n,
            v = j / m;
          const a = evalPoint(u * 2 - 1, v);
          xyz.push(a.x, a.y, a.z);
          uv.push(u, v);
          colors.push(pigment.r, pigment.g, pigment.b);
          shape.push(key);
          if (!j || !i) continue;
          const k = offset + j * (n + 1) + i;
          indices.push(k - n - 2, k - n - 1, k, k - n - 2, k, k - 1);
        }
      }
    },
    finish() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setAttribute('fold', new T.Float32BufferAttribute(shape, 1));
      g.setAttribute('albedo', new T.Float32BufferAttribute(colors, 3));
      g.setIndex(indices);
      g.computeVertexNormals();
      const m = new T.Mesh(g, material);
      parent.add(m);
      return m;
    },
  };
}

function seeded() {
  let state = 0xcac71;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Small metal details: the anthers, individual beads and drops of glaze.
function beadwork(parent, list) {
  const material = new T.ShaderMaterial({
    vertexShader: `
      varying vec3 vNorm,vWorld,vHue;
      void main(){
        mat4 model=modelMatrix*instanceMatrix;
        vNorm=normalize(mat3(model)*normal);
        vWorld=(model*vec4(position,1.)).xyz;
        vHue=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
      }`,
    fragmentShader:
      studio +
      `
      varying vec3 vNorm,vWorld,vHue;
      void main(){
        vec3 N=normalize(vNorm), V=normalize(cameraPosition-vWorld);
        float sun=dot(N,normalize(vec3(-.55,.73,.47)));
        float glint=pow(max(0.,dot(reflect(-V,N),normalize(vec3(-.59,.63,.56)))),42.);
        vec3 c=vHue*(.24+.69*max(0.,sun)+.28*smoothstep(.35,.95,-N.y));
        c+=lustre(N,V,1.6)+glint;
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const mesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), material, list.length);
  const m = new T.Matrix4();
  list.forEach(([p, r, c], i) => {
    m.makeScale(r, r, r);
    m.setPosition(p);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c);
  });
  parent.add(mesh);
}

function bloom(group, size, ink, count, seed, slip, random) {
  const petals = sheet(group, slip);
  const { sin, cos, pow } = Math;
  for (let layer = 0; layer < 3; layer++) {
    const n = count - 2 * layer;
    for (let i = 0; i < n; i++) {
      const base = (TAU * i) / n + seed + layer * 0.51 + 0.19 * random();
      const turn = layer === 1 ? -0.42 : 0.31;
      const open = 1 - layer * 0.23;
      const len = size * open * (0.89 + 0.2 * random());
      const key = random() * 10;
      const color = ink
        .clone()
        .lerp(C(1, 0.64, 0.12), layer * 0.047)
        .multiplyScalar(1.04 - 0.12 * layer + 0.12 * random());
      const tilt = 0.32 * cos(base * 3 + seed) + 0.13 * random();
      petals.add(layer === 0 ? 40 : 26, layer === 0 ? 36 : 27, key, color, (s, t) => {
        // A flared cup with curled, asymmetrical margins and a twisted throat.
        const lobes = sin(key + s * 10 + t * 2) + 0.51 * sin(26 * s + key + 2 * t);
        const fringe = 0.038 * lobes * pow(t, 3) + 0.023 * sin(3 * s + key) * t;
        const taper = 1 - 0.17 * s * s * pow(t, 3) - 0.066 * sin(s * 6 + key) * pow(t, 5);
        const height = 0.21 * sin(t * 2.93) + (0.19 + tilt) * t - 0.29 * pow(t, 6);
        const radial = (0.075 + sin(t * 1.39 + layer * 0.12) * taper + fringe) * len;
        const width = (TAU / n) * (0.34 + 0.4 * sin(0.54 + 2.22 * t));
        const a = base + turn * (t - 0.5) + s * width + 0.062 * lobes * t;
        const depth = height + s * 0.13 * t + s * s * 0.165 * t + fringe * 1.84;
        const z = size * (-0.32 + 0.29 * t + depth + layer * 0.18 * t + 0.035 * layer);
        return point(cos(a) * radial, sin(a) * radial, z);
      });
    }
  }
  petals.finish();
  const beads = [],
    filaments = [];
  for (let i = 0; i < 235; i++) {
    const fraction = (i + 0.5) / 235,
      a = i * 2.39996323;
    const r = Math.sqrt(fraction) * 0.248 * size,
      z = (0.003 + 0.097 * (1 - fraction)) * size;
    const tip = point(cos(a) * r, sin(a) * r, z);
    const start = tip.clone().multiplyScalar(0.5);
    start.z = -0.3 * size;
    filaments.push(start, tip);
    const tint = random() > 0.4 ? C(0.36, 0.16, 0.015) : C(0.97, 0.53, 0.052);
    beads.push([tip, (0.012 + 0.009 * random()) * size, tint]);
  }
  for (let i = 0; i < 90; i++) {
    const a = (TAU * i) / 90,
      r = (0.22 + 0.127 * random()) * size;
    const h = (0.15 + 0.13 * random() + 0.077 * sin(5 * a + seed)) * size;
    const stem = point(cos(a) * 0.112 * size, sin(a) * 0.112 * size, -0.21 * size);
    const tip = point(cos(a) * r, sin(a) * r, h);
    let p = stem;
    for (let j = 1; j <= 5; j++) {
      const t = j / 5;
      const q = point(
        cos(a + 0.28 * (1 - t)) * r * (0.47 + 0.53 * t * t),
        sin(a + 0.28 * (1 - t)) * r * (0.47 + 0.53 * t * t),
        h * t - 0.21 * size * (1 - t),
      );
      filaments.push(p, q);
      p = q;
    }
    beads.push([tip, (0.009 + 0.012 * random()) * size, C(1, 0.65, 0.22)]);
  }
  group.add(
    new T.LineSegments(
      new T.BufferGeometry().setFromPoints(filaments),
      new T.LineBasicMaterial({ color: 0xfad287, transparent: true, opacity: 0.65 }),
    ),
  );
  beadwork(group, beads);
}

function garden() {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 16 / 9, 0.15, 48);
  const mirror = new T.PerspectiveCamera();
  const reflection = new T.WebGLRenderTarget(320, 180);
  const res = new T.Vector2(1, 1),
    seconds = f(0),
    random = seeded();
  const slip = porcelain(),
    grass = sheet(scene, slip);
  const heads = [];
  const mint = C(0.018, 0.57, 0.64),
    lapis = C(0.043, 0.16, 0.83),
    rose = C(0.97, 0.065, 0.036),
    amber = C(0.99, 0.5, 0.024);
  const metal = new T.MeshStandardMaterial({ color: 0xbb8b4a, metalness: 0.35, roughness: 0.3 });
  const key = new T.DirectionalLight(0xfff1de, 2.1);
  key.position.set(-3, 5, 2);
  scene.add(key, new T.HemisphereLight(0xbde5ff, 0x371903, 1));
  const stem = (pts, r) =>
    scene.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 48, r, 8), metal));
  function head(x, y, z, s, col, n, ax, ay, rot) {
    const o = new T.Group();
    scene.add(o);
    o.position.set(x, y, z);
    o.rotation.set(ax, ay, rot);
    bloom(o, s, col, n, rot, slip, random);
    heads.push({ o, ax, ay, rot, col });
    stem(
      [
        point(x * 0.74, -0.2, z),
        point(x * 0.86, 0.45, z - 0.3),
        point(x - 0.33 * ay, y * 0.74, z - 0.53),
        point(x, y, z - 0.24),
      ],
      0.037 * s,
    );
  }
  head(0.02, 1.86, 0.11, 1.52, rose, 10, -0.24, -0.19, 0.32);
  head(-2.16, 1.24, 0.36, 1.12, mint, 9, -0.48, 0.69, 0.6);
  head(2.25, 1.69, -0.3, 1.29, lapis, 9, -0.26, -0.64, 0.17);
  head(1.33, 0.68, 0.86, 0.71, amber, 8, -0.52, 0.48, 1.66);
  head(-1.47, 2.58, -0.86, 0.69, C(0.74, 0.048, 0.29), 8, -0.46, -0.83, 0.81);

  // The leaves arch over the water from the same submerged roots.
  for (let i = 0; i < 39; i++) {
    const sign = i % 2 ? -1 : 1;
    const x = sign * (0.32 + random() * 1.8);
    const high = i < 19;
    const y = high ? 1.8 + random() * 1.98 : 0.5 + random() * 0.67;
    const reach = sign * (0.87 + random() * 1.58);
    const z = high ? -1.1 - random() : random() * 0.89;
    const twist = random() * 3.3,
      thickness = 0.09 + random() * 0.21;
    const c = (i % 3 ? mint : lapis).clone().multiplyScalar(0.31 + 0.4 * random());
    grass.add(10, 43, twist, c, (u, t) => {
      const w = thickness * Math.sin(Math.PI * t) ** 0.77;
      return point(
        x + reach * (0.47 * t + 0.53 * t * t) + w * Math.cos(twist + t * 3) * u,
        y * Math.sin(1.64 * t) - 0.18 + u * w * 0.55,
        z + 0.72 * t * t + w * (Math.sin(twist + t * 3) * u + 0.56 * u * u) + 0.31 * Math.sin(t * 3.4),
      );
    });
  }
  grass.finish();
  const drops = [];
  for (let i = 0; i < 220; i++) {
    const a = random() * TAU,
      r = 1.2 + random() * 2.54;
    const pos = point(Math.cos(a) * r, 1.47 + Math.sin(a) * r * 0.645, random() * 1.38 - 0.89);
    drops.push([pos, 0.006 + 0.043 * random() ** 3, i % 2 ? amber : mint]);
  }
  beadwork(scene, drops);
  const planeVert = `varying vec3 world;void main(){
     vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
  const backdrop = new T.Mesh(
    new T.PlaneGeometry(48, 32),
    new T.ShaderMaterial({
      vertexShader: planeVert,
      fragmentShader:
        noise +
        `
      varying vec3 world;
      void main(){
        vec2 p=world.xy;
        float w=.42*p.y+.17*pow(p.y*.35,2.);
        float arch=pow(max(0.,1.-abs(p.x+.47*w+2.5)*.133),2.);
        float shaft=field(vec2((p.x+w)*1.76,2.));
        float pleat=.62+.38*sin(p.x*18.+.19*sin(1.5*p.x));
        float pool=exp(-length((p-vec2(3.,3.))*vec2(.39,.51)));
        float sun=arch*(.29+.71*shaft)*(.68+.32*pleat);
        vec3 c=vec3(.008,.014,.023)+vec3(.052,.089,.165)*pool+sun*vec3(.18,.23,.26);
        c*=smoothstep(-1.,1.7,p.y)*(.94+.12*hash21(p*290.));
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  backdrop.position.z = -5;
  scene.add(backdrop);
  const water = new T.Mesh(
    new T.PlaneGeometry(36, 36),
    new T.ShaderMaterial({
      uniforms: { size: f(res), mirrorImage: f(reflection.texture), seconds },
      vertexShader: planeVert,
      fragmentShader:
        noise +
        `
      varying vec3 world;
      uniform sampler2D mirrorImage;
      uniform vec2 size;
      uniform float seconds;
      void main(){
        vec2 p=world.xz;
        vec2 uv=gl_FragCoord.xy/size;
        float ripple=field(p*vec2(3.,37.)+vec2(sin(seconds),cos(seconds))*.58)-.5;
        float crest=sin(length(p-vec2(.63,.16))*39.-seconds*8.+3.*ripple);
        uv.x=1.-uv.x;
        uv+=vec2(.002*crest,.018*ripple+.0032*crest);
        vec3 r=texture2D(mirrorImage,uv).rgb;
        r+=texture2D(mirrorImage,uv+vec2(.001,.003)).rgb;
        r+=texture2D(mirrorImage,uv-vec2(.001,.003)).rgb;
        vec3 c=r*.154*vec3(.8,.94,1.)+vec3(.002,.006,.013);
        c+=vec3(.24,.17,.07)*smoothstep(.29,.49,ripple)*smoothstep(.7,1.,crest);
        gl_FragColor=vec4(c,1.);
      }`,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  scene.add(water);
  return {
    heads,
    camera,
    resize(w, h) {
      res.set(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      reflection.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    },
    draw(renderer, target, t) {
      const phase = (t * TAU) / 24;
      const d = Math.max(8.47, 11.74 / camera.aspect) * (1 + 0.047 * Math.cos(phase));
      const angle = 0.3 * Math.sin(phase - 0.33);
      const aim = point(0.095 * Math.sin(phase), 1.48 + 0.075 * Math.cos(phase), 0);
      camera.position.set(d * Math.sin(angle), 2.78 + 0.41 * Math.cos(phase), d * Math.cos(angle));
      camera.lookAt(aim);
      seconds.value = phase;
      heads.forEach(({ o, ax, ay, rot }, i) => {
        o.rotation.set(
          ax + 0.035 * Math.sin(phase + i),
          ay + 0.078 * Math.sin(phase * 2 + i),
          rot + 0.04 * Math.cos(phase - i),
        );
      });
      mirror.copy(camera);
      mirror.position.y *= -1;
      mirror.up.set(0, -1, 0);
      mirror.lookAt(aim.x, -aim.y, 0);
      water.visible = false;
      renderer.setRenderTarget(reflection);
      renderer.render(scene, mirror);
      water.visible = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    dispose() {
      reflection.dispose();
      const materials = new Set();
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) materials.add(o.material);
        if (o.isInstancedMesh) o.dispose();
      });
      materials.forEach((m) => m.dispose());
    },
  };
}

// The transfer is constrained by Rec.709 luminance and remaining gamut.
// White glints and dark occlusion survive a pigment sweep.
const transfer =
  noise +
  `
  varying vec2 planeUV;
  uniform sampler2D image, distanceMap;
  uniform mat4 eyeToWorld;
  uniform vec4 emitters[6], inks[6];
  uniform vec2 centers[6], size;
  uniform float intensity,phase,curtain,restore;
  uniform bool gardenView;
  const vec3 weights=vec3(.2126,.7152,.0722);
  vec3 pigment(vec3 hue, float y){
    vec3 delta=hue/max(.001,dot(hue,weights))-1.;
    float positive=max(.001,max(max(delta.x,delta.y),delta.z));
    float amp=min(y,max(0.,1.-y)/positive);
    return vec3(y)+delta*amp;
  }
  void main(){
    vec2 uv=planeUV;
    vec3 base=texture2D(image,uv).rgb;
    float z=texture2D(distanceMap,uv).r;
    vec4 w=eyeToWorld*vec4(uv*2.-1.,z*2.-1.,1.);
    vec3 world=w.xyz/max(.00001,w.w);
    // Resolve isolated subpixel glints. Short-range depth differences darken
    // the points of contact between overlapping leaves and ceramic petals.
    if(gardenView){
      vec2 ds=.72/size;
      vec3 neighbors=(texture2D(image,uv+vec2(ds.x,0.)).rgb+
                      texture2D(image,uv-vec2(ds.x,0.)).rgb+
                      texture2D(image,uv+vec2(0.,ds.y)).rgb+
                      texture2D(image,uv-vec2(0.,ds.y)).rgb)*.25;
      base=mix(base,neighbors,.36*smoothstep(.014,.31,length(neighbors-base)));
      float ao=0.;
      vec3 halo=vec3(0.);
      vec2 axis=vec2(.004,.0);
      for(int tap=0;tap<7;tap++){
        vec2 ray=axis*vec2(size.y/size.x,1.);
        float gap=(z-texture2D(distanceMap,uv+ray).r)/max(1.-z,.0002);
        ao+=smoothstep(.003,.031,gap)*(1.-smoothstep(.11,.34,gap));
        halo+=max(vec3(0.),texture2D(image,uv+ray*.76).rgb-.42);
        axis=mat2(-.881,.808,-.808,-.881)*axis;
      }
      base=base*(1.-ao*.066)+halo*.044;
    }
    float y=dot(weights,base);
    vec3 silver=vec3(.819,.945,1.11)*y;
    silver=mix(silver,vec3(1.03,1.,.93)*y,smoothstep(.044,.66,y));
    vec3 col=mix(silver,base,.112);
    vec2 q=vec2(world.x+.57*world.z,world.y+.26*world.z);
    vec2 st=vec2(sin(phase),cos(phase));
    if(z>.99997)q=uv*4.;
    vec2 curl=vec2(field(q*1.56+st),field(q.yx*1.74-st));
    float turbulence=field(q*3.8+curl*2.83+st);
    float flecks=field(q*18.2+curl*3.44+st);
    float tide=(turbulence-.5)*.118+(curl.x-.5)*.087+(flecks-.5)*.021;
    vec2 aspect=vec2(size.x/size.y,1.);
    vec3 previous=vec3(0.);
    for(int i=0;i<6;i++){
      vec4 e=emitters[i];
      if(e.w<=0.)continue;
      float nearCamera=length((uv-centers[i])*aspect);
      float dist=distance(world,e.xyz)*inks[i].w;
      float link=min(dist,nearCamera+.29);
      float d=mix(nearCamera,link,.66)+tide;
      float past=e.w-d;
      float flood=smoothstep(-.041,.062,past);
      float seam=1.-smoothstep(.006,.027,abs(past));
      float vein=.5+.5*cos(108.*past+9.*curl.y+4.*turbulence);
      float capillary=vein*(1.-smoothstep(.018,.19,abs(past)));
      float returnPigment=smoothstep(.049,.12,nearCamera);
      float onEdge=smoothstep(-.03,.08,past)*capillary;
      float value=y*(.80+.2*smoothstep(.13,.88,y));
      vec3 tint=inks[i].rgb;
      vec3 dye=pigment(tint,value);
      // A second wash leaves traces of the first. The original hue controls
      // how much of each pigment clings to the surface as the wave passes.
      if(i>0){
        float affinity=dot(normalize(base+.002),normalize(previous+.002)-normalize(tint+.002));
        float keep=smoothstep(-.09,.7,affinity+.62*(turbulence-.5));
        dye=mix(dye,pigment(previous,value),keep*.66*smoothstep(.10,.39,past));
      }
      previous=tint;
      vec3 after=mix(dye,base,.084+.164*turbulence);
      after=mix(base,after,returnPigment);
      after=mix(after,pigment(tint.gbr,y),.47*onEdge);
      col=mix(col,after,flood);
      vec3 sheen=mix(normalize(tint+.01),vec3(1.,.85,.56),.43);
      col+=sheen*(.23*seam+.19*capillary*capillary)*(.21+1.7*sqrt(y));
    }
    col=mix(col,base,restore);
    col=mix(silver,col,intensity*curtain);
    float falloff=1.-.28*dot(uv-.5,uv-.5);
    vec3 outColor=clamp(col*falloff,0.,1.);
    gl_FragColor=vec4(outColor,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb+=(hash21(gl_FragCoord.xy)-.5)/205.;
  }`;

const quad = `varying vec2 planeUV;void main(){
  planeUV=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`;

// Two texels contain color and a 24-bit packing of the sampled depth.
// Only a tap needs a GPU readback. Animation stays entirely on the GPU.
function sampler(renderer, target, flat) {
  const pixel = new T.WebGLRenderTarget(2, 1, { depthBuffer: false });
  const uv = new T.Vector2();
  const mat = new T.ShaderMaterial({
    uniforms: { p: f(uv), baseMap: f(target.texture), zMap: f(target.depthTexture) },
    vertexShader: quad,
    fragmentShader: `uniform sampler2D baseMap,zMap;
      uniform vec2 p;
      void main(){
        if(gl_FragCoord.x<1.){
          vec3 c=texture2D(baseMap,p).rgb;
          gl_FragColor=vec4(c,1.);
        } else {
          float k=floor(texture2D(zMap,p).r*16777215.+.5);
          gl_FragColor=vec4(floor(k/65536.),mod(floor(k/256.),256.),mod(k,256.),255.)/255.;
        }
      }`,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  const bytes = new Uint8Array(8);
  return {
    tap(x, y, camera) {
      uv.set(x, 1 - y);
      renderer.setRenderTarget(pixel);
      renderer.render(mesh, flat);
      renderer.readRenderTargetPixels(pixel, 0, 0, 2, 1, bytes);
      renderer.setRenderTarget(null);
      const depth = (bytes[4] * 65536 + bytes[5] * 256 + bytes[6]) / 16777215;
      const pos = point(x * 2 - 1, 1 - y * 2, depth * 2 - 1).unproject(camera);
      let hue = point(bytes[0], bytes[1], bytes[2]).multiplyScalar(1 / 255);
      const max = Math.max(hue.x, hue.y, hue.z),
        min = Math.min(hue.x, hue.y, hue.z);
      if (max - min < 0.013) {
        hue = C(1, 1, 1).setHSL((0.89 + x * 0.62 + y * 0.35) % 1, 0.88, 0.57);
        hue = point(hue.r, hue.g, hue.b);
      } else hue.addScalar(-0.91 * min).divideScalar(max - 0.91 * min);
      return { pos, hue, age: 0 };
    },
    dispose() {
      pixel.dispose();
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}

export async function create({ renderer, privateData }) {
  const stage = garden();
  const target = new T.WebGLRenderTarget(2, 2, {
    type: T.UnsignedByteType,
    depthBuffer: true,
    depthTexture: new T.DepthTexture(2, 2, T.UnsignedIntType),
  });
  const flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const picker = sampler(renderer, target, flat);
  const sources = Array.from({ length: MAX_STROKES }, () => new T.Vector4());
  const inks = sources.map(() => new T.Vector4()),
    centers = sources.map(() => new T.Vector2());
  const uniforms = {
    emitters: f(sources),
    inks: f(inks),
    centers: f(centers),
    image: f(target.texture),
    distanceMap: f(target.depthTexture),
    eyeToWorld: f(new T.Matrix4()),
    size: f(new T.Vector2()),
    gardenView: f(true),
    intensity: f(0.92),
    phase: f(0),
    curtain: f(1),
    restore: f(0),
  };
  const paint = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      vertexShader: quad,
      fragmentShader: transfer,
      uniforms,
      depthTest: false,
      depthWrite: false,
    }),
  );
  paint.frustumCulled = false;
  const touch = [];
  let localCues;
  let speed = 1,
    room = null,
    live = false,
    ready = false,
    dragging = false,
    dragX = 0,
    dragY = 0;
  const projected = point(0, 0, 0);
  function pulse(i, pos, hue, age, camera) {
    sources[i].set(pos.x, pos.y, pos.z, 0.081 + age * 0.333);
    const scale = Math.max(
      0.01,
      pos.distanceTo(camera.position) * 2 * Math.tan((camera.fov * Math.PI) / 360),
    );
    inks[i].set(hue.x, hue.y, hue.z, 1 / scale);
    projected.copy(pos).project(camera);
    centers[i].set(0.5 + 0.5 * projected.x, 0.5 + 0.5 * projected.y);
  }
  function automatic(t, camera) {
    const cues = [0, 1, 3, 2];

    const starts = [-0.46, 4.6, 9.4, 14.3];
    const wrap = t > 23.54;
    const time = wrap ? t - 24 : t;
    for (let i = 0; i < 4; i++) {
      const age = (time - starts[i]) * speed;
      if (age < 0) continue;
      const { o, col } = stage.heads[cues[i]];
      if (live) {
        const { pos, hue } = localCues[i];
        pulse(i, pos, hue, age, camera);
      } else pulse(i, o.position, point(col.r, col.g, col.b), age, camera);
    }
    uniforms.restore.value = T.MathUtils.smoothstep(time, 18.4, 20.7);
    uniforms.curtain.value = wrap
      ? T.MathUtils.smoothstep(time, -0.46, -0.05)
      : 1 - T.MathUtils.smoothstep(t, 21.45, 23.53);
  }
  function calibrateCues(camera) {
    // Probe the true local palette once, in a repeatable pose. For a nearly
    // monochrome photograph, use a complementary wash on alternating beats.
    const picks = [
      [0.52, 0.58],
      [0.28, 0.46],
      [0.72, 0.34],
      [0.61, 0.64],
    ];
    const accents = [
      point(0.93, 0.058, 0.022),
      point(0.013, 0.66, 0.82),
      point(1, 0.51, 0.031),
      point(0.092, 0.055, 0.96),
    ];
    const result = [];
    picks.forEach(([x, y], i) => {
      const cue = picker.tap(x, y, camera);
      const pigment = cue.hue;
      const previous = result.at(-1)?.hue;
      if (previous && pigment.clone().normalize().dot(previous.clone().normalize()) > 0.72)
        pigment.lerp(accents[i], 0.81);
      else pigment.lerp(accents[i], 0.29);
      result.push(cue);
    });
    return result;
  }
  function reset() {
    touch.length = 0;
    dragging = false;
  }
  return {
    render(t, dt = 0) {
      t = ((t % 24) + 24) % 24;
      const camera = live ? room.camera : stage.camera;
      uniforms.gardenView.value = !live;
      if (live) {
        if (!localCues) {
          room.draw(target, 0);
          localCues = calibrateCues(camera);
        }
        room.draw(target, t);
      } else stage.draw(renderer, target, t);
      renderer.setRenderTarget(null);
      ready = true;
      uniforms.eyeToWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      uniforms.phase.value = (t * TAU) / 24;
      uniforms.curtain.value = 1;
      uniforms.restore.value = 0;
      sources.forEach((s) => (s.w = -1));
      if (touch.length)
        touch.forEach((e, i) => {
          e.age += Math.max(0, dt) * speed;
          pulse(i, e.pos, e.hue, e.age, camera);
        });
      else automatic(t, camera);
      renderer.render(paint, flat);
    },
    resize(w, h) {
      ready = false;
      localCues = null;
      stage.resize(w, h);
      target.setSize(w, h);
      uniforms.size.value.set(w, h);
    },
    pointer(kind, x, y) {
      if (kind === 'up') {
        dragging = false;
        return;
      }
      if (!ready) return;
      if (kind === 'down') dragging = true;
      else if (kind !== 'move' || !dragging || Math.hypot(x - dragX, y - dragY) < 0.071) return;
      dragX = x;
      dragY = y;
      const event = picker.tap(clamp(x, 0, 1), clamp(y, 0, 1), live ? room.camera : stage.camera);
      touch.push(event);
      if (touch.length > MAX_STROKES) touch.shift();
    },
    async control(key, value) {
      if (key === 'strength') uniforms.intensity.value = clamp(Number(value), 0, 1);
      if (key === 'flow') speed = clamp(Number(value), 0.3, 2);
      if (key === 'source') {
        if (+value && privateData?.pair && !room) room = await makeRoom(renderer);
        live = Boolean(+value && room);
        ready = false;
        reset();
      }
    },
    reset,
    dispose() {
      room?.dispose?.();
      stage.dispose();
      target.dispose();
      picker.dispose();
      paint.geometry.dispose();
      paint.material.dispose();
    },
  };
}
