// 成績ランキング: 打者／投手の表（見出しクリックで並び替え）＋
// シーズンリーダーズ（追加作業27でトップページから移設）。
"use strict";

// ===== シーズンリーダーズ（表 .tbl で出す。列は 順位／選手／チーム／数値） =====
function leaderTable(rowsHTML) {
  return `<div class="tblwrap"><table class="tbl leader-tbl"><thead><tr>` +
    `<th>${esc(t("rankHead"))}</th><th>${esc(t("player"))}</th>` +
    `<th>${esc(t("team"))}</th><th>${esc(t("valueHead"))}</th>` +
    `</tr></thead><tbody>${rowsHTML}</tbody></table></div>`;
}
// 日本人選手のみモードの行（上位5人）。チーム列はランキング表と同じく
// 「その成績を挙げたチーム」（season_stat_teams の先頭）を出す。
function jpLeaderRows(players, group, key, asc, fmt) {
  const rows = players
    .filter((p) => p.season_stats[group] && p.season_stats[group].combined[key] != null)
    .map((p) => ({ p, v: parseFloat(p.season_stats[group].combined[key]) }))
    .filter((r) => !Number.isNaN(r.v))
    .sort((a, b) => (asc ? a.v - b.v : b.v - a.v))
    .slice(0, 5);
  return rows.map((r, i) => {
    const st = (r.p.season_stat_teams && r.p.season_stat_teams[0]) || r.p.current_team;
    return `<tr><td>${i + 1}</td>` +
      `<td><a href="player.html?id=${r.p.id}">${esc(playerName(r.p))}</a></td>` +
      `<td>${esc(teamNameJa(st))}</td>` +
      `<td class="v">${fmt(r.p.season_stats[group].combined[key])}</td></tr>`;
  }).join("");
}

