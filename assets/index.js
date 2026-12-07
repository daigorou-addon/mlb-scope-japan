// トップページ: 速報ボード、次の試合、選手カード、デビュー待ち
// （シーズンリーダーズは追加作業27で成績ランキングページへ移設した）
"use strict";

function cardStats(p) {
  const parts = [];
  const h = p.season_stats.hitting && p.season_stats.hitting.combined;
  const pit = p.season_stats.pitching && p.season_stats.pitching.combined;
  if (h && h.atBats > 0) {
    parts.push(`<div><span class="lbl">${esc(t("avg"))}</span> <b>${esc(h.avg)}</b>　<span class="lbl">${esc(t("homeRuns"))}</span> <b>${h.homeRuns}</b>　<span class="lbl">${esc(t("rbi"))}</span> <b>${h.rbi}</b>　<span class="lbl">${esc(t("ops"))}</span> <b>${esc(h.ops)}</b></div>`);
  }
  if (pit && pit.inningsPitched !== "0.0") {
    parts.push(`<div><span class="lbl">${esc(t("wins"))}/${esc(t("losses"))}</span> <b>${esc(t("wl", { w: pit.wins, l: pit.losses }))}</b>　<span class="lbl">${esc(t("era"))}</span> <b>${esc(pit.era)}</b>　<span class="lbl">${esc(t("strikeOutsPit"))}</span> <b>${pit.strikeOuts}</b></div>`);
  }
  return parts.join("");
}

function playerCard(p, season) {
  return `<a class="card" href="player.html?id=${p.id}">
    <div class="pname">${esc(playerName(p))}</div>
    <div class="pen">${esc(playerSubName(p))} / ${esc(p.position || "")}</div>
    <div class="team">${esc(teamNameJa(p.current_team))} <span class="ten">${esc(p.current_team ? p.current_team.name_en : "")}</span></div>
    <div class="stats">${cardStats(p)}</div>
    ${cardTeamLine(p, season)}
  </a>`;
}

// 今日の日本人選手（速報ボード）: dataset.live_sample には、種別を問わず
// 「日本人所属チームが出た直近の試合日」の実データが入っている（本番ルール。
// オープン戦期間に再生成すれば直近のオープン戦の日になる）。シーズン中は
// 取得係が当日分を同じ形で入れる。見出しと注記には日付と種別を必ず併記する。
function liveGameRow(g) {
  const score = `${g.away_score} - ${g.home_score}`;
  const lines = g.jp_players.map((p) => {
    const parts = [];
    if (p.hitting) {
      const h = p.hitting;
      parts.push(`${t("atBats")} ${h.at_bats} · ${t("hits")} ${h.hits} · ${t("homeRuns")} ${h.home_runs} · ${t("rbi")} ${h.rbi}`);
    }
    if (p.pitching) {
      const pi = p.pitching;
      let s = `${t("inningsPitched")} ${pi.ip} · ${t("runsAgainst")} ${pi.runs} · ${t("strikeOutsPit")} ${pi.strike_outs}`;
      if (pi.decision === "W") s += ` · ${t("winMark")}`;
      else if (pi.decision === "L") s += ` · ${t("lossMark")}`;
      else if (pi.decision === "SV") s += ` · ${t("saves")}`;
      parts.push(s);
    }
    return `<div class="who"><a class="plname" href="player.html?id=${p.id}"><b>${esc(playerName(p))}</b></a>${esc(t("colon"))}${esc(parts.join(" / "))}</div>`;
  }).join("");
  return `<div class="game-row"><div class="when">${esc(t("finalStatus"))}</div>` +
    `<div class="match">${esc(teamNameJa(g.away))} <span class="score">${esc(score)}</span> ${esc(teamNameJa(g.home))}</div>${lines}</div>`;
}
function renderLive(ds) {
  const ls = ds.live_sample;
  const sec = document.getElementById("live-section");
  if (!ls || !ls.games || !ls.games.length) return;
  const d = new Date(`${ls.date}T12:00:00`);
  const dateStr = d.toLocaleDateString(LOCALES[getLang()], {
    year: "numeric", month: "long", day: "numeric", weekday: "short",
  });
  // 見出しには種別を、注記には日付と種別を必ず併記する（いつの・何の試合か
  // 分からないボードにしないため）
  const typeName = t("gameType" + (ls.game_type || "R"));
  const h2 = sec.querySelector("h2");
  if (h2) {
    const suffix = getLang() === "ja" ? `（${typeName}）` : ` (${typeName})`;
    h2.textContent = t("todayPlayers") + suffix;
  }
  document.getElementById("live-note").textContent =
    t("liveSampleNote", { date: dateStr, type: typeName });
  document.getElementById("live-list").innerHTML = ls.games.map(liveGameRow).join("");
  sec.style.display = "";
}

// 次の試合（オープン戦）: 日本人所属チームの直近の試合を新しい順に並べる
function renderUpcoming(ds) {
  const up = ds.upcoming_games;
  const sec = document.getElementById("upcoming-section");
  if (!up || !up.games || !up.games.length) return;
  const today = todayJST();
  // JSTの今日以降に始まる試合だけ（start_jst はJSTのISO文字列）
  const games = up.games.filter((g) => g.start_jst.slice(0, 10) >= today);
  if (!games.length) return;
  const first = games[0];
  const days = Math.round(
    (new Date(first.start_jst.slice(0, 10)) - new Date(today)) / 86400000);
  const cd = days <= 0 ? t("opensToday") : t("daysLeft", { days });
  document.getElementById("upcoming-note").textContent = t("upcomingNote", {
    season: up.season, first: fmtGameJST(first.start_jst, first.start_tbd), cd,
  });
  document.getElementById("upcoming-list").innerHTML =
    games.slice(0, 8).map(gameRowHTML).join("");
  sec.style.display = "";
}

async function main() {
  const ds = await loadDataset();
  const act = ds.active_players;
  document.getElementById("page-title").textContent = t("indexTitle", { season: ds.season });
  // 選手カードの数字はレギュラーシーズン成績のみ。その旨を見出しに明示する
  const regSuffix = `（${t("regularSeasonStats")}）`;
  const activeH = document.querySelector('[data-i18n="activePlayers"]');
  if (activeH) activeH.textContent = t("activePlayers") + regSuffix;
  document.getElementById("index-sub").textContent =
    t("indexSub", { updated: fmtDateJST(ds.generated_at) });
  renderLive(ds);
  renderUpcoming(ds);

  const grid = document.getElementById("player-grid");
  grid.innerHTML = act.map((p) => playerCard(p, ds.season)).join("");

  const wait = document.getElementById("waiting-grid");
  wait.innerHTML = ds.waiting_players.map((p) => `
    <div class="card">
      <div class="pname">${esc(playerName(p))}</div>
      <div class="pen">${esc(playerSubName(p))} / ${esc(p.position || "")}</div>
      <div class="team">${esc(teamNameJa(p.current_team))} <span class="ten">${esc(p.current_team ? p.current_team.name_en : "")}</span></div>
      <div class="lbl">${esc(t("waitingNoStats", { season: ds.season }))}</div>
    </div>`).join("");
}
main().catch((e) => {
  document.getElementById("player-grid").innerHTML = `<p class="note">${esc(e.message)}</p>`;
});
