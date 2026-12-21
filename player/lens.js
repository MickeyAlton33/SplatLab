import * as assets from './assets.js';

import * as T from 'three';
const V = (p) => new T.Vector3(...p),
  limit = T.MathUtils.clamp;
const vs = `
attribute float confidence;attribute float boundary; varying float distanceToEdge;
varying float quality;
varying vec2 tc;
varying vec3 world;
void main(){
  tc=uv; quality=confidence;distanceToEdge=boundary; world=position;
  gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
}`;
const fs = `
uniform vec3 origin; varying float distanceToEdge;
uniform float amount;
uniform sampler2D original,photo;
varying float quality;
varying vec2 tc;
varying vec3 world;
void main(){
  vec3 eye=normalize(world-cameraPosition),ref=normalize(world-origin);
  vec2 a=dFdx(tc)*vec2(textureSize(photo,0)),b=dFdy(tc)*vec2(textureSize(photo,0));
  float warp=(dot(a,a)+dot(b,b))/max(.0001,abs(a.x*b.y-a.y*b.x));
  float front=abs(dot(eye,normalize(cross(dFdx(world),dFdy(world)))));
  float baseline=distance(cameraPosition,origin);
  float range=length(world-origin);
  float relative=baseline/(range+.09);
  float nearRay=(1.-smoothstep(.024,.097,relative))*(1.-smoothstep(.135,.42,baseline));
  float nearSurface=1.-smoothstep(.065,.215,relative);
  float proximity=max(nearRay,(1.-smoothstep(.021,.107,baseline))*nearSurface);
  float window=smoothstep(0.,.055,min(min(tc.x,1.-tc.x),min(tc.y,1.-tc.y)));
  float confidence=mix(quality,window,proximity);
  float viewpoint=smoothstep(.86,.993,dot(eye,ref));
  float weight=confidence*viewpoint*mix((1.-smoothstep(2.28,5.5,warp))*smoothstep(.07,.45,front),1.,proximity)*amount;
  vec4 scan=texelFetch(original,ivec2(gl_FragCoord.xy),0);
  vec3 c=texture2D(photo,tc).rgb;
  vec3 dif=scan.rgb-c;
  float diff=dot(dif,dif);
  float agree=1.-smoothstep(.008,.121,diff);
  float fill=1.-smoothstep(.03,.36,scan.a);
  float luminance=dot(c,vec3(.213,.715,.072));
  float similarity=1.-smoothstep(.02,.164,abs(luminance-dot(scan.rgb,vec3(.213,.715,.072))));
  float matching=mix(agree,max(agree,similarity),.14);
  weight*=mix(max(matching,fill),1.,proximity*proximity*proximity)*smoothstep(.02,.84,distanceToEdge);
  float adjacent=max((1.-smoothstep(.011,.061,baseline))*nearSurface,1.-smoothstep(.011,.076,relative));
  float coverage=adjacent*mix(.49,1.,max(matching,proximity));
  float lowContrast=1.-smoothstep(.039,.14,length(fwidth(c)));
  float wall=(1.-smoothstep(.132,.37,baseline))*smoothstep(1.3,2.65,range)*lowContrast*max(.2,similarity);
  float rebuilt=max(coverage,wall*.87)*amount*window;
  weight=max(weight,rebuilt);
  if(max(nearRay,adjacent)>.4)weight=max(weight,window*amount*max(nearRay,adjacent));
  // A near object seen from the side needs stricter depth and colour agreement.
  float risk=smoothstep(.066,.217,relative)*(1.-smoothstep(1.45,2.35,range));
  weight*=mix(1.,.17+.83*agree,risk);
  weight*=1.-.86*smoothstep(.13,.45,relative)*(1.-smoothstep(.8,1.45,range));
  if(range<.12)discard;
  if(weight<.006)discard;
  gl_FragColor=vec4(c,weight);
}`;
export async function makeLens() {
  const output = new T.Scene(),
    original = { value: null };

  const info = await assets.sources();
  const { width: w, height: h } = info;
  const sources = info.views.map((s) => ({
    ...s,
    focal: s.f,
    p: V(s.eye),
    f: V(s.dir),
    u: V(s.up),
    vis: 0,
    stamp: 0,
    rank: 0,
  }));
  const loader = new T.TextureLoader(),
    dir = new T.Vector3();
  const create = async (s) => {
    const [bytes, t] = await Promise.all([
      assets.depth('/detail/' + s.k + '.bin'),
      loader.loadAsync(assets.picture('/detail/' + s.k + '.jpg')),
    ]);
    const data = new Uint16Array(bytes);
    if (data.length !== 2 * w * h) throw Error('Incomplete depth samples');
    const geometry = new T.PlaneGeometry(1, 1, w - 1, h - 1);
    const pos = geometry.attributes.position,
      conf = new Float32Array(w * h);
    const right = s.f.clone().cross(s.u),
      p = new T.Vector3();
    const faces = new Uint32Array((w - 1) * (h - 1) * 6);
    const edge = new Float32Array(w * h).fill(1);
    let n = 0;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i,
          z = data[2 * k] * 0.001,
          u = i / (w - 1),
          v = j / (h - 1);
        p.copy(s.p)
          .addScaledVector(s.f, z)
          .addScaledVector(right, (z * (u - 0.5) * info.imageWidth) / s.focal)
          .addScaledVector(s.u, (z * (0.5 - v) * info.imageHeight) / s.focal);
        pos.setXYZ(k, p.x, p.y, p.z);
        conf[k] = (data[2 * k + 1] / 4095) * limit(15 * Math.min(u, v, 1 - u, 1 - v), 0, 1);
        if (!i || !j) continue;
        const a = k - w - 1,
          b = k - w,
          c = k - 1;
        const za = data[2 * a],
          zb = data[2 * b],
          zc = data[2 * c],
          zd = data[2 * k];
        if (!za || !zb || !zc || !zd) continue;
        if (Math.max(za, zb, zc, zd) > Math.min(za, zb, zc, zd) * 1.16 + 5) {
          edge[a] = edge[b] = edge[c] = edge[k] = 0;
        }
        faces[n++] = a;
        faces[n++] = c;
        faces[n++] = b;
        faces[n++] = c;
        faces[n++] = k;
        faces[n++] = b;
      }
    const inner = edge.slice();
    for (let k = w; k < edge.length - w; k++)
      if (!inner[k]) {
        for (const j of [k - 1, k + 1, k - w, k + w]) edge[j] = Math.min(0.58, edge[j]);
      }
    geometry.setAttribute('boundary', new T.BufferAttribute(edge, 1));
    geometry.setIndex(new T.BufferAttribute(faces.slice(0, n), 1));
    geometry.setAttribute('confidence', new T.BufferAttribute(conf, 1));
    t.anisotropy = 4;
    const material = new T.ShaderMaterial({
      vertexShader: vs,
      fragmentShader: fs,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      uniforms: { origin: { value: s.p }, amount: { value: 0 }, original, photo: { value: t } },
    });
    let mesh = new T.Mesh(geometry, material);
    mesh.visible = false;
    output.add(mesh);
    s.mesh = mesh;
    s.tex = t;
    output.userData.changed = true;
    s.start = performance.now();
    s.stamp = s.start;
  };

  let current = [];
  function choose(camera, still = false) {
    const now = performance.now();
    camera.getWorldDirection(dir);
    let list = [];
    for (const s of sources) {
      if (s.mesh) s.mesh.visible = false;
      const d = camera.position.distanceTo(s.p),
        cs = dir.dot(s.f);
      if (d > 1.22 || cs < 0.01 || s.failed) continue;
      s.range = d;
      s.factor = limit((1.22 - d) * 1.43, 0, 1) * limit((cs - 0.01) * 2.45, 0, 1);
      s.rank =
        (s.factor * (0.41 + 0.59 * cs * cs) * limit(Math.pow(s.score / 123, 0.26), 0.73, 1.26)) /
        (0.061 + d);
      list.push(s);
    }
    list.sort((a, b) => b.rank - a.rank);
    let count = 0;
    current = [];
    for (const s of list) {
      // Keep the margins covered by overlapping cameras even when the centre is close to a source.
      if (
        current.some(
          (o) => o.f.dot(s.f) > 0.983 && o.p.distanceTo(s.p) < 0.13 && Math.abs(o.u.dot(s.u)) > 0.95,
        )
      )
        continue;
      current.push(s);
      if (++count >= 11) break;
    }
    const last = current.at(-1)?.rank || 0;
    current.forEach((s, j) => {
      s.stamp = now;
      if (!s.loading) {
        s.loading = create(s).catch((err) => {
          s.failed = true;
          console.error(err);
        });
      }
      if (!s.mesh) return;
      const fade = still ? 1 : limit((now - s.start) / 240, 0, 1);
      const trim = limit((s.rank - 0.31 * last) / Math.max(0.03, last * 0.78), 0.18, 1);
      const power = limit((s.rank / current[0].rank) ** 0.37 + 0.25, 0.33, 1);
      s.mesh.material.uniforms.amount.value = fade * s.factor * trim * power;
      s.mesh.renderOrder = 15 - j;
      s.mesh.visible = true;
    });
    const used = sources.filter((s) => s.mesh).sort((a, b) => b.stamp - a.stamp);
    for (const s of used.slice(20))
      if (!s.mesh.visible) {
        output.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
        s.tex.dispose();
        s.mesh = s.tex = s.loading = null;
      }
    return current;
  }
  async function settle(camera) {
    const viewing = choose(camera, true);
    await Promise.all(viewing.map((v) => v.loading));
    choose(camera, true);
  }
  return { output, original, choose, settle, sources };
}
