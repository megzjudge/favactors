app.post("/api/delete-actor", (req, res) => {
  const { name } = req.body;
  const data = JSON.parse(fs.readFileSync("actors.json", "utf8"));
  const idx = data.findIndex(a => a.name === name);
  if (idx === -1) return res.status(404).json({ error: "Not found" });

  const actor = data[idx];
  data.splice(idx, 1);
  fs.writeFileSync("actors.json", JSON.stringify(data, null, 2));

  // remove photo if present
  if (actor.photo) {
    const imgPath = path.join(__dirname, "images", actor.photo + ".jpg");
    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
  }

  // commit if you're tracking in git (same as your save endpoint)
  const commit = execSync("git add -A && git commit -m 'delete " + name + "' --quiet").toString().trim();

  res.json({ commit });
});
