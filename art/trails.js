// Time Trails. A periodic flight sampled at absolute exposure times.
// Past birds hold their position, articulation and bank in world coordinates.
import * as T from 'three';

const TAU = 2 * Math.PI,
  PERIOD = 24,
  LIMIT = 300;
const { sin, cos, PI } = Math,
  clamp = T.MathUtils.clamp;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const C = (hex) => new T.Color(hex);
const phase = (t) => (TAU * t) / PERIOD;

function flight(t) {
  const a = phase(t);
  const r = 11.6 + 1.35 * sin(3 * a) + 0.6 * sin(5 * a);
  return V(r * sin(a), 4.14 + 1.45 * sin(3 * a - 0.85) + 0.36 * sin(5 * a + 0.6), r * cos(a));
}

// One indexed surface for all body parts. The small exposure model preserves the
// actual silhouette, including the divided primaries and the long trailing legs.
function birdGeometry(hero, capacity) {
  const xyz = [],
    profile = [],
    palette = [],
    indices = [];
  const bone = C(0xfbf0d9),
    silver = C(0xc5c9cb),
    slate = C(0x28293b);
  function sheet(n, m, region, point) {
    const start = xyz.length / 3;
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          v = j / m;
        const [p, c] = point(u, v);
        xyz.push(p.x, p.y, p.z);
        palette.push(c.r, c.g, c.b);
        profile.push(u, v, region);
        if (i * j) {
          const k = start + j * (n + 1) + i;
          indices.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1);
        }
      }
  }
  function oval(center, x, y, z, color, detail = 1) {
    const n = hero ? Math.round(28 * detail) : 12;
    sheet(n, Math.max(4, Math.floor(n * 0.64)), 0, (u, v) => {
      const t = (v - 0.5) * PI;
      const p = V(x * sin(t), y * cos(t) * cos(u * TAU), z * cos(t) * sin(u * TAU));
      return [p.add(center), color];
    });
  }
  function tube(path, steps, detail = 1) {
    const dirs = hero ? Math.round(18 * detail) : 7;
    sheet(dirs, steps, 0, (u, v) => {
      const [p, r, col] = path(v);
      const D = path(Math.min(1, v + 0.001))[0]
        .sub(path(Math.max(0, v - 0.001))[0])
        .normalize();
      const up = V(0, 0, 1).cross(D).normalize();
      const side = D.clone().cross(up);
      return [p.addScaledVector(up, r * cos(TAU * u)).addScaledVector(side, r * sin(TAU * u)), col];
    });
  }
  function taper(a, b, r, s, col, rows = 1) {
    tube((v) => [a.clone().lerp(b, v), r + (s - r) * v, col], rows, 0.55);
  }
  // Tapered overlapping vanes. Distinct roots and shafts give the flapping
  // surface a scalloped trailing edge as light passes across the wing.
  function vane(base, tip, width, rise, tone, region, blade = 0) {
    const axis = tip.clone().sub(base);
    const side = V(-axis.z, 0, axis.x).normalize();
    sheet(hero ? 8 : 3, hero ? 14 : 5, region, (u, v) => {
      const a = u * 2 - 1,
        ext = 0.015 + Math.pow(Math.max(0, sin(PI * v ** 1.35)), 0.6);
      const point = base
        .clone()
        .addScaledVector(axis, v)
        .addScaledVector(side, width * (a * ext + 0.22 * sin(PI * v)));
      point.y += rise * sin(v * PI) - width * ext * (0.175 * Math.abs(a) + 0.1 * a * blade);
      const c = tone.clone().multiplyScalar((0.72 + 0.33 * v) * (1 - 0.19 * Math.abs(a)));
      return [point, c];
    });
  }

  oval(V(-0.025, 0.005, 0), 0.529, 0.214, 0.212, bone, 1.4);
  // White crane neck flows into the breast, never attached via a visible hinge.
  tube(
    (v) => {
      const h = 0.023 + 0.226 * v - 0.052 * sin(v * TAU);
      const p = V(0.271 + 0.897 * v, h, 0);
      const r = 0.054 + 0.105 * (1 - v) ** 3 + 0.006 * v;
      const col = bone.clone().lerp(slate, T.MathUtils.smoothstep(v, 0.475, 0.55));
      return [p, r, col];
    },
    hero ? 38 : 16,
  );
  oval(V(1.153, 0.252, 0), 0.144, 0.106, 0.09, slate);
  oval(V(1.173, 0.333, 0), 0.098, 0.031, 0.06, C(0xc82714), 0.75);
  taper(V(1.261, 0.251, 0), V(1.66, 0.195, 0), 0.052, 0.0015, C(0xc69545), 3);
  if (hero) taper(V(1.261, 0.239, 0), V(1.657, 0.192, 0), 0.039, 0.0005, C(0x976434), 3);
  for (const side of [-1, 1]) {
    if (hero) {
      oval(V(1.114, 0.287, 0.069 * side), 0.079, 0.027, 0.024, bone, 0.7);
      oval(V(1.215, 0.271, 0.081 * side), 0.023, 0.021, 0.014, C(0xe29d28), 0.65);
      oval(V(1.218, 0.272, 0.09 * side), 0.013, 0.013, 0.008, C(0x080e16), 0.5);
      oval(V(1.223, 0.277, 0.097 * side), 0.004, 0.004, 0.002, C(0xfbfbf8), 0.4);
      tube(
        (v) => {
          const loc = 0.493 + v * 0.47;
          return [
            V(0.271 + 0.897 * loc, 0.038 + 0.226 * loc - 0.052 * sin(loc * TAU), 0.057 * side),
            0.013 + 0.009 * v,
            bone,
          ];
        },
        14,
        0.55,
      );
    }
    const hock = V(-0.711, -0.137, 0.075 * side);
    const foot = V(-1.258, -0.093, 0.093 * side);
    taper(V(-0.125, -0.092, 0.077 * side), hock, 0.044, 0.019, slate);
    taper(hock, foot, 0.017, 0.01, slate);
    if (hero) {
      oval(hock, 0.035, 0.024, 0.024, slate, 0.45);
      for (const s of [-1, 0, 1])
        taper(
          foot,
          V(-1.469 + 0.041 * Math.abs(s), -0.076 + s * 0.018, 0.093 * side + s * 0.037),
          0.01,
          0.003,
          slate,
        );
    } else taper(foot, V(-1.445, -0.076, 0.093 * side), 0.013, 0.003, slate);
  }
  for (let i = -4; i <= 4; i++) {
    const t = i / 4;
    vane(
      V(-0.271, 0.061, 0.095 * t),
      V(-0.881 + 0.081 * t * t, 0.109 - 0.084 * t * t, 0.23 * t),
      0.06,
      0.05,
      silver,
      1,
    );
  }
  for (const side of [-1, 1]) {
    const p = (x, y, z) => V(x, y, z * side);
    function shoulder(t) {
      return p(0.205 - 0.16 * sin(t * PI) + 0.067 * t, 0.097 + 0.049 * sin(t * PI), 0.115 + 0.967 * t);
    }
    // The inner joint, arm and hand are bent separately in the vertex shader.
    sheet(hero ? 10 : 3, hero ? 20 : 6, 2, (u, v) => {
      const b = shoulder(v);
      b.x -= u * (0.6 - 0.16 * v);
      b.y += 0.042 * sin(u * PI);
      return [b, bone.clone().lerp(silver, u * 0.42)];
    });
    const count = hero ? 17 : 11;
    for (let i = 0; i < count; i++) {
      const a = i / (count - 1);
      const root = shoulder(a);
      root.y -= 0.026 + 0.022 * a;
      const tip = p(-0.627 + 0.224 * a ** 3, 0.067 - 0.047 * a, 0.112 + 1.254 * a);
      vane(
        root,
        tip,
        hero ? 0.074 : 0.105,
        0.024,
        bone.clone().lerp(slate, 0.15 + 0.72 * (1 - a)),
        2,
        side,
      );
    }
    // Splayed primaries have deep, naturally separated tips.
    for (let i = 0; i < 11; i++) {
      const a = i / 10;
      const b = p(0.063 + 0.172 * a, 0.074 + 0.013 * a, 0.857 + 0.164 * a);
      const tip = p(
        -0.564 + 0.728 * a - 0.099 * sin(a * PI),
        0.032 + 0.118 * a + 0.015 * sin(i * 2.6),
        1.281 + 0.911 * sin(1.67 * a) - 0.209 * a ** 9,
      );
      vane(
        b,
        tip,
        0.107 - 0.056 * a,
        0.037 + 0.012 * a,
        slate.clone().lerp(C(0x47556b), 0.12 + 0.23 * a),
        3,
        side,
      );
    }
    if (hero) {
      // Folded upper arm and wrist soften the leading contour in steep banks.
      sheet(11, 25, 2, (u, v) => {
        const p = shoulder(v),
          r = 0.059 - 0.035 * v;
        p.x += r * cos(TAU * u) - 0.026;
        p.y += r * sin(TAU * u) * 0.79 + 0.026;
        return [p, bone.clone().multiplyScalar(0.815 + 0.16 * sin(TAU * u))];
      });
      // Secondary flight feathers overlap in two rows across the underwing.
      for (let i = 0; i < 20; i++) {
        const t = i / 20;
        const root = shoulder(t);
        root.y -= 0.034;
        vane(
          root,
          p(-0.49 + 0.368 * t, 0.007, 0.128 + 1.199 * t),
          0.072,
          -0.016,
          silver.clone().lerp(bone, 0.25 + 0.22 * t),
          2,
          -side,
        );
      }
    }
    // Coverts and a soft, curved leading edge run across the wing roots.
    const rows = hero ? 3 : 1;
    for (let k = 0; k < rows; k++) {
      const N = hero ? 18 : 11;
      for (let i = 0; i < N; i++) {
        const u = (i + 0.16 * k) / (N - 1);
        const t = 0.02 + 0.959 * u;
        const root = shoulder(t);
        root.y += 0.013 + 0.019 * k;
        const tip = p(
          -0.477 + 0.135 * k + 0.512 * t ** 3,
          0.091 + 0.035 * k,
          0.139 + (0.98 + 0.42 * t - 0.09 * k) * t,
        );
        vane(
          root,
          tip,
          hero ? 0.071 : 0.118,
          0.035 - 0.009 * k,
          bone.clone().lerp(silver, (i % 3) * 0.075),
          2,
          side,
        );
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('profile', new T.Float32BufferAttribute(profile, 3));
  geometry.setAttribute('pigment', new T.Float32BufferAttribute(palette, 3));
  geometry.setAttribute('motion', new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4));
  geometry.setAttribute('accent', new T.InstancedBufferAttribute(new Float32Array(capacity), 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.attributes.motion.setUsage(T.DynamicDrawUsage);
  return geometry;
}

function plumage(sun, hero) {
  const geometry = birdGeometry(hero, hero ? 1 : LIMIT);
  const material = new T.ShaderMaterial({
    uniforms: { sun: { value: sun } },
    defines: hero ? {} : { EXPOSURE: 1 },
    side: T.DoubleSide,
    forceSinglePass: true,
    transparent: !hero,
    depthWrite: hero,
    vertexShader: `
      attribute vec3 profile, pigment;
      attribute vec4 motion;
      attribute float accent;
      varying vec3 vProfile, vPigment, vNormal, vPosition;
      varying vec3 vEcho;
      void main(){
        vec3 p=position,n=normal;
        float phase=motion.x,amp=motion.y;
        if(profile.z>1.5){
          float s=sign(p.z), z=max(0.,abs(p.z)-.124);
          // The wrist and long flight feathers follow the elbow with a delay.
          float bend=.12+amp*(.836*sin(phase)+.072*sin(2.*phase-.7));
          float hand=bend+.045+.245*amp*sin(phase-1.29);
          float tip=.016+amp*1.072*sin(phase-.833);
          float f=max(0.,z-.92);
          float a0=min(z,.473), a1=clamp(z-.473,0.,.447);
          float a=mix(bend,hand,smoothstep(.33,.58,z));
          a=mix(a,tip,smoothstep(.787,1.131,z));
          float skew=(.03+.085*cos(phase)*amp)*smoothstep(.08,1.15,z);
          float relY=p.y-.101+skew*p.x;
          p.y=.101+a0*sin(bend)+a1*sin(hand)+f*sin(tip)+relY*cos(a);
          p.z=s*(.124+a0*cos(bend)+a1*cos(hand)+f*cos(tip)-relY*sin(a));
          p.x+=.155*sin(phase-1.54)*amp*f+.054*sin(phase+.37)*z;
          n.yz=mat2(cos(a),-s*sin(a),s*sin(a),cos(a))*n.yz;
          n.x-=skew*n.y;
        }
        if(profile.z>.5 && profile.z<1.5)p.y+=.076*sin(phase-.87)*(-p.x-.23);
        mat4 world=modelMatrix*instanceMatrix;
        vec4 vertex=world*vec4(p,1.);
        vPosition=vertex.xyz;
        vNormal=mat3(world)*n;
        vPigment=pigment; vProfile=profile; vEcho=vec3(motion.zw,accent);
        gl_Position=projectionMatrix*viewMatrix*vertex;
      }`,
    fragmentShader: `
      varying vec3 vProfile, vPigment, vNormal, vPosition;
      varying vec3 vEcho;
      uniform vec3 sun;
      void main(){
        vec3 eye=normalize(cameraPosition-vPosition);
        vec3 n=vNormal*inversesqrt(max(.00001,dot(vNormal,vNormal)));
        n*=dot(n,eye)<0.?-1.:1.;
        float rim=pow(max(0.,1.-dot(n,eye)),3.);
        float sunward=max(0.,dot(n,sun));
        float lit=.397+.297*n.y+.46*sunward;
        float radiance=pow(max(0.,dot(reflect(-sun,n),eye)),25.);
        float shaft=0.,edge=0.,barbs=0.;
        if(vProfile.z>.5){
          float d=abs(vProfile.x-.5)*2.;
          shaft=(1.-smoothstep(.0,.035+fwidth(d)*.65,d))*(1.-vProfile.y);
          edge=smoothstep(.68,.995,d);
          float st=(vProfile.y-.116*d)*234.;
          barbs=sin(st)*(1.-smoothstep(1.,3.1,fwidth(st)));
        }
        vec3 shade=vec3(.28,.394,.609);
        vec3 gold=vec3(1.0,.49,.186);
        vec3 color;
        float alpha=1.;
        #ifdef EXPOSURE
          float age=vEcho.x;
          vec3 tint=mix(vec3(1.,.54,.108),vec3(.932,.247,.12),smoothstep(.03,.24,age));
          tint=mix(tint,vec3(.32,.381,.81),smoothstep(.18,.57,age));
          tint=mix(tint,vec3(.13,.887,1.),smoothstep(.49,.88,age));
          float silk=dot(vPigment,vec3(.23,.67,.1));
          float mainFrame=vEcho.z;
          vec3 tintLight=mix(tint,vec3(1.,.93,.78),.22*mainFrame);
          bool body=vProfile.z<.5;
          float sheen=body ? .1+silk+.21*lit : .25+.53*silk+.35*lit;
          color=tintLight*(sheen+.41*rim+.61*edge+.38*shaft);
          color+=vec3(.092,.13,.21)*(edge+rim);
          if(body){
            color+=tint*(.067+.25*mainFrame);
            alpha=vEcho.y*(.21+.055*rim+.456*mainFrame);
          }else{
            alpha=vEcho.y*clamp(.059+.042*lit+.171*edge+.155*rim+.065*shaft+
                 mainFrame*(.238+.117*lit),.046,.765);
          }
        #else
          float backlight=max(0.,-dot(n,sun));
          vec3 light=shade*(.89+.54*n.y)+vec3(1.,.806,.566)*(.277+.63*sunward);
          float underwing=1.-smoothstep(-.8,.36,n.y);
          if(vProfile.z>1.5){
            light+=vec3(1.,.523,.23)*.234*underwing*backlight;
            light*=.84+.17*smoothstep(.0,.83,vProfile.y);
          }
          color=vPigment*light*(1.+.197*shaft+.061*barbs-.083*edge);
          color+=gold*(radiance*.31+rim*(.147+.31*sunward)+.038*edge);
          color+=vec3(.132,.172,.232)*rim*(1.-sunward);
          if(vProfile.z>2.5)color+=vec3(.052,.108,.167)*(.49+.032*barbs+rim);
          // Soft shoulder preserves texture in the sunlit pearl feathers.
          vec3 excess=max(color-.732,vec3(0.));
          color+=excess/(1.+3.9*excess)-excess;
        #endif
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.InstancedMesh(geometry, material, hero ? 1 : LIMIT);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

// The sky is evaluated in world space and reflected analytically in the wake.
// A second, smaller perspective pass captures the moving sculpture itself.
function estuary(sun, reflection) {
  const uniforms = {
    sun: { value: sun },
    reflection: { value: reflection.texture },
    size: { value: new T.Vector2() },
    loop: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 ray;
      void main(){
        vec3 d=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.);
        ray=(vec4(d,0.)*viewMatrix).xyz;
        gl_Position=vec4(position.xy,.99999,1.);
      }`,
    fragmentShader: `
      uniform vec3 sun;
      uniform vec2 size;
      uniform float loop;
      uniform sampler2D reflection;
      varying vec3 ray;
      float hash(vec2 p){
        vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
      }
      float bank(vec2 a){
        return .54*noise(a)+.28*noise(a*2.82)+.14*noise(a*6.03)+.04*noise(a*14.6);
      }
      vec3 sky(vec3 d){
        float sunDot=clamp(dot(d,sun),0.,1.);
        vec3 cold=vec3(.019,.049,.126);
        vec3 dawn=vec3(.873,.359,.142);
        float veil=exp(-abs(d.y)*8.6);
        vec3 haze=mix(vec3(.313,.236,.31),dawn,.086+.913*pow(sunDot,4.));
        vec3 tint=mix(cold,haze,veil);
        float h=length(d-sun);
        vec2 cloud=d.xz/max(.059,d.y+.013)*vec2(.91,3.06);
        float strata=bank(cloud+vec2(cos(loop),sin(loop))*.25);
        tint+=smoothstep(.46,.76,strata)*mix(vec3(.092,.084,.105),vec3(.283,.129,.09),sunDot)*
              smoothstep(.026,.17,d.y)*(.29+sunDot);
        // A copper afterglow along the ridge and softer aureole above it.
        tint+=vec3(.33,.128,.092)*exp(-21.*abs(d.y-.061))*(.28+.72*sunDot);
        tint+=vec3(1.,.413,.159)*(.418*exp(-4.61*h)+.534*exp(-15.5*h));
        float disc=1.-smoothstep(.039,.041,h);
        tint=mix(tint,vec3(1.97,1.26,.826),disc);
        // Mountain screens at the far bank.
        for(int j=0;j<3;j++){
          float k=float(j);
          float ridge=.013+.086*bank(d.xz*7.3+vec2(7.83*k,2.34*k));
          ridge*=(1.13-.281*k);
          float face=1.-smoothstep(ridge-.002,ridge+.002,d.y);
          vec3 rock=mix(vec3(.016,.036,.094),haze,.063+.28*exp(-18.*h));
          tint=mix(tint,rock,(.38+.214*k)*face);
        }
        return tint+vec3(.044,.046,.063)*exp(-67.*abs(d.y));
      }
      void main(){
        vec3 d=normalize(ray);
        vec2 uv=gl_FragCoord.xy/size;
        vec3 color;
        if(d.y<0.){
          float fall=max(-d.y,.001);
          vec3 hit=cameraPosition+d*cameraPosition.y/fall;
          vec2 p=hit.xz;
          vec2 drift=vec2(cos(loop),sin(loop));
          vec2 ripple=vec2(dot(p,vec2(.83,.51)),dot(p,vec2(-.51,.83)));
          // Filter ripples by their screen-space footprint near the horizon.
          vec2 fp=fwidth(ripple);
          vec2 r1=vec2(1.1,5.83), r2=vec2(1.84,13.93), r3=vec2(.158,.956);
          float m1=1.-smoothstep(.21,.86,length(fp*r1));
          float m2=1.-smoothstep(.21,.86,length(fp*r2));
          float m3=1.-smoothstep(.21,.86,length(fp*r3));
          float ripple1=.5+m1*(noise(ripple*r1+drift*2.04)-.5);
          float ripple2=.5+m2*(noise(ripple*r2+drift.yx*2.27)-.5);
          float swell=.5+m3*(noise(ripple*r3+drift*1.17)-.5);
          float move=(ripple1-.5)+.21*(ripple2-.5)+.72*(swell-.5);
          move*=smoothstep(.012,.103,fall);
          vec3 r=normalize(vec3(d.x+.032*move,fall+.19*move,d.z-.027*move));
          float reflectionFactor=.074+.58*pow(max(0.,1.-fall),4.);
          float sunAngle=length(r-sun);
          vec3 fog=sky(r);
          vec3 bulk=vec3(.004,.023,.052)+vec3(.001,.009,.019)*swell;
          color=mix(bulk+vec3(.002,.005,.008)*move,fog,reflectionFactor);
          vec2 offset=vec2(.004*move,.018*move);
          vec4 reflected=texture2D(reflection,clamp(vec2(uv.x,1.-uv.y)+offset,0.,1.));
          color+=reflected.rgb*(.226+.46*pow(max(0.,1.-fall),3.));
          float glitter=pow(clamp(dot(r,sun),0.,1.),142.);
          float streak=exp(-12.*sunAngle)*smoothstep(.018,.124,fall);
          color+=vec3(1.,.49,.137)*(.23*glitter+.51*streak+
                   smoothstep(.637,.86,ripple1)*glitter*.82);
          color+=vec3(.24,.335,.53)*smoothstep(.73,.92,ripple2)*.034*abs(move);
        }else color=sky(d);
        color*=1.-.43*dot(uv-.5,uv-.5);
        color+=.00063*(hash(gl_FragCoord.xy)-.5);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  plane.frustumCulled = false;
  plane.renderOrder = -999;
  return plane;
}

export async function create({ renderer }) {
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(37, 16 / 9, 0.045, 175);
  const reflectedCamera = camera.clone();
  const raw = renderer.getDrawingBufferSize(new T.Vector2());
  const mirror = new T.WebGLRenderTarget(360, 200, { depthBuffer: true });
  const sun = V(),
    horizon = estuary(sun, mirror);
  const live = plumage(sun, true),
    ghosts = plumage(sun, false);
  scene.add(horizon, live, ghosts);
  const transform = new T.Matrix4();
  const color = new T.Color();
  let history = 5,
    spacing = 0.24,
    orbit = 0,
    elevation = 0,
    zoom = 1,
    drag = false;
  let customView = null,
    customLight = null,
    path = flight;
  const upright = V(0, 1, 0);
  const cache = [];

  function pose(t) {
    const a = phase(t);
    const position = path(t);
    const step = 0.018;
    const past = path(t - step),
      future = path(t + step);
    const forward = future.clone().sub(past).normalize();
    if (!forward.lengthSq()) forward.set(1, 0, 0);
    const right = forward.clone().cross(upright);
    if (right.lengthSq() < 0.0001) right.set(0, 0, 1);
    const turn = future.clone().sub(position).normalize().sub(position.clone().sub(past).normalize());
    const lean = clamp(turn.dot(right.normalize()) * (0.94 / step), -0.66, 0.66);
    right.applyAxisAngle(forward, -lean);
    const up = right.clone().cross(forward).normalize();
    const beat = a * 19 + 0.534 * sin(3 * a) + 0.175 * sin(6 * a) + 0.58;
    const flap = 0.94 - 0.493 * T.MathUtils.smoothstep(sin(a * 3 + 1.83), 0.12, 0.962);
    position.y -= 0.058 * flap * sin(beat - 0.52);
    return { position, forward, right, up, beat, flap };
  }

  function expose(mesh, index, p, age, weight, accent = 0) {
    transform.makeBasis(p.forward, p.up, p.right);
    transform.setPosition(p.position);
    mesh.setMatrixAt(index, transform);
    mesh.geometry.attributes.motion.setXYZW(index, p.beat, p.flap, age, weight);
    mesh.geometry.attributes.accent.setX(index, accent);
  }

  function exposures(t, hero) {
    expose(live, 0, hero, 0, 1);
    // Subdivide the 24 second period into whole sample intervals. This keeps
    // every snapshot stationary across scrubbing, wraparound and frame rates.
    const step = PERIOD / Math.round(PERIOD / spacing);
    const last = Math.floor(t / step + 1e-7);
    const count = Math.min(LIMIT, Math.ceil(history / step));
    const keys = [];
    for (let j = 0; j < count; j++) {
      const k = last - j,
        sample = k * step,
        age = Math.max(0, t - sample);
      if (age >= history) continue;
      const index = ((k % LIMIT) + LIMIT) % LIMIT;
      let record = cache[index];
      if (!record || record.sample !== sample) {
        record = { sample, value: pose(sample) };
        cache[index] = record;
      }
      const p = record.value;
      const a = age / history;
      const fadeIn = T.MathUtils.smoothstep(age, 0, Math.min(0.41, history * 0.65));
      const fadeOut = 1 - T.MathUtils.smoothstep(a, 0.69, 1);
      const alpha = fadeIn * fadeOut * (1 - 0.24 * a) * Math.min(1, Math.sqrt(step / 0.211));
      // Increase density at regular shutter intervals so individual heads,
      // bodies and primary feathers remain legible among the shorter exposures.
      const accent = step > 0.49 ? 1 : Math.pow(0.5 + 0.5 * cos((sample * TAU) / 0.96), 5);
      const distance = p.position.distanceToSquared(camera.position);
      keys.push({ p, a, alpha, distance, accent });
    }
    keys.sort((a, b) => b.distance - a.distance);
    ghosts.count = keys.length;
    keys.forEach(({ p, a, alpha, accent }, i) => expose(ghosts, i, p, a, alpha, accent));
    for (const m of [live, ghosts]) {
      m.instanceMatrix.needsUpdate = true;
      m.geometry.attributes.motion.needsUpdate = true;
      m.geometry.attributes.accent.needsUpdate = true;
    }
  }

  function resize(w, h) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    horizon.material.uniforms.size.value.set(w, h);
    const scale = Math.min(0.48, 720 / w);
    mirror.setSize(Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)));
  }
  resize(raw.x, raw.y);

  function render(t) {
    const a = phase(t),
      p = pose(t);
    const forward = p.forward.clone().setY(0).normalize();
    const radial = forward.clone().cross(upright);
    const spread = clamp(history / 5, 0.22, 1.8);
    const portrait = clamp(camera.aspect / 1.68, 0.34, 1);
    const focus = p.position
      .clone()
      .addScaledVector(forward, -2.14 * Math.min(1.26, spread) * portrait)
      .addScaledVector(radial, -0.77);
    focus.y -= 0.34;
    const yaw = 0.112 + 0.474 * sin(2 * a - 0.402) + orbit;
    const pitch = clamp(0.282 - 0.194 * cos(2 * a) + 0.041 * sin(a) + elevation, -0.108, 1.496);
    const dist =
      ((10.34 + 0.96 * sin(2 * a + 0.3) - 0.63 * cos(a) + 0.97 * (spread - 1)) * zoom) /
      Math.pow(portrait, 0.55);
    camera.position
      .copy(focus)
      .addScaledVector(radial, dist * cos(yaw) * cos(pitch))
      .addScaledVector(forward, dist * sin(yaw) * cos(pitch))
      .addScaledVector(upright, dist * sin(pitch));
    camera.position.y = Math.max(0.26, camera.position.y);
    camera.up.copy(upright);
    camera.fov = 37;
    camera.lookAt(focus);
    customView?.(camera, t, pose, history);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    sun.set(0.241, 0.103, -0.966).normalize();
    customLight?.(sun, t);
    sun.normalize();
    horizon.material.uniforms.loop.value = a;
    exposures(t, p);

    // Reflect the view across Y=0. Flipping screen Y in the sampler preserves
    // handedness for the mirrored camera and keeps the reflection registered.
    reflectedCamera.copy(camera, false);
    reflectedCamera.position.y *= -1;
    const f = camera.getWorldDirection(V());
    f.y *= -1;
    const up = upright.clone().applyQuaternion(camera.quaternion);
    reflectedCamera.up.set(-up.x, up.y, -up.z);
    reflectedCamera.lookAt(f.add(reflectedCamera.position));
    const oldTarget = renderer.getRenderTarget();
    const oldAlpha = renderer.getClearAlpha();
    renderer.getClearColor(color);
    horizon.visible = false;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(mirror);
    renderer.render(scene, reflectedCamera);
    renderer.setRenderTarget(oldTarget);
    renderer.setClearColor(color, oldAlpha);
    horizon.visible = true;
    renderer.render(scene, camera);
  }

  function pointer(kind, x, y, dx, dy) {
    if (kind === 'down') drag = true;
    if (kind === 'up' || kind === 'cancel') drag = false;
    if (kind === 'move' && drag) {
      orbit -= dx * TAU;
      elevation = clamp(elevation + dy * 2.7, -0.52, 1.48);
    }
    if (kind === 'wheel') zoom = clamp(zoom * Math.exp(0.078 * Math.sign(dy)), 0.58, 2.46);
  }
  function control(key, v) {
    if (key === 'history') history = clamp(Number(v), 0.01, PERIOD);
    if (key === 'spacing') spacing = clamp(Number(v), 0.08, 1.2);
  }
  function reset() {
    history = 5;
    spacing = 0.24;
    orbit = elevation = 0;
    zoom = 1;
    drag = false;
  }
  function dispose() {
    mirror.dispose();
    for (const m of [live, ghosts, horizon]) {
      m.geometry.dispose();
      m.material.dispose();
      if (m.isInstancedMesh) m.dispose();
    }
    scene.clear();
  }
  const art = {
    scene,
    camera,
    pose,
    live,
    ghosts,
    setView(fn) {
      customView = fn;
    },
    setLight(fn) {
      customLight = fn;
    },
    setPath(fn) {
      path = fn || flight;
      cache.length = 0;
    },
  };
  return { render, resize, pointer, control, reset, dispose, art };
}
