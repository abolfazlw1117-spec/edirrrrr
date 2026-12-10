// Runs automatically on "npx cap sync": copies the Java files into the Android project.
const fs = require("fs");
const path = require("path");
const dest = path.join(__dirname, "../android/app/src/main/java/com/livecodeeditor/app");
if (fs.existsSync(dest)) {
  for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith(".java")))
    fs.copyFileSync(path.join(__dirname, f), path.join(dest, f));
  console.log("Folder plugin installed");
}
