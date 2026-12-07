// 選手詳細: シーズン成績（チーム別内訳つき）、直近10試合、通算成績
"use strict";

// 成績表はフルライン（標準の1行分すべて）を出す。列順は dataset の
// HIT_KEYS / PIT_KEYS（build_dataset.py）と一致させる。
// 打撃: G/PA/AB/R/H/2B/3B/HR/RBI/SB/CS/BB/HBP/SO/GIDP/SH/SF/AVG/OBP/SLG/OPS
const HIT_HEAD_KEYS = ["games", "plateAppearances", "atBats", "runs", "hits", "doubles",
  "triples", "homeRuns", "rbi", "stolenBases", "caughtStealing", "baseOnBalls",
  "hitByPitch", "strikeOutsBat", "groundIntoDoublePlay", "sacBunts", "sacFlies",
  "avg", "obp", "slg", "ops"];
const HIT_KEYS = ["gamesPlayed", "plateAppearances", "atBats", "runs", "hits", "doubles",
  "triples", "homeRuns", "rbi", "stolenBases", "caughtStealing", "baseOnBalls",
  "hitByPitch", "strikeOuts", "groundIntoDoublePlay", "sacBunts", "sacFlies",
  "avg", "obp", "slg", "ops"];
// 投球: G/GS/CG/SHO/W/L/SV/HLD/勝率/IP/H/被HR/SO/BB/与死球/R/ER/ERA/WHIP
const PIT_HEAD_KEYS = ["games", "gamesStarted", "completeGames", "shutouts", "wins",
  "losses", "saves", "holds", "winPercentage", "inningsPitched", "hitsAllowed",
  "homeRunsAllowed", "strikeOutsPit", "baseOnBalls", "hitBatsmen", "runsAgainst",
  "earnedRuns", "era", "whip"];
const PIT_KEYS = ["gamesPlayed", "gamesStarted", "completeGames", "shutouts", "wins",
  "losses", "saves", "holds", "winPercentage", "inningsPitched", "hits",
  "homeRuns", "strikeOuts", "baseOnBalls", "hitBatsmen", "runs",
  "earnedRuns", "era", "whip"];

// フルライン表は列数が多い（打撃21項目・投球19項目）ため、横に
// スライドさせるのではなく「基本」「詳細」の2表に縦に分割して出す
// （追加作業30）。行構成（合算＋チーム別内訳）は両表で揃えるので、
// 上下の表で同じ行同士を見比べられる。全項目が必ずどちらかの
// 表に出る（基本＋詳細で元の列を網羅する）。
// 所属列は、移籍などで splits が2つ以上あるブロックのときだけ出す
// （追加作業32）。1チームのみのブロックは単一行で、所属は見出し・
// 注記で既に分かるため列を出さず、数値列だけで幅いっぱいに表示する。
const HIT_BASIC = ["gamesPlayed", "plateAppearances", "atBats", "runs", "hits",
  "homeRuns", "rbi", "stolenBases", "avg", "ops"];
const HIT_DETAIL = ["doubles", "triples", "caughtStealing", "baseOnBalls",
  "hitByPitch", "strikeOuts", "groundIntoDoublePlay", "sacBunts", "sacFlies",
  "obp", "slg"];
const PIT_BASIC = ["gamesPlayed", "gamesStarted", "wins", "losses", "saves",
  "holds", "inningsPitched", "strikeOuts", "era", "whip"];
const PIT_DETAIL = ["completeGames", "shutouts", "winPercentage", "hits",
  "homeRuns", "baseOnBalls", "hitBatsmen", "runs", "earnedRuns"];
// 列幅の重み（割合）。率系と投球回は桁数が多いので広めにする。
// 所属列を出す場合（複数 splits）はこの重みをそのまま使い、残りを
// 所属列にする。所属列を出さない場合（単一 splits）は、重みの比率を
// 保ったまま合計100%に正規化して数値列だけで幅いっぱいにする。
const STAT_WIDE = { inningsPitched: 11, avg: 9.6, obp: 9.6, slg: 9.6,
  ops: 9.6, era: 9.6, whip: 9.6, winPercentage: 9.6 };

