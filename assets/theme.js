// テーマ切替（LiveScope日本版と同じ仕様・同じボタン）
// 標準はダーク。選択は localStorage の mlbscope_theme に保存し、全ページ共通。
// このスクリプトは <head> で読み込み、CSS の描画前に data-theme を付けて
// チラつき（FOUC）を防ぐ。ボタン本体は各ページのヘッダーにある #themeBtn。
try{ document.documentElement.dataset.theme = localStorage.getItem("mlbscope_theme") || "dark"; }catch(e){ document.documentElement.dataset.theme = "dark"; }
document.addEventListener("DOMContentLoaded", () => { const b = document.getElementById("themeBtn"); if(!b) return;
  const paint = () => { b.textContent = document.documentElement.dataset.theme === "light" ? "\u2600" : "\u263E"; };
  paint();
  b.onclick = () => { const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = next; try{ localStorage.setItem("mlbscope_theme", next); }catch(e){} paint(); };
});
