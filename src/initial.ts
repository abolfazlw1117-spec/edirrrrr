export type Tab = "html" | "css" | "js";
export type Code = Record<Tab, string>;

export const INITIAL: Code = {
  html: `<div class="card">
  <h1>سلام دنیا 👋</h1>
  <p>این یک مثال ساده است.</p>
  <button id="btn">کلیک: 0</button>
</div>`,
  css: `body {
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
  js: `let count = 0;
const btn = document.getElementById("btn");

btn.addEventListener("click", () => {
  count++;
  btn.textContent = "کلیک: " + count;
});`,
};