// ===== リーダーズの「日本人選手のみ／全選手」切替 =====
const LMODE_KEY = "mlbscope_leaders_mode";
function getLMode() {
  try { return localStorage.getItem(LMODE_KEY) === "all" ? "all" : "jp"; }
  catch (e) { return "jp"; }
}
// 全選手モードの1カテゴリ分。リーグ別（ア・リーグ／ナ・リーグ）に分け、
// 各リーグの上位10順位を表で出す。日本人選手は赤ハイライト＋詳細リンク。
// そのリーグで最高の日本人選手が表示圏外なら、その表の最下部に
// 「最高の日本人選手」行を足す。
function allLeaderTables(ds, cat, fmt) {
  const list = (ds.leaders_all || {})[cat] || [];
  if (!list.length) return "";
  const byId = new Map(ds.players.map((p) => [p.id, p]));
  const nameOf = (e) => (e.is_japanese && byId.has(e.person_id))
    ? playerName(byId.get(e.person_id)) : e.name_en;
  const rowHTML = (e) => {
    const nm = e.is_japanese
      ? `<a href="player.html?id=${e.person_id}">${esc(nameOf(e))}</a>`
      : esc(e.name_en);
    return `<tr${e.is_japanese ? ' class="hl"' : ""}><td>${e.rank}</td><td>${nm}</td>` +
      `<td>${esc(teamNameJa(e.team))}</td><td class="v">${fmt(e.value)}</td></tr>`;
  };
  return ["AL", "NL"].map((lg) => {
    const sub = list.filter((e) => e.league === lg);
    if (!sub.length) return "";
    // 「上位10」は順位基準（同順位は全員出す。件数で切ると10位の選手が
    // 11行目になって落ちるため）。暴走防止に最大15行で抑える。
    const shown = sub.filter((e) => e.rank <= 10).slice(0, 15);
    const shownIds = new Set(shown.map((e) => e.person_id));
    let rows = shown.map(rowHTML).join("");
    const best = sub.find((e) => e.is_japanese);
    if (best && !shownIds.has(best.person_id)) {
      rows += `<tr class="hl best"><td>★</td>` +
        `<td><a href="player.html?id=${best.person_id}">${esc(t("bestJapanese"))}${esc(t("colon"))}${esc(nameOf(best))}</a></td>` +
        `<td>${esc(teamNameJa(best.team))}</td>` +
        `<td class="v">${fmt(best.value)} <span class="sub">(${esc(t("inLeagueRank", { rank: best.rank }))})</span></td></tr>`;
    }
    return `<h4 class="league-head">${esc(t(lg === "AL" ? "leagueAL" : "leagueNL"))}</h4>` +
      leaderTable(rows);
  }).join("");
}
function renderLeaders(ds) {
  const act = ds.active_players;
  const rate3 = (v) => esc(Number(v).toFixed(3).replace(/^0/, ""));
  const rate2 = (v) => esc(Number(v).toFixed(2));
  const boxes = [
    [t("catBatter"), t("homeRuns"), "hitting", "homeRuns", false, (v) => esc(t("hrUnit", { v })), "homeRuns", (v) => esc(t("hrUnit", { v }))],
    [t("catBatter"), t("avg"), "hitting", "avg", false, (v) => esc(v), "avg", rate3],
    [t("catBatter"), t("ops"), "hitting", "ops", false, (v) => esc(v), "ops", rate3],
    [t("catPitcher"), t("wins"), "pitching", "wins", false, (v) => esc(t("winUnit", { v })), "wins", (v) => esc(t("winUnit", { v }))],
    [t("catPitcher"), t("era"), "pitching", "era", true, (v) => esc(v), "era", rate2],
    [t("catPitcher"), t("strikeOutsPit"), "pitching", "strikeOuts", false, (v) => `${v}`, "strikeOuts", (v) => `${v}`],
  ];
  const mode = getLMode();
  document.getElementById("leaders").innerHTML = boxes.map(([cat, title, group, key, asc, jpFmt, allCat, allFmt]) =>
    `<div class="leader-box"><h3><span class="cat">${esc(cat)}</span> ${esc(title)}</h3>` +
    `${mode === "all" ? allLeaderTables(ds, allCat, allFmt) : leaderTable(jpLeaderRows(act, group, key, asc, jpFmt))}</div>`).join("");
  const tg = document.getElementById("leaders-toggle");
  if (tg && ds.leaders_all) {
    tg.style.display = "";
    tg.querySelector('[data-lmode="jp"]').textContent = t("leadersJpOnly");
    tg.querySelector('[data-lmode="all"]').textContent = t("leadersAll");
    tg.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("on", b.dataset.lmode === mode);
      b.onclick = () => {
        try { localStorage.setItem(LMODE_KEY, b.dataset.lmode); } catch (e) { /* 保存できなくても切替はする */ }
        renderLeaders(ds);
      };
    });
  }
}

// [表示ラベルの辞書キー, ソートキー] 。三振は打者＝strikeOutsBat／投手＝strikeOutsPit で訳し分ける
const HIT_COLS = [
  ["player", null], ["team", null],
  ["games", "gamesPlayed"], ["avg", "avg"], ["homeRuns", "homeRuns"],
  ["rbi", "rbi"], ["ops", "ops"], ["hits", "hits"],
  ["stolenBases", "stolenBases"], ["baseOnBalls", "baseOnBalls"], ["strikeOutsBat", "strikeOuts"],
];
const PIT_COLS = [
  ["player", null], ["team", null],
  ["games", "gamesPlayed"], ["gamesStarted", "gamesStarted"], ["wins", "wins"],
  ["losses", "losses"], ["saves", "saves"], ["era", "era"],
  ["inningsPitched", "inningsPitched"], ["strikeOutsPit", "strikeOuts"], ["whip", "whip"],
];

// 列幅（割合）。固定レイアウトで器の幅に必ず収める（追加作業30）。
// 選手・チーム列に広めに取り、率系（打率・OPS・防御率・WHIP）と
// 投球回は桁数が多いので数値列の中では広めにする。合計は100%。
const HIT_WIDTHS = [20, 12, 7.5, 9, 7, 7.5, 9, 7, 7, 7, 7];
const PIT_WIDTHS = [20, 11, 7.5, 7, 6, 6.5, 6.5, 9, 10.5, 7, 9];

