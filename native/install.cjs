// Runs automatically on "npx cap sync": copies the Java files into the Android project.
const fs = require("fs");
const path = require("path");
const dest = path.join(__dirname, "../android/app/src/main/java/com/livecodeeditor/app");
if (fs.existsSync(dest)) {
  for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith(".java")))
    fs.copyFileSync(path.join(__dirname, f), path.join(dest, f));
  console.log("Folder plugin installed");
}

// App icon
const res = path.join(__dirname, "../android/app/src/main/res");
const icon = path.join(__dirname, "icon.png");
if (fs.existsSync(res) && fs.existsSync(icon)) {
  fs.mkdirSync(path.join(res, "drawable-nodpi"), { recursive: true });
  fs.copyFileSync(icon, path.join(res, "drawable-nodpi/lc_icon.png"));
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@android:color/black"/>
  <foreground android:drawable="@drawable/lc_icon"/>
</adaptive-icon>
`;
  for (const dir of fs.readdirSync(res).filter((d) => d.startsWith("mipmap"))) {
    for (const name of ["ic_launcher", "ic_launcher_round"]) {
      if (dir.includes("anydpi")) fs.writeFileSync(path.join(res, dir, name + ".xml"), xml);
      else fs.copyFileSync(icon, path.join(res, dir, name + ".png"));
    }
  }
  console.log("App icon installed");
}
