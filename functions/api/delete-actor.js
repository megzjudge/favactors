import { verifySession } from "../_lib/auth.js";
import { getFile, commitFiles } from "../_lib/github.js";

const OWNER = "megzjudge";
const REPO = "favactors";
const BRANCH = "main";

export async function onRequestPost({ request, env }) {
  if (!(await verifySession(request, env.AUTH))) {
    return json({ error: "Unauthorized" }, 401);
  }
  if (!env.GITHUB_TOKEN) return json({ error: "GitHub not configured" }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  const name = (body.name || "").trim();
  if (!name) return json({ error: "Name is required" }, 400);

  let actorsFile;
  try {
    actorsFile = await getFile(OWNER, REPO, BRANCH, "actors.json", env.GITHUB_TOKEN);
  } catch (e) {
    return json({ error: "Could not read repo files: " + e.message }, 502);
  }

  let actors;
  try {
    actors = JSON.parse(actorsFile.content || "[]");
  } catch (e) {
    if (!actorsFile.content.trim()) {
      actors = [];
    } else {
      return json({ error: "actors.json is not valid JSON: " + e.message }, 500);
    }
  }

  const idx = actors.findIndex((a) => a.name.toLowerCase() === name.toLowerCase());
  if (idx === -1) return json({ error: "Not found" }, 404);

  const actor = actors[idx];
  actors.splice(idx, 1);

  const filesToCommit = [];
  filesToCommit.push({ path: "actors.json", content: JSON.stringify(actors, null, 2) + "\n", encoding: "utf-8" });

  if (actor.photo) {
    const key = actor.photo;
    const imagePath = `images/${key}.jpg`;

    let scriptFile;
    try {
      scriptFile = await getFile(OWNER, REPO, BRANCH, "script.js", env.GITHUB_TOKEN);
    } catch (e) {
      return json({ error: "Could not read repo files: " + e.message }, 502);
    }

    let scriptText;
    try {
      scriptText = removeAsset(scriptFile.content, key);
    } catch (e) {
      return json({ error: "Could not patch script.js: " + e.message }, 500);
    }

    filesToCommit.push({ path: "script.js", content: scriptText, encoding: "utf-8" });
    filesToCommit.push({ path: imagePath, content: "", encoding: "base64" });
  }

  let commitSha;
  try {
    commitSha = await commitFiles(
      OWNER,
      REPO,
      BRANCH,
      env.GITHUB_TOKEN,
      filesToCommit,
      `admin: delete ${name}`
    );
  } catch (e) {
    return json({ error: "Commit failed: " + e.message }, 502);
  }

  return json({ ok: true, commit: commitSha });
}

function removeAsset(scriptText, key) {
  const marker = "var ASSETS = {";
  const start = scriptText.indexOf(marker);
  if (start === -1) throw new Error("ASSETS block not found in script.js");
  const closeIdx = scriptText.indexOf("\n};", start);
  if (closeIdx === -1) throw new Error("ASSETS block close not found");

  const lineRe = new RegExp(`[,\n]\s*["']${key}["']\s*:\s*["'][^"']*["']`);
  const match = lineRe.exec(scriptText.slice(start, closeIdx));
  if (!match) return scriptText;

  const absStart = start + match.index;
  const absEnd = absStart + match[0].length;
  return scriptText.slice(0, absStart) + scriptText.slice(absEnd);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
