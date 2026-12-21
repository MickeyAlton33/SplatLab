import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const [port, frameCount, targetWidth] = process.argv.slice(2).map(Number);
const processFilm = process.argv[5] === 'Process';
const length = frameCount / 8;
const width = targetWidth,
  height = (width * 9) / 16;
mkdirSync('cuts', { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--use-angle=metal', '--no-first-run'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('response', (r) => {
  if (r.status() > 399) errors.push(r.url());
});
let ff;
try {
  await page.goto('http://127.0.0.1:' + port + '/proof.html');
  await page.waitForFunction(() => document.body.dataset.ready, undefined, { timeout: 120000 });
  if (!(await page.evaluate(() => !!window.demo)))
    throw Error('Could not initialize WebGL 2. ' + errors.join(' '));
  if (processFilm)
    await page.evaluate(async () => {
      const { assemble } = await import('/assembly.js');
      window.illustrate = await assemble(window.demo);
    });
  ff = spawn(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-nostdin',
      '-y',
      '-f',
      'mjpeg',
      '-framerate',
      '24',
      '-i',
      'pipe:0',
      '-vf',
      'scale=out_color_matrix=bt709:in_color_matrix=bt601:in_range=full:out_range=tv,format=yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '16',
      '-preset',
      'fast',
      '-threads',
      '6',
      '-movflags',
      '+faststart',
      '-an',
      processFilm ? 'Process.mp4' : 'Tour.mp4',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const done = once(ff, 'close');
  for (let j = 0; j < frameCount; j++) {
    const data = await page.evaluate(
      async ({ f, cut, u }) => {
        if (window.illustrate) return window.illustrate(u);
        demo.aim(demo.tour(f));
        if (cut) await demo.stable(75);
        else {
          demo.draw(true);
          await demo.lens.settle(demo.camera);
          await new Promise((resolve) => setTimeout(resolve, 25));
          demo.draw(true);
        }
        return demo.renderer.domElement.toDataURL('image/jpeg', 0.98).split(',')[1];
      },
      { f: j, cut: j % length === 0, u: j / (frameCount - 1) },
    );
    const raw = Buffer.from(data, 'base64');
    if (!processFilm && j % length === Math.floor(length / 2)) {
      writeFileSync('cuts/' + Math.floor(j / length) + '.jpg', raw);
      if (j < length) writeFileSync('Cover.jpg', raw);
    }
    if (!ff.stdin.write(raw)) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  if ((await done)[0] !== 0) throw Error('FFmpeg did not complete the tour');
  if (errors.length) throw Error(errors.join(' '));
} finally {
  if (ff && ff.exitCode === null) ff.kill();
  await browser.close();
}
