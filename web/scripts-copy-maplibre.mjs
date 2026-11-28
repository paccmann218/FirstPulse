// Copies MapLibre's module worker + shared chunk to public/ so the worker URL is stable in dev and prod.
import { copyFileSync, mkdirSync } from 'fs';
mkdirSync('public/maplibre', { recursive: true });
for (const f of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) copyFileSync(`node_modules/maplibre-gl/dist/${f}`, `public/maplibre/${f}`);
console.log('maplibre worker copied');
