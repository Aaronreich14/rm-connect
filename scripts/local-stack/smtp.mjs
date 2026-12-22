// Minimaler SMTP-Empfänger für Tests: speichert jede Mail als Datei in $MAIL_DIR.
import net from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
const dir = process.env.MAIL_DIR ?? "/opt/localsb/mail";
mkdirSync(dir, { recursive: true });
net.createServer((s) => {
  let data = false, buf = "", mail = "";
  s.write("220 localhost\r\n");
  s.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) {
        if (line === ".") { data = false; writeFileSync(`${dir}/${Date.now()}-${Math.random().toString(36).slice(2)}.eml`, mail); mail = ""; s.write("250 OK\r\n"); }
        else mail += (line.startsWith("..") ? line.slice(1) : line) + "\r\n";
        continue;
      }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") s.write("250 localhost\r\n");
      else if (cmd === "DATA") { data = true; s.write("354 End with .\r\n"); }
      else if (cmd === "QUIT") { s.write("221 Bye\r\n"); s.end(); }
      else s.write("250 OK\r\n");
    }
  });
}).listen(2500, "127.0.0.1");
