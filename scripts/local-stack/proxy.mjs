// Bildet die Supabase-API-Adresse nach: /auth/v1 → GoTrue, /rest/v1 → PostgREST.
import http from "node:http";
const routes = [["/auth/v1", 9999], ["/rest/v1", 3001]];
http.createServer((req, res) => {
  const hit = routes.find(([p]) => req.url.startsWith(p));
  if (!hit) { res.writeHead(404); return res.end(); }
  const [prefix, port] = hit;
  const up = http.request({ host: "127.0.0.1", port, path: req.url.slice(prefix.length) || "/", method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode, r.headers); r.pipe(res);
  });
  up.on("error", () => { res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(54321, "127.0.0.1");
