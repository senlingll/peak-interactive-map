import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'dist');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(resolve(root, 'src/public'), output, { recursive: true });
await cp(resolve(root, 'data'), resolve(output, 'data'), { recursive: true });
await cp(resolve(root, 'schema'), resolve(output, 'schema'), { recursive: true });
await build({
  entryPoints: [resolve(root, 'src/scripts/map-3d.mjs')],
  outfile: resolve(output, 'map-3d.js'),
  bundle: true,
  minify: false,
  treeShaking: true,
  format: 'esm',
  target: 'es2022',
  plugins: [{
    name: 'external-map-source',
    setup(buildApi) {
      buildApi.onResolve({ filter: /[\\/]map-source\.js$/ }, () => ({ path: '/map-source.js', external: true }));
    },
  }],
});
await writeFile(resolve(output, 'index.html'), `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PEAK Interactive Map Source</title></head>
<body><main><h1>PEAK Interactive Map Source</h1><p>This repository publishes the reusable viewer modules and processed data. Try the complete <a href="https://peak-game.wiki/interactive-map/">3D map on PEAK Game Wiki</a>.</p><p>See the <a href="https://peak-game.wiki/map-rotation#today-map">current map rotation</a> and the <a href="https://peak-game.wiki/items/">item database</a>.</p></main></body>
</html>
`, 'utf8');
