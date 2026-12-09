export type F = { name: string; content: string };

export const INITIAL_FILES: F[] = [
  {
    name: "index.html",
    content: `<!DOCTYPE html>
<html lang="fa">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>صفحه من</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="card">
    <h1>سلام دنیا 👋</h1>
    <p>این یک مثال ساده است.</p>
    <button id="btn">کلیک: 0</button>
    <p><a href="about.html">درباره من</a></p>
  </div>
  <script src="script.js"></script>
</body>
</html>`,
  },
  {
    name: "about.html",
    content: `<!DOCTYPE html>
<html lang="fa">
<head>
  <meta charset="UTF-8">
  <title>درباره من</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="card">
    <h1>درباره من</h1>
    <p>این صفحه‌ی دوم است.</p>
    <p><a href="index.html">بازگشت</a></p>
  </div>
</body>
</html>`,
  },
  {
    name: "style.css",
    content: `body {
  font-family: Tahoma, sans-serif;
  display: grid;
  place-items: center;
  min-height: 100vh;
  margin: 0;
  background: #f4f6fb;
}
.card {
  background: #fff;
  padding: 24px 32px;
  border-radius: 12px;
  text-align: center;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
}
button {
  padding: 8px 18px;
  border: 0;
  border-radius: 8px;
  background: #2563eb;
  color: #fff;
  cursor: pointer;
}`,
  },
  {
    name: "script.js",
    content: `let count = 0;
const btn = document.getElementById("btn");

btn.addEventListener("click", () => {
  count++;
  btn.textContent = "کلیک: " + count;
});`,
  },
];
