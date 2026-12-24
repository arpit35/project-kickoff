import { createServer } from 'node:http';
import { addLink, findLink } from './store.js';

const port = Number(process.env.PORT ?? 4080);

createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/links') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { url } = JSON.parse(body);
    response.writeHead(201, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ code: addLink(url) }));
    return;
  }
  const url = findLink(request.url.slice(1));
  response.writeHead(url ? 302 : 404, url ? { location: url } : {});
  response.end();
}).listen(port);
