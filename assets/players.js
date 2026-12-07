// 選手一覧ページ: 全選手（出場中＋デビュー待ち）を1つの表にまとめる。
// 絞り込みチップ（すべて／投手／野手／デビュー待ち）つき。
// 行を押すと選手詳細（player.html?id=）へ移動する。
function ageOn(birthDate, refISO) {
  if (!birthDate || !refISO) return null;
  const b = birthDate.split("-").map(Number);
  const r = refISO.slice(0, 10).split("-").map(Number);
  let age = r[0] - b[0];
  if (r[1] < b[1] || (r[1] === b[1] && r[2] < b[2])) age -= 1;
  return age;
}
function hitLine(p) {
  const c = (p.season_stats.hitting || {}).combined;
  return c && (c.atBats || 0) >= 10 ? c : null;
}
function pitLine(p) {
  const c = (p.season_stats.pitching || {}).combined;
  return c && (c.gamesPlayed || 0) > 0 ? c : null;
}
function isPitcher(p) {
  return p.position === "P" || p.position === "TWP" || !!pitLine(p);
}
function isFielder(p) {
  return (p.position !== "P" && p.position !== "TWP") || !!hitLine(p);
}
function statLineHTML(p) {
  if (!p.has_mlb_stats) return "―";
  const lines = [];
  const h = hitLine(p);
  if (h) {
    lines.push(`${esc(t("avg"))} ${esc(h.avg)} · ${esc(t("hrUnit", { v: h.homeRuns }))} · ${esc(t("rbi"))} ${h.rbi}`);
  }
  const pi = pitLine(p);
  if (pi) {
    lines.push(`${esc(t("winUnit", { v: pi.wins }))} · ${esc(t("era"))} ${esc(pi.era)} · ${pi.strikeOuts} ${esc(t("strikeOutsPit"))}`);
  }
  return lines.length ? lines.join("<br>") : "―";
}

let filter = "all";
let dataset = null;

function renderTable() {
  const ds = dataset;
  const ref = ds.generated_at;
  let rows = ds.players.slice();
  // 初期の並び: 出場中を先に、その中では所属チーム名順→名前順
  rows.sort((a, b) => {
    if (a.has_mlb_stats !== b.has_mlb_stats) return a.has_mlb_stats ? -1 : 1;
    const ta = teamNameJa(a.current_team), tb = teamNameJa(b.current_team);
    if (ta !== tb) return ta < tb ? -1 : 1;
    const na = playerName(a), nb = playerName(b);
    return na < nb ? -1 : na > nb ? 1 : 0;
  });
  if (filter === "pitcher") rows = rows.filter(isPitcher);
  if (filter === "fielder") rows = rows.filter(isFielder);
  if (filter === "waiting") rows = rows.filter((p) => !p.has_mlb_stats);
  const handVal = (v) => v === "L" ? t("handL") : v === "S" ? t("handS") : t("handR");
  const head = [t("player"), t("affil"), t("position"), `${t("bat")}/${t("throwHand")}`,
                t("colAge"), t("colStatus"), t("colLine")];
  const body = rows.map((p) => {
    const age = ageOn(p.birth_date, ref);
    const status = p.has_mlb_stats
      ? `<span class="badge">${esc(t("statusActive"))}</span>`
      : `<span class="badge gray">${esc(t("statusWaiting"))}</span>`;
    return `<tr class="clickable" data-id="${p.id}">` +
      `<td><a href="player.html?id=${p.id}">${esc(playerName(p))}</a>` +
      `<div class="sub">${esc(playerSubName(p))}</div></td>` +
      `<td>${esc(teamNameJa(p.current_team))}</td>` +
      `<td>${esc(p.position || "―")}</td>` +
      `<td>${esc(handVal(p.bat))}/${esc(handVal(p.throw))}</td>` +
      `<td>${age == null ? "―" : age + esc(t("ageUnit"))}</td>` +
      `<td>${status}</td>` +
      `<td>${statLineHTML(p)}</td></tr>`;
  }).join("");
  document.getElementById("tbl").innerHTML =
    `<div class="tblwrap"><table class="tbl players-tbl">` +
    `<thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${body}</tbody></table></div>`;
  document.querySelectorAll("#tbl tr.clickable").forEach((tr) => {
    tr.addEventListener("click", (ev) => {
      if (ev.target.closest("a")) return; // 名前リンクはそのまま遷移
      location.href = `player.html?id=${tr.dataset.id}`;
    });
  });
}

async function main() {
  dataset = await loadDataset();
  const ds = dataset;
  document.getElementById("page-title").textContent =
    t("playersHeading", { season: ds.season });
  document.getElementById("players-note").textContent = t("playersNote", {
    count: ds.players.length,
    active: ds.active_players.length,
    waiting: ds.waiting_players.length,
  });
  document.querySelectorAll("#filter-chips button").forEach((b) => {
    b.addEventListener("click", () => {
      filter = b.dataset.filter;
      document.querySelectorAll("#filter-chips button")
        .forEach((x) => x.classList.toggle("on", x === b));
      renderTable();
    });
  });
  renderTable();
}
main().catch((e) => {
  document.getElementById("tbl").innerHTML =
    `<p class="note">${esc(e.message)}</p>`;
});