function statSubTable(block, pairs, captionKey) {
  const cells = (s) => pairs.map(([, k]) => `<td>${esc(s[k])}</td>`).join("");
  const weights = pairs.map(([, k]) => STAT_WIDE[k] || 7.2);
  let colgroup, headCells, rows;
  if (block.splits.length > 1) {
    // 複数チームにまたがった場合のみ所属列を出し、合算行＋チーム別行を分ける
    const teamW = Math.max(14, 100 - weights.reduce((a, b) => a + b, 0));
    colgroup = `<colgroup><col style="width:${teamW}%">` +
      weights.map((w) => `<col style="width:${w}%">`).join("") + "</colgroup>";
    headCells = `<th>${esc(t("affil"))}</th>` +
      pairs.map(([h]) => `<th>${esc(t(h))}</th>`).join("");
    rows = `<tr><td>${esc(t("total"))}</td>${cells(block.combined)}</tr>` +
      block.splits.map((sp) =>
        `<tr><td>${esc(teamNameJa(sp.team))}</td>${cells(sp.stat)}</tr>`).join("");
  } else {
    // 1チームのみ（または splits なし）: 所属列は出さず、数値列の幅を
    // 重みの比率のまま合計100%に正規化する（端数は最後の列で調整）。
    // 行は合算（＝そのチームの成績）1行だけ。
    const sum = weights.reduce((a, b) => a + b, 0);
    const norm = weights.map((w) => Math.round((w / sum) * 1000) / 10);
    const diff = Math.round((100 - norm.reduce((a, b) => a + b, 0)) * 10) / 10;
    norm[norm.length - 1] = Math.round((norm[norm.length - 1] + diff) * 10) / 10;
    colgroup = "<colgroup>" +
      norm.map((w) => `<col style="width:${w.toFixed(1)}%">`).join("") + "</colgroup>";
    headCells = pairs.map(([h]) => `<th>${esc(t(h))}</th>`).join("");
    rows = `<tr>${cells(block.combined)}</tr>`;
  }
  return `<h3 class="subtbl">${esc(t(captionKey))}</h3>` +
    `<div class="tblwrap"><table class="tbl stat-tbl">${colgroup}` +
    `<thead><tr>${headCells}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function statTable(block, headKeys, keys, label) {
  if (!block) return "";
  const pairs = headKeys.map((h, i) => [h, keys[i]]);
  const basic = keys === HIT_KEYS ? HIT_BASIC : keys === PIT_KEYS ? PIT_BASIC : null;
  const detail = keys === HIT_KEYS ? HIT_DETAIL : keys === PIT_KEYS ? PIT_DETAIL : null;
  const head = `<h2 class="sec">${label}</h2>`;
  if (!basic || !detail) return head + statSubTable(block, pairs, "statBasic");
  const bp = pairs.filter(([, k]) => basic.includes(k));
  const dp = pairs.filter(([, k]) => detail.includes(k));
  return head + statSubTable(block, bp, "statBasic") +
    statSubTable(block, dp, "statDetail");
}

// 成績セクション一式（所属注記＋打撃表＋投球表）。
// ゲーム種別（レギュラー／ポストシーズン／オープン戦）ごとに、
// その種別の成績が付いたチームで注記を判定する。
function statsSection(p, stats, statTeams, season, hitKey, pitKey, withNote) {
  if (!stats || (!stats.hitting && !stats.pitching)) return "";
  let html = "";
  if (withNote) html += statTeamNote(p, season, statTeams);
  html += statTable(stats.hitting, HIT_HEAD_KEYS, HIT_KEYS, esc(t(hitKey, { season })));
  html += statTable(stats.pitching, PIT_HEAD_KEYS, PIT_KEYS, esc(t(pitKey, { season })));
  return html;
}

function logTable(logs, group) {
  if (!logs || !logs.length) return "";
  const last10 = logs.slice(-10).reverse();
  let headKeys, cells;
  if (group === "hitting") {
    headKeys = ["date", "opponent", "result", "atBats", "hits", "homeRuns", "rbi", "baseOnBalls", "strikeOutsBat", "avg"];
    cells = (l) => [l.stat.atBats, l.stat.hits, l.stat.homeRuns, l.stat.rbi,
                    l.stat.baseOnBalls, l.stat.strikeOuts, esc(l.stat.avg)];
  } else {
    headKeys = ["date", "opponent", "result", "inningsPitched", "hitsAllowed", "runsAgainst", "earnedRuns", "baseOnBalls", "strikeOutsPit", "pitches"];
    cells = (l) => [l.stat.inningsPitched, l.stat.hits, l.stat.runs, l.stat.earnedRuns,
                    l.stat.baseOnBalls, l.stat.strikeOuts, l.stat.numberOfPitches];
  }
  const body = last10.map((l) => {
    const vs = `${l.is_home ? "vs" : "@"} ${teamNameJa(l.opponent)}`;
    const res = l.is_win == null ? "" : (l.is_win ? t("winMark") : t("lossMark"));
    return `<tr><td>${esc(l.date)}</td><td>${esc(vs)}</td><td>${esc(res)}</td>` +
      cells(l).map((c) => `<td>${c}</td>`).join("") + "</tr>";
  }).join("");
  const title = group === "hitting" ? t("logHitting") : t("logPitching");
  // 列幅（割合）。日付と対戦相手に広めに取り、残りを数値列に配る
  // （追加作業30。固定レイアウトで器の幅に収める）
  const widths = group === "hitting"
    ? [20, 20, 7, 7, 7, 7.5, 7.5, 7, 7.5, 9.5]
    : [20, 20, 7, 9.5, 7, 7, 7, 7, 7.5, 8];
  const colgroup = `<colgroup>${widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup>`;
  return `<h2 class="sec">${esc(title)}</h2><div class="tblwrap"><table class="tbl log-tbl">${colgroup}` +
    `<thead><tr>${headKeys.map((h) => `<th>${esc(t(h))}</th>`).join("")}</tr></thead>` +
    `<tbody>${body}</tbody></table></div>`;
}

// ===== 推移グラフ（ゲームログから累計系列を計算し、インラインSVGで描く） =====
function ipToOuts(ip) {
  const [w, f] = String(ip).split(".");
  return parseInt(w, 10) * 3 + parseInt(f || "0", 10);
}
// 1点分: {date, value, games}（games はその時点までに所属球団が消化した
// 試合数。dataset の team_games。本人の出場数ではない）。
// opts: {fmt, fmtKind, unit, projection}。projection=true の本数系グラフでは
// 各点に「162試合換算ペース（累計 ÷ その時点の球団消化試合数 × 162）」を持たせ、
// タップで日付・累計・換算値を吹き出し表示する。横軸には日付ラベル
// （最初・最後＋月の変わり目、近すぎるものは間引き）、縦軸には目盛りを出す。
// 見た目は LiveScope の視聴者数推移グラフに合わせる：縦横のグリッド線、
// 線の下のグラデーション面、丸みのある細い線（2px均一）。線が部分的に
// 太く見えた原因は、旧実装の引き伸ばし表示（preserveAspectRatio="none"）で
// 線幅が方向によって変わっていたこと。アスペクト比を保ったまま
// vector-effect="non-scaling-stroke" を併用し、線幅を常に2pxに固定する。
// 点ごとのドットは置かず、マーカーは最終点とタップ位置の指標だけにする。
// ラベル類は SVG 内の text ではなく HTML で重ねる（文字を歪ませないため）。
let _chartSeq = 0;
function chartSVG(points, opts) {
  if (!points || points.length < 2) return null;
  const W = 640, H = 160, PL = 10, PR = 10, PT = 12, PB = 10;
  const gid = `cg${++_chartSeq}`;
  const values = points.map((p) => p.value);
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const x = (i) => PL + (i * (W - PL - PR)) / (points.length - 1);
  const y = (v) => PT + (1 - (v - min) / (max - min)) * (H - PT - PB);
  const fx = (i) => x(i) / W;
  const line = points.map((p, i) =>
    `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)} ${(H - PB).toFixed(1)}` +
    ` L${x(0).toFixed(1)} ${(H - PB).toFixed(1)} Z`;
  const last = points[points.length - 1];
  // 横グリッド（5段）と縦軸ラベル。整数グラフでは目盛り値を丸め、
  // 同じ表示が重なる場合はラベルだけ間引く（線は全段出す）。
  let gridH = "", ylabels = "";
  const seenTick = new Set();
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    const v = min + (max - min) * f;
    const yy = y(v);
    gridH += `<line class="chartGrid" x1="${PL}" y1="${yy.toFixed(1)}" x2="${W - PR}" y2="${yy.toFixed(1)}" vector-effect="non-scaling-stroke"/>`;
    const label = opts.fmt(opts.fmtKind === "int" ? Math.round(v) : v);
    if (!seenTick.has(label)) {
      seenTick.add(label);
      ylabels += `<span class="ylab ytick" style="top:${(yy / H * 100).toFixed(1)}%">${esc(label)}</span>`;
    }
  }
  const hits = points.map((p, i) => {
    const proj = opts.projection && p.games > 0
      ? Math.round((p.value / p.games) * 162) : "";
    return `<circle class="chart-hit" cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="13" fill="rgba(0,0,0,0)" data-date="${esc(p.date)}" data-value="${p.value}" data-games="${p.games}" data-proj="${proj}" data-frac="${(i / (points.length - 1)).toFixed(4)}"/>`;
  }).join("");
  const loc = LOCALES[getLang()];
  const fmtDay = (iso) => new Date(`${iso}T12:00:00`)
    .toLocaleDateString(loc, { month: "numeric", day: "numeric" });
  const fmtMonth = (iso) => new Date(`${iso}T12:00:00`)
    .toLocaleDateString(loc, { month: "short" });
  const cands = [{ i: 0, text: fmtDay(points[0].date), kind: "edge" },
                 { i: points.length - 1, text: fmtDay(last.date), kind: "edge" }];
  let prevMonth = points[0].date.slice(0, 7);
  points.forEach((p, i) => {
    const m = p.date.slice(0, 7);
    if (m !== prevMonth) {
      cands.push({ i, text: fmtMonth(p.date), kind: "month" });
      prevMonth = m;
    }
  });
  cands.sort((a, b) => a.i - b.i);
  const kept = [];
  for (const c of cands) {
    const prev = kept[kept.length - 1];
    if (prev && fx(c.i) - fx(prev.i) < 0.10) {
      // 近すぎる場合は間引く。ただし端の日付ラベルは月のラベルより優先する
      if (c.kind === "edge" && prev.kind === "month") kept[kept.length - 1] = c;
      continue;
    }
    kept.push(c);
  }
  // 縦グリッドは横軸ラベルと同じ位置に出す
  const gridV = kept.map((c) =>
    `<line class="chartGridV" x1="${x(c.i).toFixed(1)}" y1="${PT}" x2="${x(c.i).toFixed(1)}" y2="${H - PB}" vector-effect="non-scaling-stroke"/>`).join("");
  const xlabels = kept.map((c) => {
    const f = fx(c.i);
    const cls = f < 0.05 ? "xlab first" : f > 0.95 ? "xlab last" : "xlab";
    return `<span class="${cls}" style="left:${(f * 100).toFixed(1)}%">${esc(c.text)}</span>`;
  }).join("");
  // 見出しの換算ペースは「シーズン進行中」のときだけ出す。所属球団の
  // シーズン消化試合数（opts.seasonGames）が162に到達したシーズンでは、
  // 予測ではなく実績の累計が正しい表示なので見出しには出さない。
  // 点の吹き出しの換算値（その時点のペース）は従来どおり残す。
  const pace = opts.projection && opts.seasonGames != null
    && opts.seasonGames < 162 && last.games > 0
    ? Math.round((last.value / last.games) * 162) : null;
  const html = `<div class="chart-plot">${ylabels}` +
    `<svg class="chart" viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
    `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" class="chartStopA"/><stop offset="1" class="chartStopB"/>` +
    `</linearGradient></defs>${gridH}${gridV}` +
    `<path d="${area}" fill="url(#${gid})" stroke="none"/>` +
    `<path class="chartLine" d="${line}" vector-effect="non-scaling-stroke"/>` +
    `<line class="chartGuide" x1="0" y1="${PT}" x2="0" y2="${H - PB}" vector-effect="non-scaling-stroke" style="display:none"/>` +
    `<circle class="chartSel" r="4.5" style="display:none"/>` +
    `<circle class="chartLast" cx="${x(points.length - 1).toFixed(1)}" cy="${y(last.value).toFixed(1)}" r="3.5"/>${hits}</svg></div>` +
    `<div class="xaxis">${xlabels}</div>` +
    `<div class="chart-callout" hidden></div>` +
    `<div class="chart-final">${esc(t("finalValue"))}: <b>${esc(opts.fmt(last.value))}${esc(opts.unit || "")}</b></div>`;
  return { html, pace, unit: opts.unit || "", fmtKind: opts.fmtKind };
}
// グラフの点をタップ／クリックしたときの吹き出し表示。
// 吹き出しと一緒に、タップ位置に指標（縦線＋丸マーカー）を出す。
function hideChartUI() {
  document.querySelectorAll(".chart-callout").forEach((o) => { o.hidden = true; });
  document.querySelectorAll(".chartSel, .chartGuide").forEach((o) => { o.style.display = "none"; });
}
function bindCharts(root) {
  root.querySelectorAll(".chart-hit").forEach((c) => {
    c.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const box = c.closest(".chartbox");
      const call = box.querySelector(".chart-callout");
      const key = `${c.dataset.date}:${c.dataset.games}`;
      const wasOpen = !call.hidden && call.dataset.key === key;
      hideChartUI();
      if (wasOpen) return;
      const svg = c.closest("svg");
      if (svg) {
        const sel = svg.querySelector(".chartSel");
        const guide = svg.querySelector(".chartGuide");
        const cx = c.getAttribute("cx");
        if (sel) {
          sel.setAttribute("cx", cx);
          sel.setAttribute("cy", c.getAttribute("cy"));
          sel.style.display = "";
        }
        if (guide) {
          guide.setAttribute("x1", cx);
          guide.setAttribute("x2", cx);
          guide.style.display = "";
        }
      }
      const kind = box.dataset.fmtkind;
      const fmt = kind === "avg" ? (v) => Number(v).toFixed(3).replace(/^0/, "")
        : kind === "era" ? (v) => Number(v).toFixed(2)
        : (v) => `${v}`;
      const unit = box.dataset.unit || "";
      const dateStr = new Date(`${c.dataset.date}T12:00:00`)
        .toLocaleDateString(LOCALES[getLang()],
          { month: "long", day: "numeric", weekday: "short" });
      let text = `${esc(dateStr)}<br>${esc(t("cumLabel"))}: <b>${esc(fmt(c.dataset.value))}${esc(unit)}</b>`;
      if (c.dataset.proj) {
        text += `<br>${esc(t("paceProj"))}: <b>${esc(c.dataset.proj)}${esc(unit)}</b> (${esc(t("atGames", { g: c.dataset.games }))})`;
      }
      call.innerHTML = text;
      call.dataset.key = key;
      const frac = Number(c.dataset.frac || 0);
      call.style.left = `${(frac * 100).toFixed(1)}%`;
      call.style.transform = frac < 0.25 ? "translateX(-8%)"
        : frac > 0.75 ? "translateX(-92%)" : "translateX(-50%)";
      call.hidden = false;
    });
  });
  document.addEventListener("click", hideChartUI);
}
function trendCharts(p, seasonGames) {
  let html = "";
  const head = `<h2 class="sec">${esc(t("trendTitle"))}</h2>`;
  let headUsed = false;
  const addChart = (titleKey, chart) => {
    if (!chart) return;
    if (!headUsed) { headUsed = true; html += head; }
    const pace = chart.pace != null
      ? ` <span class="pace-head">${esc(t("paceLabel"))}: ${chart.pace}${esc(chart.unit)}</span>` : "";
    html += `<h2 class="sec">${esc(t(titleKey))}${pace}</h2>` +
      `<div class="chartbox" data-fmtkind="${chart.fmtKind}" data-unit="${esc(chart.unit)}">${chart.html}</div>`;
  };
  const hl = p.game_logs.hitting || [];
  if (hl.length) {
    let ab = 0, h = 0, hr = 0, rbi = 0, sb = 0, bb = 0, hbp = 0, sf = 0, tb = 0;
    const hrPts = [], hitPts = [], rbiPts = [], sbPts = [], avgPts = [], opsPts = [];
    hl.forEach((l, i) => {
      // 換算ペースの分母は球団の消化試合数（team_games）。無い場合だけ
      // 本人の出場試合数（i+1）にフォールバックする。
      const tg = l.team_games != null ? l.team_games : i + 1;
      ab += l.stat.atBats || 0; h += l.stat.hits || 0; hr += l.stat.homeRuns || 0;
      rbi += l.stat.rbi || 0; sb += l.stat.stolenBases || 0;
      bb += l.stat.baseOnBalls || 0; hbp += l.stat.hitByPitch || 0;
      sf += l.stat.sacFlies || 0; tb += l.stat.totalBases || 0;
      hrPts.push({ date: l.date, value: hr, games: tg });
      hitPts.push({ date: l.date, value: h, games: tg });
      rbiPts.push({ date: l.date, value: rbi, games: tg });
      sbPts.push({ date: l.date, value: sb, games: tg });
      if (ab > 0) {
        avgPts.push({ date: l.date, value: h / ab, games: tg });
        // OPS は構成要素の累計から計算する（単純平均はしない）:
        // OBP=(H+BB+HBP)/(AB+BB+HBP+SF)、SLG=TB/AB
        const obp = (h + bb + hbp) / (ab + bb + hbp + sf);
        opsPts.push({ date: l.date, value: obp + tb / ab, games: tg });
      }
    });
    addChart("trendHR", chartSVG(hrPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitHR"), projection: true, seasonGames }));
    addChart("trendH", chartSVG(hitPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitH"), projection: true, seasonGames }));
    addChart("trendRBI", chartSVG(rbiPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitRBI"), projection: true, seasonGames }));
    addChart("trendSB", chartSVG(sbPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitSB"), projection: true, seasonGames }));
    addChart("trendAVG", chartSVG(avgPts,
      { fmt: (v) => v.toFixed(3).replace(/^0/, ""), fmtKind: "avg", unit: "", projection: false }));
    addChart("trendOPS", chartSVG(opsPts,
      { fmt: (v) => v.toFixed(3).replace(/^0/, ""), fmtKind: "avg", unit: "", projection: false }));
  }
  const pl = p.game_logs.pitching || [];
  if (pl.length) {
    let outs = 0, er = 0, k = 0, w = 0, ha = 0, bb = 0;
    const eraPts = [], kPts = [], winPts = [], whipPts = [];
    pl.forEach((l, i) => {
      const tg = l.team_games != null ? l.team_games : i + 1;
      outs += ipToOuts(l.stat.inningsPitched || "0.0");
      er += l.stat.earnedRuns || 0; k += l.stat.strikeOuts || 0;
      w += l.stat.wins || 0; ha += l.stat.hits || 0; bb += l.stat.baseOnBalls || 0;
      if (outs > 0) {
        eraPts.push({ date: l.date, value: (er * 27) / outs, games: tg });
        // WHIP は構成要素の累計から: (被安打+与四球)/投球回
        whipPts.push({ date: l.date, value: ((ha + bb) * 3) / outs, games: tg });
      }
      kPts.push({ date: l.date, value: k, games: tg });
      winPts.push({ date: l.date, value: w, games: tg });
    });
    addChart("trendW", chartSVG(winPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitW"), projection: true, seasonGames }));
    addChart("trendK", chartSVG(kPts,
      { fmt: (v) => `${v}`, fmtKind: "int", unit: t("unitK"), projection: true, seasonGames }));
    addChart("trendERA", chartSVG(eraPts,
      { fmt: (v) => v.toFixed(2), fmtKind: "era", unit: "", projection: false }));
    addChart("trendWHIP", chartSVG(whipPts,
      { fmt: (v) => v.toFixed(2), fmtKind: "era", unit: "", projection: false }));
  }
  return html;
}

// 過去シーズンの表示（表のみ。推移グラフは今シーズン分だけに出す）。
// history のエントリは dataset の選手オブジェクトと同じ形
// （*_stats / *_stat_teams）で持つので、描画は statsSection を再利用する。
// オープン戦は過去分では常時出す（今シーズン表示の「レギュラー成績が
// 付くまでだけ」という出し分けは、完了した過去シーズンには適用しない）。
function pastSeasonHTML(p, hist, year) {
  const byPlayer = hist && hist.players ? hist.players[p.id] : null;
  const entry = byPlayer ? byPlayer[year] : null;
  if (!entry) {
    return `<p class="note">${esc(t("noStatsNote", { season: year }))}</p>`;
  }
  let html = statTeamNote(p, year, entry.season_stat_teams);
  html += statsSection(p, entry.season_stats, entry.season_stat_teams, year,
                       "regularHitting", "regularPitching", false);
  html += statsSection(p, entry.postseason_stats, entry.postseason_stat_teams, year,
                       "postseasonHitting", "postseasonPitching", true);
  html += statsSection(p, entry.spring_stats, entry.spring_stat_teams, year,
                       "springHitting", "springPitching", true);
  if (!html) {
    html = `<p class="note">${esc(t("noStatsNote", { season: year }))}</p>`;
  }
  return html;
}

// この選手の現所属チームの次の試合（オープン戦）
function nextGameBlock(ds, p) {
  const up = ds.upcoming_games;
  if (!up || !up.games || !up.games.length || !p.current_team) return "";
  const today = todayJST();
  const g = up.games.find((x) => x.start_jst.slice(0, 10) >= today &&
    x.jp_teams.some((jt) => jt.team.id === p.current_team.id));
  if (!g) return "";
  return `<h2 class="sec">${esc(t("nextGame"))}</h2>${gameRowHTML(g)}`;
}

async function main() {
  const ds = await loadDataset();
  const id = Number(new URLSearchParams(location.search).get("id"));
  const p = ds.players.find((x) => x.id === id);
  const root = document.getElementById("detail");
  if (!p) {
    root.innerHTML = `<p class="note">${esc(t("notFound"))} <a href="index.html">${esc(t("backTop"))}</a></p>`;
    return;
  }
  document.title = `${playerName(p)} | MLBScopeJAPAN`;
  const handVal = (v) => v === "L" ? t("handL") : v === "S" ? t("handS") : t("handR");
  const hand = [
    p.bat ? `${t("bat")}:${handVal(p.bat)}` : "",
    p.throw ? `${t("throwHand")}:${handVal(p.throw)}` : "",
  ].filter(Boolean).join(" / ");
  let html = `
    <div style="position:relative">
      <h1 class="page">${esc(playerName(p))} <span class="sub">${esc(playerSubName(p))}</span></h1>
      <div class="kv">
        <span><span class="k">${esc(t("currentTeam"))}</span> ${esc(teamNameJa(p.current_team))}（${esc(p.current_team ? p.current_team.name_en : "")}）</span>
        <span><span class="k">${esc(t("position"))}</span> ${esc(p.position || "―")}</span>
        ${hand ? `<span><span class="k">${esc(t("bat"))}/${esc(t("throwHand"))}</span> ${esc(hand)}</span>` : ""}
        ${p.debut ? `<span><span class="k">${esc(t("debut"))}</span> ${esc(p.debut)}</span>` : ""}
      </div>
    </div>`;
  // シーズン切替セレクト。今シーズンは従来どおり（表＋グラフ＋直近
  // 10試合）で、過去シーズンは history_seasons にある年だけ選べる。
  // 過去分は、初めて選ばれたときにだけ history.json を読み込む。
  const pastSeasons = (p.history_seasons || []).slice().sort((a, b) => b - a);
  html += `<div class="season-sel"><label>${esc(t("seasonSelect"))}` +
    `<select id="season-sel">` +
    `<option value="${ds.season}">${esc(t("seasonOption", { season: ds.season }))}</option>` +
    pastSeasons.map((y) =>
      `<option value="${y}">${esc(t("seasonOption", { season: y }))}</option>`).join("") +
    `</select></label></div>`;
  html += `<div id="season-current">`;
  // 成績所属の注記は、名前・現在所属の直下と、シーズン成績表の直前の両方に置く
  html += statTeamNote(p, ds.season);
  html += nextGameBlock(ds, p);
  if (!p.has_mlb_stats) {
    html += `<p class="note">${esc(t("noStatsNote", { season: ds.season }))}</p>`;
  }
  html += statTeamNote(p, ds.season);
  // レギュラーシーズン成績（見出しで種別を明示する）
  html += statsSection(p, p.season_stats, p.season_stat_teams, ds.season,
                       "regularHitting", "regularPitching", false);
  // ポストシーズン成績（ある選手だけ、別セクションで分けて出す）
  html += statsSection(p, p.postseason_stats, p.postseason_stat_teams, ds.season,
                       "postseasonHitting", "postseasonPitching", true);
  // オープン戦成績は「今季のレギュラーシーズン成績がまだ無い間だけ」出す。
  // レギュラー成績が付き始めたら自動で出なくなる（データは dataset に残る）。
  if (!p.has_mlb_stats) {
    html += statsSection(p, p.spring_stats, p.spring_stat_teams, ds.season,
                         "springHitting", "springPitching", true);
  }
  html += logTable(p.game_logs.hitting, "hitting");
  html += logTable(p.game_logs.pitching, "pitching");
  // 見出しの換算ペース表示判定に使う「所属球団のシーズン消化試合数」。
  // 順位表の勝敗合計（その球団が今季消化した試合数）から取る。成績が
  // 付いた球団のうち最大のものを使う（シーズン完了なら162）。
  const teamTotals = new Map();
  (ds.standings || []).forEach((rec) => (rec.teams || []).forEach((tm) => {
    if (tm.wins != null && tm.losses != null)
      teamTotals.set(tm.id, tm.wins + tm.losses);
  }));
  const statTeamIds = (p.season_stat_teams || []).map((tm) => tm.id);
  if (!statTeamIds.length && p.current_team) statTeamIds.push(p.current_team.id);
  const seasonGames = statTeamIds.length
    ? Math.max(...statTeamIds.map((id) => teamTotals.get(id) ?? null)
        .filter((v) => v != null), -1)
    : null;
  html += trendCharts(p, seasonGames >= 0 ? seasonGames : null);
  html += `</div><div id="season-past" style="display:none"></div>`;
  html += statTable(p.career.hitting, HIT_HEAD_KEYS, HIT_KEYS, esc(t("careerHitting")));
  html += statTable(p.career.pitching, PIT_HEAD_KEYS, PIT_KEYS, esc(t("careerPitching")));
  root.innerHTML = html;
  bindCharts(root);
  // シーズン切替: 過去シーズンを選んだときに初めて history を読み込み、
  // その年の成績表（表のみ）に入れ替える。今シーズンに戻せば元の表示。
  const sel = document.getElementById("season-sel");
  if (sel) {
    sel.addEventListener("change", async () => {
      const cur = document.getElementById("season-current");
      const past = document.getElementById("season-past");
      const y = Number(sel.value);
      if (y === Number(ds.season)) {
        past.style.display = "none";
        cur.style.display = "";
        return;
      }
      try {
        const hist = await loadHistory();
        past.innerHTML = pastSeasonHTML(p, hist, y);
      } catch (e) {
        past.innerHTML = `<p class="note">${esc(t("loadError"))}</p>`;
      }
      cur.style.display = "none";
      past.style.display = "";
    });
  }
}
main().catch((e) => {
  document.getElementById("detail").innerHTML = `<p class="note">${esc(e.message)}</p>`;
});
