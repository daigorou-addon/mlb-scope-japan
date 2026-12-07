// 順位表: 両リーグ6地区。日本人選手の所属チーム行をハイライトする。
"use strict";

// 日の丸（インラインSVG）。国旗絵文字は Windows の Edge/Chrome で描画されず
// 「JP」の文字になってしまうため、LiveScope のチップと同じく SVG で描く。
// 白地＋赤丸＋細い枠線、18x12。外部画像ファイルは使わない。
const JP_FLAG_SVG = `<svg class="jpflag" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect x="0.5" y="0.5" width="17" height="11" fill="#ffffff" stroke="#b9bec7"/><circle cx="9" cy="6" r="3.6" fill="#bc002d"/></svg>`;

// 地区ID→辞書キー（AL: 200西/201東/202、西 / NL: 203西/204東/205中）
const DIV_KEY = {
  200: "divWest", 201: "divEast", 202: "divCentral",
  203: "divWest", 204: "divEast", 205: "divCentral",
};

// 選手リンクの表示名はフルネーム（追加作業16で苗字方式を廃止）。
// 日本語は漢字フルネーム、それ以外はローマ字フルネーム。common.js の
// playerName() をそのまま使うため、苗字の切り分けや同姓の区別は不要。
// 置き方（追加作業24で確定）：人数にかかわらず、チーム名＋旗と同じ行に
// インラインで続け（span）、「・」区切りで1つのテキストフローにする。
// 追加作業21で2人以上のチームをチーム名の下のブロック（div）に置いたら
// その行だけ縦に広がり行の高さが揃わなくなったため、ユーザーの指摘で
// 全員インラインに戻した。狭い画面では通常のテキストとして自然に
// 折り返すだけで、強制改行やブロックは使わない。
// セル内で完結し、表の幅・列幅には影響しない。

async function main() {
  const ds = await loadDataset();
  document.getElementById("page-title").textContent =
    t("standingsTitle", { season: ds.season });
  // 現在の所属チームごとに日本人選手をまとめる（dataset の current_team 駆動）。
  // 並びはデビュー順（未デビューは後ろ）、同条件ではID順。
  const playersByTeam = new Map();
  for (const p of ds.players) {
    if (!p.current_team) continue;
    const list = playersByTeam.get(p.current_team.id) || [];
    list.push(p);
    playersByTeam.set(p.current_team.id, list);
  }
  for (const list of playersByTeam.values()) {
    list.sort((a, b) => {
      if (a.debut && b.debut) return a.debut === b.debut ? a.id - b.id : (a.debut < b.debut ? -1 : 1);
      if (a.debut) return -1;
      if (b.debut) return 1;
      return a.id - b.id;
    });
  }
  const order = [103, 104];
  const headKeys = ["team", "sWins", "sLosses", "pct", "gb", "streak", "runsScored", "runsAllowed"];
  const html = order.map((lid) => {
    const groups = ds.standings.filter((s) => s.league_id === lid);
    const leagueName = t(lid === 103 ? "leagueAL" : "leagueNL");
    const tables = groups.map((g) => {
      const body = g.teams.map((tm) => {
        const jp = tm.has_japanese ? (playersByTeam.get(tm.id) || []) : [];
        const jpLinks = jp.map((p) =>
          `<a href="player.html?id=${p.id}">${esc(playerName(p))}</a>`);
        // 人数にかかわらずチーム名と同じ行にインライン（span、先頭に
        // 空白区切り、名前同士は「・」区切り）。ブロック要素は使わない。
        const jpHtml = jp.length >= 1
          ? ` <span class="jp-players">${jpLinks.join("・")}</span>`
          : "";
        return `
        <tr class="${tm.has_japanese ? "hl" : ""}">
          <td>${esc(teamNameJa(tm))}${tm.has_japanese ? JP_FLAG_SVG : ""}${jpHtml}</td><td>${tm.wins}</td><td>${tm.losses}</td>
          <td>${esc(tm.pct)}</td><td>${esc(tm.games_back)}</td>
          <td>${esc(tm.streak || "")}</td><td>${tm.runs_scored}</td><td>${tm.runs_allowed}</td>
        </tr>`;
      }).join("");
      const divName = t(DIV_KEY[g.division_id] || "divEast");
      return `<h3 style="margin:18px 0 6px">${esc(leagueName)} ${esc(divName)}</h3>
        <div class="tblwrap standings-wrap"><table class="tbl standings">
        <thead><tr>${headKeys.map((h) => `<th>${esc(t(h))}</th>`).join("")}</tr></thead>
        <tbody>${body}</tbody></table></div>`;
    }).join("");
    return `<h2 class="sec">${esc(leagueName)}</h2>${tables}`;
  }).join("");
  document.getElementById("standings").innerHTML = html;
}
main().catch((e) => {
  document.getElementById("standings").innerHTML = `<p class="note">${esc(e.message)}</p>`;
});
