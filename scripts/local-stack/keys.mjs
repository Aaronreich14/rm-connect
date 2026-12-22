// Erzeugt die lokalen anon- und service_role-Schlüssel (HS256) aus JWT_SECRET.
import { createHmac } from "node:crypto";
const secret = process.env.JWT_SECRET;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (role) => {
  const h = b64({ alg: "HS256", typ: "JWT" }), p = b64({ iss: "supabase-local", role, exp: 2000000000 });
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
};
console.log(`ANON_KEY=${sign("anon")}\nSERVICE_ROLE_KEY=${sign("service_role")}`);
