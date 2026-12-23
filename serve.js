// Zero-dependency static server for local use: node serve.js  ->  http://localhost:5173
// Listens on this machine only unless HOST is set.
const http = require('http'), fs = require('fs'), path = require('path');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.png': 'image/png' };

// base: serve under a sub-path, the way GitHub Pages does
function createServer(root, base = '/') {
  root = path.resolve(root);
  return http.createServer((req, res) => {
    const end = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(text); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'Method not allowed');
    let url; try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { return end(400, 'Bad request'); }
    if (url.includes('\0')) return end(400, 'Bad request');
    if (!url.startsWith(base)) return end(404, 'Not found');
    const file = path.resolve(root, '.' + path.sep + (url.slice(base.length) || 'index.html')), rel = path.relative(root, file);
    if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some((p) => p.startsWith('.'))) return end(403, 'Forbidden');
    fs.readFile(file, (err, buf) => {
      if (err) return end(404, 'Not found');
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
}
module.exports = createServer;
if (require.main === module) {
  const port = +process.env.PORT || 5173, base = process.env.BASE || '/';
  createServer(__dirname, base).listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Drishti on http://localhost:${port}${base}`));
}
