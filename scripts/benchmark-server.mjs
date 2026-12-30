import { createReadStream, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createServer } from 'node:http';

// Serve only the installed SDK, Telos and Three on loopback for the browser benchmarks.
export async function serveSdk(runtimeDir, packetFile) {
  const root = resolve('node_modules/@aetheris/cad/dist');
  readFileSync(resolve(root, runtimeDir, '_framework/dotnet.js'));
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/') {
      res.setHeader('Content-Type', 'text/html');
      return res.end(
        '<title>CAD benchmark</title><script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script>'
      );
    }
    if (packetFile && path === '/packet.ndjson') {
      res.setHeader('Content-Type', 'application/x-ndjson');
      createReadStream(packetFile).on('error', () => res.destroy()).pipe(res);
      return;
    }
    if (path === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    const runtime = path.startsWith('/runtime/');
    const dependency = path.startsWith('/telos/') ? '/telos/' : path.startsWith('/three/') ? '/three/' : null;
    const base = dependency
      ? resolve(
          dependency === '/telos/' ? 'node_modules/@aetheris/three-telos/dist' : 'node_modules/three/build'
        )
      : resolve(root, runtime ? runtimeDir : '.');
    const file = resolve(base, path.slice(dependency?.length ?? (runtime ? 9 : 1)));
    if (!file.startsWith(base + sep)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const data = readFileSync(file);
      res.setHeader(
        'Content-Type',
        file.endsWith('.js')
          ? 'text/javascript'
          : file.endsWith('.wasm')
            ? 'application/wasm'
            : 'application/octet-stream'
      );
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}
