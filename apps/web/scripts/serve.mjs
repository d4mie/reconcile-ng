// Tiny static server for the exported site (used by `npm start` and e2e tests).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = join(import.meta.dirname, '..', 'out');
const port = Number(process.env.PORT ?? 3000);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain', '.woff2': 'font/woff2' };

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  for (const candidate of [path, `${path}.html`, join(path, 'index.html')]) {
    try {
      const body = await readFile(join(root, candidate));
      res.writeHead(200, { 'content-type': types[extname(candidate)] ?? 'application/octet-stream' });
      return res.end(body);
    } catch {
      // not this candidate; try the next one
    }
  }
  res.writeHead(404).end('Not found');
}).listen(port, () => console.log(`Reconcile NG on http://localhost:${port}`));