let state = { group: "hitting", sortKey: "homeRuns", sortDir: -1, ds: null };

// 投球回 "123.1" は 123回1/3 なので、並び替え用に実数化する
function numVal(key, v) {
  if (v == null) return -Infinity;
  if (key === "inningsPitched") {
    const [ip, frac] = String(v).split(".");
    return parseInt(ip, 10) + (parseInt(frac || "0", 10) / 3);
  }
  const n = parseFloat(v);
  return Number.isNaN(n) ? -Infinity : n;
}

function renderTable() {
  const { ds, group } = state;
  const cols = group === "hitting" ? HIT_COLS : PIT_COLS;
  const rows = ds.active_players
    .filter((p) => p.season_stats[group])
    .map((p) => ({ p, s: p.season_stats[group].combined }));
  rows.sort((a, b) => {
    const d = numVal(state.sortKey, a.s[state.sortKey]) - numVal(state.sortKey, b.s[state.sortKey]);
    return state.sortDir * d;
  });
  const head = cols.map(([labelKey, key]) => {
    const mark = key && key === state.sortKey ? (state.sortDir === -1 ? " ▼" : " ▲") : "";
    return `<th data-key="${key || ""}">${esc(t(labelKey))}${mark}</th>`;
  }).join("");
  const body = rows.map(({ p, s }) => {
    const cells = cols.map(([, key], i) => {
      if (i === 0) {
        // 成績所属と現在所属が違う選手は、名前セルの下に短い現在所属サブラインを付ける。
        // チームセルに長文の注記を入れると表が崩れるので、全文は選手ページにのみ置く
        return `<td><a href="player.html?id=${p.id}">${esc(playerName(p))}</a>${currentTeamSubline(p)}</td>`;
      }
      if (i === 1) {
        // ランキングのチーム列は「その成績を挙げたチーム」の短い名前だけを出す
        const st = p.season_stat_teams[0];
        return `<td>${esc(teamNameJa(st))}</td>`;
      }
      return `<td>${esc(s[key])}</td>`;
    }).join("");
    return `<tr>${cells}</tr>`;
  }).join("");
  const widths = group === "hitting" ? HIT_WIDTHS : PIT_WIDTHS;
  const colgroup = `<colgroup>${widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup>`;
  document.getElementById("tbl").innerHTML =
    `<div class="tblwrap"><table class="tbl rank-tbl">${colgroup}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  document.querySelectorAll("th[data-key]").forEach((th) => {
    if (!th.dataset.key) return;
    th.addEventListener("click", () => {
      if (state.sortKey === th.dataset.key) state.sortDir *= -1;
      else { state.sortKey = th.dataset.key; state.sortDir = -1; }
      renderTable();
    });
  });
}

async function main() {
  state.ds = await loadDataset();
  document.getElementById("page-title").textContent =
    t("rankingTitle", { season: state.ds.season });
  // この表はレギュラーシーズン成績のみ（ポストシーズン・オープン戦は含まない）
  document.getElementById("ranking-type").textContent =
    t("regularLabel", { season: state.ds.season });
  // リーダーズもレギュラーシーズン成績のみ。その旨を見出しに明示する
  const leadersH = document.querySelector('[data-i18n="leaders"]');
  if (leadersH) leadersH.textContent = t("leaders") + `（${t("regularSeasonStats")}）`;
  const tabs = document.querySelectorAll(".tabs button");
  tabs.forEach((btn) => btn.addEventListener("click", () => {
    tabs.forEach((b) => b.classList.toggle("on", b === btn));
    state.group = btn.dataset.group;
    state.sortKey = state.group === "hitting" ? "homeRuns" : "wins";
    state.sortDir = -1;
    renderTable();
  }));
  renderTable();
  renderLeaders(state.ds);
}
main().catch((e) => {
  document.getElementById("tbl").innerHTML = `<p class="note">${esc(e.message)}</p>`;
});
