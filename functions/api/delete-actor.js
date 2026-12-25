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

  const key = sanitizeKey(name);
  if (!key) return json({ error: "Name produced an empty key" }, 400);

  // Read the index
  let indexFile;
  try {
    indexFile = await getFile(OWNER, REPO, BRANCH, "actors/index.json", env.GITHUB_TOKEN);
  } catch (e) {
    return json({ error: "Could not read index: " + e.message }, 502);
  }

  let index;
  try {
    index = JSON.parse(indexFile.content || "[]");
  } catch (e) {
    if (!indexFile.content.trim()) index = [];
    else return json({ error: "actors/index.json is not valid JSON: " + e.message }, 500);
  }

  const idx = index.findIndex((a) => a.key === key);
  if (idx === -1) return json({ error: "Not found" }, 404);

  // Read the actor file to get the photo key
  let photoKey = "";
  try {
    const actorFile = await getFile(OWNER, REPO, BRANCH, `actors/${key}.json`, env.GITHUB_TOKEN);
    const actor = JSON.parse(actorFile.content || "{}");
    photoKey = actor.photo || "";
  } catch {
    // no file, no photo
  }

  const filesToCommit = [];

  // Update the index (remove this actor)
  index.splice(idx, 1);
  filesToCommit.push({ path: "actors/index.json", content: JSON.stringify(index, null, 2) + "\n", encoding: "utf-8" });

  // Remove from script.js if there's a photo
  if (photoKey) {
    let scriptFile;
    try {
      scriptFile = await getFile(OWNER, REPO, BRANCH, "script.js", env.GITHUB_TOKEN);
    } catch (e) {
      return json({ error: "Could not read script.js: " + e.message }, 502);
    }

    let scriptText;
    try {
      scriptText = removeAsset(scriptFile.content, photoKey);
    } catch (e) {
      return json({ error: "Could not patch script.js: " + e.message }, 500);
    }

    filesToCommit.push({ path: "script.js", content: scriptText, encoding: "utf-8" });
    filesToCommit.push({ path: `images/${photoKey}.jpg`, content: "", encoding: "base64" });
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

function sanitizeKey(name) {
  return name.replace(/[^A-Za-z0-9]/g, "");
}

function removeAsset(scriptText, key) {
  const marker = "var ASSETS = {";
  const start = scriptText.indexOf(marker);
  if (start === -1) throw new Error("ASSETS block not found in script.js");
  const closeIdx = scriptText.indexOf("\n};", start);
  if (closeIdx === -1) throw new Error("ASSETS block close not found");

  const lineRe = new RegExp(`[,\n]\\s*["']${key}["']\\s*:\\s*["'][^"']*["']`);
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
