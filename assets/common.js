// MLBScopeJAPAN 共通スクリプト
// dataset.json の読み込み、共通の整形ヘルパー。
"use strict";

let _dataset = null;
let _datasetJsPromise = null;
// 予備データ（data/dataset.js、約1.4MB）の動的読み込み。
// 本番（https）では dataset.json の fetch が成功するので、こちらは
// 呼ばれず dataset.js は一切ダウンロードされない。file:// で開いた
// 場合（ZIPを解凍して直接開くプレビュー）だけ fetch が失敗し、
// そのときに初めて dataset.js を読み込んで window.MLB_DATASET を使う。
function loadDatasetJs() {
  if (typeof window !== "undefined" && window.MLB_DATASET) {
    return Promise.resolve(window.MLB_DATASET);
  }
  if (_datasetJsPromise) return _datasetJsPromise;
  _datasetJsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "data/dataset.js";
    s.onload = () => {
      if (window.MLB_DATASET) resolve(window.MLB_DATASET);
      else reject(new Error("dataset.js にデータが含まれていません"));
    };
    s.onerror = () => reject(new Error("dataset.js の読み込みに失敗しました"));
    document.head.appendChild(s);
  });
  return _datasetJsPromise;
}
async function loadDataset() {
  if (_dataset) return _dataset;
  // 通常は fetch で dataset.json を読む。file:// で開いた場合（ZIPを
  // 解凍して直接開く等）は fetch が使えないので、そのときだけ
  // data/dataset.js を動的に読み込んで予備データとして使う。
  try {
    const res = await fetch("data/dataset.json");
    if (!res.ok) throw new Error("dataset.json の読み込みに失敗しました");
    _dataset = await res.json();
  } catch (e) {
    _dataset = await loadDatasetJs();
  }
  return _dataset;
}

// 過去シーズンのアーカイブ（data/history.json）は、選手ページで過去の
// シーズンが初めて選ばれたときだけ読み込む（初期表示では一切リクエスト
// しない）。dataset と同じく、fetch が使えない file:// プレビューでは
// data/history.js（window.MLB_HISTORY）を予備として動的に読み込む。
let _history = null;
let _historyJsPromise = null;
function loadHistoryJs() {
  if (typeof window !== "undefined" && window.MLB_HISTORY) {
    return Promise.resolve(window.MLB_HISTORY);
  }
  if (_historyJsPromise) return _historyJsPromise;
  _historyJsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "data/history.js";
    s.onload = () => {
      if (window.MLB_HISTORY) resolve(window.MLB_HISTORY);
      else reject(new Error("history.js にデータが含まれていません"));
    };
    s.onerror = () => reject(new Error("history.js の読み込みに失敗しました"));
    document.head.appendChild(s);
  });
  return _historyJsPromise;
}
async function loadHistory() {
  if (_history) return _history;
  try {
    const res = await fetch("data/history.json");
    if (!res.ok) throw new Error("history.json の読み込みに失敗しました");
    _history = await res.json();
  } catch (e) {
    _history = await loadHistoryJs();
  }
  return _history;
}

