// very small proxy for dev only — run with: node tools/dev-proxy.js
const http = require('http');
const httpProxy = require('http-proxy');

const API_TARGET = 'https://fastapi.simplifyth.com:8083'; // backend
const PORT = 4000;

const proxy = httpProxy.createProxyServer({
  target: API_TARGET,
  changeOrigin: true,
  secure: false, // if backend uses self-signed cert in dev
});

const server = http.createServer((req, res) => {
  // optionally rewrite path or add headers here
  // forward everything to backend
  proxy.web(req, res, {}, (err) => {
    console.error('Proxy error', err);
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Bad Gateway (proxy)');
  });
});

server.listen(PORT, () => {
  console.log(`Dev proxy running: http://localhost:${PORT} -> ${API_TARGET}`);
});
