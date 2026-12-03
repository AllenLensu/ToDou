// Assemble a self-contained HyperFrames composition, including the local fonts and score.
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(source, '../../..');
const output = path.join(root, '.cache/todou-film');
const read = name => readFile(path.join(source, name), 'utf8');
const gsapPath = process.argv[2] ?? path.join(root, '.cache/promo-tools/node_modules/gsap/dist/gsap.min.js');
const transition = .42;
const chapters = [
  ['intro', 6], ['capture', 8], ['native', 15], ['organize', 9],
  ['agenda', 12], ['overview', 10], ['library', 10], ['template', 12],
  ['repeat', 10], ['calendar', 10], ['remind', 10],
  ['follow', 11], ['offline', 10], ['access', 12], ['appearance', 12],
  ['sync', 10], ['cadence', 11], ['recover', 10], ['backup', 11],
  ['restore', 13], ['editing', 12], ['end', 6]
];
const groups = ['bookends', 'middle', 'agenda', 'planning', 'platform', 'data', 'control'];
await mkdir(output, { recursive: true });
await Promise.all([
  cp(path.join(root, 'public/fonts'), path.join(output, 'fonts'), { recursive: true }),
  cp(path.join(source, 'media'), path.join(output, 'media'), { recursive: true }),
  copyFile(path.join(source, 'score.m4a'), path.join(output, 'score.m4a')),
  copyFile(gsapPath, path.join(output, 'gsap.min.js'))
]);

const fragments = (await Promise.all(groups.map(name => read(name + '.html')))).join('\n');
const scenes = new Map();
for (const match of fragments.matchAll(/^<section\b([^>]+)>[\s\S]*?^<\/section>/gm)) {
  const id = /\bid="([^"]+)"/.exec(match[1])[1];
  if (scenes.has(id)) throw new Error('Duplicate scene: ' + id);
  scenes.set(id, match[0]);
}
const starts = {};
let duration = 0;
const clips = chapters.map(([id, seconds], i) => {
  if (!scenes.has(id)) throw new Error('Missing scene: ' + id);
  starts[id] = duration;
  const length = seconds + (i < chapters.length - 1 ? transition : 0);
  const attributes = `data-start="${duration}" data-duration="${length.toFixed(2)}" data-track-index="${1 + i % 2}"`;
  duration += seconds;
  return scenes.get(id).replace('<section ', '<section ' + attributes + ' ').replace('class="scene', 'class="clip scene');
});
const styles = (await Promise.all(['film', ...groups.slice(1)].map(name => read(name + '.css')))).join('\n');
const animations = (await Promise.all(groups.map(name => read(name + '.js')))).join('\n');
const document = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>ToDou 1.1 · 周五的清单</title>
<style>${styles}</style><script src="gsap.min.js"></script></head><body>
<div id="film" data-composition-id="todou" data-start="0" data-duration="${duration}" data-width="1920" data-height="1080">
${clips.join('\n')}
<audio id="score" data-start="0" data-duration="${duration}" data-track-index="3" data-volume="1" src="score.m4a"></audio>
</div>
<script>
const tl = gsap.timeline({paused:true, defaults:{ease:'power2.out'}});
const starts = ${JSON.stringify(starts)};
function sceneTimeline(id) {
  const scene = gsap.timeline({defaults:{ease:'power2.out'}});
  tl.add(scene, starts[id]);
  return scene;
}
${animations}
for (const [id, start] of Object.entries(starts).slice(1)) {
  tl.fromTo('#' + id, {clipPath:'inset(0 100% 0 0)'}, {clipPath:'inset(0 0% 0 0)',duration:${transition},ease:'power2.inOut'}, start);
}
window.__timelines = {todou:tl};
</script></body></html>`;
await writeFile(path.join(output, 'index.html'), document);
const metadata = [';FFMETADATA1', 'title=ToDou 1.1 · 周五的清单'];
for (const [id, seconds] of chapters) {
  const header = scenes.get(id).match(/<header[^>]*><span>ToDou<\/span><span>([^<]+)<\/span>/)[1];
  const title = header.replaceAll('&nbsp;', ' ').split('/')[0].trim();
  metadata.push('[CHAPTER]', 'TIMEBASE=1/1000', 'START=' + starts[id] * 1000,
    'END=' + (starts[id] + seconds) * 1000, 'title=' + title);
}
await writeFile(path.join(output, 'chapters.ffmeta'), metadata.join('\n') + '\n');
console.log(`${clips.length} chapters · ${duration}s · ${output}`);
