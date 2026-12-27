import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(process.cwd());
const port = Number(process.env.PORT || 8080);
const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const server = http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
    }
    let target;
    try {
        let loc = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (loc === '/' || loc.endsWith('/'))
            loc += 'index.html';
        target = path.resolve(root, loc.replace(/^\/+/, ''));
        if (!target.startsWith(root + path.sep)) {
            res.writeHead(403);
            res.end();
            return;
        }
        const body = await fs.readFile(target);
        res.writeHead(200, { 'Content-Type': contentTypes[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : body);
    }
    catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Fichier introuvable.');
    }
});
server.listen(port, '127.0.0.1', () => console.log(`MemorEZ disponible sur http://localhost:${port}/`));
