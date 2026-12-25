import { verifySession } from "../../_lib/auth.js";
import { env } from "cloudflare:workers";

export async function onRequestPost({ request, env }) {
  if (!(await verifySession(request, env.AUTH))) {
    return json({ error: "Unauthorized" }, 401);
  }

  const { name } = await request.json();
  if (!name) return json({ error: "Missing name" }, 400);

  const raw = await env.ACTORS.get("actors.json", "json");
  if (!raw) return json({ error: "actors.json not found" }, 500);

  const idx = raw.findIndex(a => a.name === name);
  if (idx === -1) return json({ error: "Not found" }, 404);

  const actor = raw[idx];
  raw.splice(idx, 1);
  await env.ACTORS.put("actors.json", JSON.stringify(raw, null, 2));

  if (actor.photo) {
    await env.IMAGES.delete(actor.photo + ".jpg");
  }

  return json({ commit: "deleted" });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}   
