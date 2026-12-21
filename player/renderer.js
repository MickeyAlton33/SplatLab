import * as assets from './assets.js';
import * as T from 'three';
import { SparkRenderer, SplatMesh } from 'spark';
import { makeLens } from './lens.js';
const vec = (v) => new T.Vector3().fromArray(v);
const pixel = new T.Vector2();
export async function rendererFor(canvas, progress = () => {}) {
  const params = new URLSearchParams(location.search);
  const info = await assets.model();
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1, 0.047, 24);
  const spark = new SparkRenderer({
    renderer,
    sortRadial: false,
    blurAmount: info.mip ? 0.1 : 0,
    preBlurAmount: info.mip ? 0 : 0.3,
    accumExtSplats: true,
    maxStdDev: 3.3,
    minAlpha: 1 / 255,
    enableLod: false,
    depthTest: false,
    depthWrite: false,
  });
  scene.add(spark);
  const orig = spark.onBeforeRender;
  spark.onBeforeRender = function (...args) {
    orig.apply(this, args);
    this.uniforms.encodeLinear.value = false;
  };
  const scan = new SplatMesh({
    ...assets.gaussian(),
    extSplats: true,
    lod: false,
    enableLod: false,
    raycastable: false,
    onProgress: (o) => {
      if (o.total > 0) progress((0.75 * o.loaded) / o.total);
    },
  });
  const [lens] = await Promise.all([makeLens(), scan.initialized]);
  scene.add(scan);
  progress(0.8);
  const target = new T.WebGLRenderTarget(2, 2, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType,
    depthBuffer: false,
  });
  const post = new T.Scene(),
    flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = new T.ShaderMaterial({
    uniforms: {
      inputTexture: { value: target.texture },
      stepSize: { value: new T.Vector2() },
      amount: { value: 0.5 },
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 p;void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 p;
   uniform vec2 stepSize;
   uniform float amount;
   uniform sampler2D inputTexture;
   vec3 rgb(vec2 uv){
     vec4 g=texture2D(inputTexture,uv);
     return g.rgb+vec3(.585,.57,.535)*(1.-smoothstep(.001,.55,g.a))*(1.-g.a);
   }
   void main(){
     vec3 a=rgb(p);
     vec3 b=rgb(p+vec2(stepSize.x,0.)),c=rgb(p-vec2(stepSize.x,0.));
     vec3 d=rgb(p+vec2(0.,stepSize.y)),e=rgb(p-vec2(0.,stepSize.y));
     vec3 residual=a-.25*(b+c+d+e);
     float contrast=length(max(max(b,c),max(d,e))-min(min(b,c),min(d,e)));
     vec3 sharpen=amount*clamp(residual,-.068,.068)*(1.-smoothstep(.23,.69,contrast));
     vec3 smoothEdge=.24*residual*smoothstep(.44,1.,contrast+length(residual));
     gl_FragColor=vec4(clamp(a+sharpen-smoothEdge,0.,1.),1.);
   }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  post.add(quad);
  const view = { detail: true, dots: false };
  renderer.setClearColor(0, 0);
  function aim({ eye, dir, up = [0, 0, 1], fov = 65 }) {
    camera.position.fromArray(eye);
    camera.up.fromArray(up);
    camera.lookAt(vec(dir).add(camera.position));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(pixel);
    target.setSize(pixel.x, pixel.y);
    lens.original.value?.dispose();
    lens.original.value = new T.FramebufferTexture(pixel.x, pixel.y);
    lens.original.value.type = target.texture.type;
    mat.uniforms.stepSize.value.set(1.25 / pixel.x, 1.25 / pixel.y);
  }
  function draw(still = false) {
    const detail = view.detail && !view.dots;
    if (detail) lens.choose(camera, still);
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.render(scene, camera);
    if (detail) {
      renderer.copyFramebufferToTexture(lens.original.value);
      renderer.autoClear = false;
      renderer.render(lens.output, camera);
    }
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.render(post, flat);
  }
  function dots(value) {
    view.dots = value;
    spark.maxStdDev = value ? 0.29 : 3.3;
    spark.preBlurAmount = value ? 1.2 : info.mip ? 0 : 0.3;
    spark.blurAmount = value ? 0 : info.mip ? 0.1 : 0;
  }
  async function stable(ms = 75) {
    draw(true);
    if (view.detail && !view.dots) await lens.settle(camera);
    for (let j = 0; j < 3; j++) {
      draw(true);
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
    draw(true);
  }
  return { info, renderer, spark, scan, scene, camera, lens, aim, view, resize, draw, dots, stable };
}