// 整形ヘルパー
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
// 選手名: 日本語では漢字を主・ローマ字を副、それ以外ではローマ字を主・漢字を副にする
function playerName(p) {
  if (!p) return "";
  return getLang() === "ja" ? (p.name_ja || p.name_en) : (p.name_en || p.name_ja);
}
function playerSubName(p) {
  if (!p) return "";
  return getLang() === "ja" ? (p.name_en || "") : (p.name_ja || "");
}
// チーム名: 日本語では日本語表記、それ以外では英語表記
function teamNameJa(team) {
  if (!team) return "―";
  return getLang() === "ja" ? (team.name_ja || team.name_en) : (team.name_en || team.name_ja);
}
function fmtDateJST(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(LOCALES[getLang()], { timeZone: "Asia/Tokyo" });
}
// 試合開始時刻（dataset内のJST ISO文字列）を「2月20日(土) 3:05」形式にする
function fmtGameJST(iso, tbd) {
  if (!iso) return "";
  const loc = LOCALES[getLang()];
  const d = new Date(iso);
  const date = d.toLocaleDateString(loc, {
    timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short",
  });
  if (tbd) return `${date}${t("timeTbd")}`;
  const time = d.toLocaleTimeString(loc, {
    timeZone: "Asia/Tokyo", hour: "numeric", minute: "2-digit",
  });
  return `${date} ${time}`;
}
// upcoming_games の1試合分のHTML（トップ・選手詳細で共用）
// 選手名は各選手の詳細ページへリンクする。球場名は通常のテキスト表示
// （Googleマップリンクは付けない。ユーザー決定で撤回）。
function gameRowHTML(g) {
  const match = `${esc(teamNameJa(g.away))} @ ${esc(teamNameJa(g.home))}`;
  const who = g.jp_teams.map((jt) => {
    const names = jt.players.map((pl) =>
      `<a class="plname" href="player.html?id=${pl.id}">${esc(playerName(pl))}</a>`).join(t("listJoin"));
    return `<b>${esc(teamNameJa(jt.team))}</b>${esc(t("colon"))}${names}`;
  }).join(" ／ ");
  let venue = "";
  if (g.venue) {
    venue = `<div class="who">${esc(t("venueLabel"))}${esc(g.venue)}</div>`;
  }
  return `<div class="game-row"><div class="when">${esc(fmtGameJST(g.start_jst, g.start_tbd))}${esc(t("jstSuffix"))}</div>` +
    `<div class="match">${match}</div><div class="who">${who}</div>${venue}</div>`;
}
// JSTの「今日」の日付文字列（YYYY-MM-DD）
function todayJST() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
}
// 成績の所属チームと現在の所属が食い違う選手向けの注記。
// 「どの選手の話か分からない」とならないよう、その選手の表示に付ける。
// 全文は選手ページ（詳細ヘッダー直下・成績表の直前）のみ。表やカードの中には
// 長文を入れず、短いサブライン（現在所属のみ／成績所属＋現所属）で示す。
function statTeamNoteText(p, season, statTeams) {
  const teams = statTeams || p.season_stat_teams;
  if (!p.current_team || !teams || !teams.length) return "";
  const differs = teams.some((tm) => tm.id !== p.current_team.id);
  if (!differs) return "";
  const names = teams.map((tm) => teamNameJa(tm)).join(t("listJoin"));
  return t("statTeamNote", { season, teams: names, current: teamNameJa(p.current_team) });
}
function statTeamNote(p, season, statTeams) {
  const text = statTeamNoteText(p, season, statTeams);
  return text ? `<p class="note">${esc(text)}</p>` : "";
}
// 成績所属と現在所属が食い違うか（データ駆動の判定。対象はこの条件のみ）
function statTeamDiffers(p, statTeams) {
  const teams = statTeams || p.season_stat_teams;
  if (!p.current_team || !teams || !teams.length) return false;
  return teams.some((tm) => tm.id !== p.current_team.id);
}
// ランキング表の名前セルの下に付ける短い現在所属サブライン。
// 表のセル内に長文の注記は入れない（表が崩れるため）。全文は選手ページに置く。
function currentTeamSubline(p) {
  if (!statTeamDiffers(p)) return "";
  return `<div class="nowsub">${esc(t("nowTeam", { current: teamNameJa(p.current_team) }))}</div>`;
}
// 選手カード内に付ける短い1行（成績所属／現所属）。ここにも長文は入れない。
function cardTeamLine(p, season) {
  if (!statTeamDiffers(p)) return "";
  const names = p.season_stat_teams.map((tm) => teamNameJa(tm)).join(t("listJoin"));
  const text = t("cardTeams", { season, teams: names, current: teamNameJa(p.current_team) });
  return `<div class="teamsub">${esc(text)}</div>`;
}

// ===== 多言語まわり（i18n.js の辞書を使う） =====
// ヘッダーに言語セレクトを差し込み、data-i18n 属性の静的文言を差し替える。
// 言語変更時は localStorage に保存して再読込する（URL・クエリはそのまま維持される）。
function setupI18n() {
  document.documentElement.lang = getLang();
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const v = t(el.dataset.i18n);
    if (v && v !== el.dataset.i18n) el.textContent = v;
  });
  const tk = document.body && document.body.dataset.titleKey;
  if (tk) {
    const v = t(tk);
    if (v && v !== tk) document.title = v;
  }
  const header = document.querySelector("header.site .inner");
  if (header && !document.getElementById("langsel")) {
    const wrap = document.createElement("label");
    wrap.className = "langsel";
    const sel = document.createElement("select");
    sel.id = "langsel";
    sel.setAttribute("aria-label", "Language");
    for (const [code, label] of LANGS) {
      const o = document.createElement("option");
      o.value = code;
      o.textContent = label;
      if (code === getLang()) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener("change", () => {
      setLang(sel.value);
      location.reload();
    });
    wrap.appendChild(sel);
    header.appendChild(wrap);
  }
  // 利用規約・プライバシーは本文が日本語のみのため、他言語のときだけ冒頭に注記を出す
  const ln = document.getElementById("legal-note");
  if (ln) {
    if (getLang() === "ja") ln.style.display = "none";
    else ln.textContent = t("legalNote");
  }
}
setupI18n();
