import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const mime = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', csv: 'text/csv',
  json: 'application/json', geojson: 'application/geo+json'
};
const publicFile = /^(?:index\.html|styles\.css|src\/[\w-]+\.js|vendor\/(?:leaflet\.(?:js|css)|osmtogeojson\.js|three\.module\.js|polygon-clipping\.js|turf-(?:buffer|intersects)\.js)|data\/[\w-]+\.(?:csv|json|geojson))$/;

export function makeServer() {
  return createServer(async (request, response) => {
    const path = request.url.split('?')[0].slice(1) || 'index.html';
    if (!publicFile.test(path)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(new URL(path, import.meta.url));
      response.writeHead(200, { 'Content-Type': `${mime[path.split('.').pop()]}; charset=utf-8` }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  makeServer().listen(4173, '127.0.0.1', () => console.log('SiteLens: http://127.0.0.1:4173'));
}

