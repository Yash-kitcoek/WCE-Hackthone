// Deploy check: serves the app under a sub-path like GitHub Pages does (http://localhost:5174/WCE-Hackthone/).
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), base = '/WCE-Hackthone/', types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (!url.startsWith(base)) { res.writeHead(404); return res.end('404 outside base path: ' + url); }
  const file = path.normalize(path.join(root, url.slice(base.length) || 'index.html'));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (e, b) => { if (e) { res.writeHead(404); return res.end('404 ' + url); } res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }); res.end(b); });
}).listen(5174, () => console.log('subpath server on http://localhost:5174' + base));
