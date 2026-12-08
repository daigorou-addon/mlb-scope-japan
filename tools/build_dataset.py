#!/usr/bin/env python3
"""MLBScopeJAPAN データセット生成スクリプト。

MLB公式 Stats API（無料・キー不要）から日本生まれ選手のデータを集め、
web/data/dataset.json を作る。数字はすべてAPIの返した値をそのまま使う。

重要：選手の「現在の所属チーム（currentTeam）」と「シーズン成績が付いた
チーム（stats の splits）」は別物として保持する。シーズン後に移籍した選手
（例：西田陸浮は2026年はホワイトソックスで出場、現在はロッキーズ所属）の
成績を現在所属の成績と誤表示しないため。

成績はゲーム種別でも分ける：season_stats はレギュラーシーズン（APIの
デフォルト）、postseason_stats はポストシーズン（gameType=P）、
spring_stats はオープン戦（gameType=S）。混ぜて合算することはしない。

使い方: python3 tools/build_dataset.py [season=2026]
       python3 tools/build_dataset.py history [season=2026]
         … 過去シーズンのアーカイブ（web/data/history.json / history.js）を
           作り、dataset.json の各選手に history_seasons（参照できる過去
           シーズンの一覧）を書き込む。通常ビルドの後に実行すること。
"""
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "https://statsapi.mlb.com/api/v1"
JST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent.parent
# 出力先: 通常は web/data。GitHub Actions（リポジトリ配置）では環境変数
# MLB_OUT_DIR でリポジトリ直下の data/ に切り替える。辞書の読み込み先
# （ROOT/data）はどちらの配置でも同じ。
OUT_DIR = (Path(os.environ["MLB_OUT_DIR"]) if os.environ.get("MLB_OUT_DIR")
           else ROOT / "web" / "data")

# 成績表のフルライン（標準の1行分）を抜く。並びは選手ページの表の列順。
# 打撃: G/PA/AB/R/H/2B/3B/HR/RBI/SB/CS/BB/HBP/SO/GIDP/SH/SF/AVG/OBP/SLG/OPS
# （totalBases は従来互換のため末尾に保持）
HIT_KEYS = ["gamesPlayed", "plateAppearances", "atBats", "runs", "hits", "doubles",
            "triples", "homeRuns", "rbi", "stolenBases", "caughtStealing",
            "baseOnBalls", "hitByPitch", "strikeOuts", "groundIntoDoublePlay",
            "sacBunts", "sacFlies", "avg", "obp", "slg", "ops", "totalBases"]
# 投球: G/GS/CG/SHO/W/L/SV/HLD/勝率/IP/H/被HR/SO/BB/与死球/R/ER/ERA/WHIP
PIT_KEYS = ["gamesPlayed", "gamesStarted", "completeGames", "shutouts", "wins",
            "losses", "saves", "holds", "winPercentage", "inningsPitched", "hits",
            "homeRuns", "strikeOuts", "baseOnBalls", "hitBatsmen", "runs",
            "earnedRuns", "era", "whip"]
LOG_HIT_KEYS = ["atBats", "runs", "hits", "doubles", "triples", "homeRuns", "rbi",
                "baseOnBalls", "hitByPitch", "sacFlies", "totalBases",
                "strikeOuts", "stolenBases", "avg", "ops"]
LOG_PIT_KEYS = ["inningsPitched", "hits", "runs", "earnedRuns", "baseOnBalls",
                "strikeOuts", "homeRuns", "wins", "losses", "saves", "era",
                "numberOfPitches"]

def stat_teams_of(stats_dict):
    """成績ブロック群（打撃／投球）から、成績が付いたチームの一覧を作る。"""
    teams = []
    for block in stats_dict.values():
        for s in block["splits"]:
            if s["team"] and s["team"]["id"] not in [t["id"] for t in teams]:
                teams.append(s["team"])
    return teams


# 主要タイトル・表彰の定義（選手ページの「主要タイトル・表彰」欄用）。
# /people/{id}/awards の全履歴から、ここに挙げた award id だけを拾う。
# 週間・月間MVP（ALPOW 等）や Baseball America 系（BAMLART 等）、球団内の
# 表彰（TEXPOY 等）は「主要タイトル」ではないので含めない。並びは
# 同一シーズン内での表示順（権威の高いものから）。キーは画面側の
# i18n 辞書（award_<key>）と対応する。英語表示は API の正式名
# （name_en）をそのまま使う。
# サイヤング賞・ゴールドグラブ・カムバック賞・最優秀リリーフ賞は
# 現対象19人では受賞実績がまだ無いが、将来の受賞に備えて定義に含める。
MAJOR_AWARDS = [
    ("mvp",      ["ALMVP", "NLMVP"]),
    ("cy",       ["ALCY", "NLCY", "MLBCY"]),
    ("roy",      ["ALROY", "NLROY", "MLBROY"]),
    ("pcpoy",    ["MLBPCPOY"]),
    ("pcop",     ["MLBPCALOP", "MLBPCNLOP"]),
    ("haa",      ["ALHAA", "NLHAA"]),
    ("dh",       ["DHOY"]),
    ("ss",       ["ALSS", "NLSS"]),
    ("gg",       ["ALGG", "NLGG", "MLGG"]),
    ("as",       ["ALAS", "NLAS"]),
    ("allmlb1",  ["MLBAFIRST"]),
    ("allmlb2",  ["MLBSECOND"]),
    ("comeback", ["ALCPOY", "NLCPOY"]),
    ("reliever", ["ALREL", "NLREL"]),
    ("lcsmvp",   ["ALCSMVP", "NLCSMVP"]),
    ("wsmvp",    ["WSMVP"]),
    ("baberuth", ["BABERUTH"]),
    ("wschamp",  ["WSCHAMP"]),
    ("wbcmvp",   ["WBCMVP"]),
    ("wbcbest9", ["WBCTT"]),
]
AWARD_KEY_BY_ID = {aid: key for key, ids in MAJOR_AWARDS for aid in ids}
AWARD_ORDER = {key: i for i, (key, _ids) in enumerate(MAJOR_AWARDS)}

# 記録タイトル（リーグ1位）の定義。MLBにはNPB式の公式タイトル表彰が
# 無く awards には入らないため、シーズン別のリーグリーダーボード
# （/stats/leaders）から「その年にリーグ1位だった部門」を判定して
# awards に混ぜる。率部門（打率・防御率）は、リーダーボード側が規定
# 打席・規定投球回に到達した選手だけを並べる（実データで未到達者の
# 除外を確認済み）ので、その資格判定をそのまま使う。同点1位（タイ）
# も rank=1 として返るのでタイトルに数える。キーは画面側の i18n
# 辞書（award_<key>）と対応。英語表示の name_en は API の正式名では
# なく「AL Home Run King」のような組み立て表記にし、データには
# rec=True の印を付けて表彰と区別できるようにする。
RECORD_TITLES = [
    # (key, API の leaderCategory, グループ, 英語名の部品)
    ("avg",  "battingAverage",   "hitting",  "Batting Champion"),
    ("hr",   "homeRuns",         "hitting",  "Home Run King"),
    ("rbi",  "runsBattedIn",     "hitting",  "RBI Leader"),
    ("hits", "hits",             "hitting",  "Hits Leader"),
    ("sb",   "stolenBases",      "hitting",  "Stolen Base Leader"),
    ("era",  "earnedRunAverage", "pitching", "ERA Leader"),
    ("wins", "wins",             "pitching", "Wins Leader"),
    ("so",   "strikeOuts",       "pitching", "Strikeout Leader"),
    ("sv",   "saves",            "pitching", "Saves Leader"),
]
RECORD_KEY_BY_CAT = {cat.lower(): key for key, cat, _g, _e in RECORD_TITLES}
RECORD_EN = {key: en for key, _c, _g, en in RECORD_TITLES}
LEAGUE_ABBR = {103: "AL", 104: "NL"}

# 同一シーズン内での表示順。表彰（MAJOR_AWARDS の定義順）の新人王の
# 次に記録タイトルを挟む。三冠王は記録タイトルの先頭に置く。
RECORD_ORDER_KEYS = ["triplecrown"] + [k for k, _c, _g, _e in RECORD_TITLES]
TITLE_ORDER = {}
_i = 0
for _key, _ids in MAJOR_AWARDS:
    if _key == "pcpoy":
        for _rk in RECORD_ORDER_KEYS:
            TITLE_ORDER[_rk] = _i
            _i += 1
    TITLE_ORDER[_key] = _i
    _i += 1


def fetch_player_awards(pid, teams_dict):
    """選手の受賞履歴から主要タイトルだけを抜いて時系列で返す。

    戻り値: [{"key", "season", "name_en", "team"}]（season 昇順、
    同一シーズン内は TITLE_ORDER の定義順）。同一タイトル・同一
    シーズン・同一チームの重複（例：WBCベストナインに投手・DHの
    両方で選出された大谷の2023年分が2件返る）は1件にまとめる。
    チームは awards の team（id と teamName のみで name が無い）を
    辞書で引き直して通常の team_ref 形にする。日本代表（WBC）は
    辞書に無いので API の表記を使い、日本語名だけ「日本代表」にする。
    """
    data = get(f"/people/{pid}/awards")
    seen = set()
    out = []
    for a in data.get("awards", []):
        key = AWARD_KEY_BY_ID.get(a.get("id"))
        if not key:
            continue
        season = a.get("season")
        team_obj = a.get("team") or {}
        tid = team_obj.get("id")
        dedup = (key, season, tid)
        if dedup in seen:
            continue
        seen.add(dedup)
        if tid is not None and str(tid) in teams_dict:
            team = {"id": tid,
                    "name_en": teams_dict[str(tid)]["name_en"],
                    "name_ja": teams_dict[str(tid)]["name_ja"]}
        elif team_obj:
            name_en = team_obj.get("teamName") or team_obj.get("name") or ""
            team = {"id": tid, "name_en": name_en,
                    "name_ja": "日本代表" if name_en == "Japan" else name_en}
        else:
            team = None
        out.append({"key": key, "season": season,
                    "name_en": a.get("name"), "team": team})
    out.sort(key=lambda x: (x["season"] or "", TITLE_ORDER[x["key"]]))
    return out


def fetch_record_titles(player_ids, first_season, last_season, teams_dict):
    """各選手がリーグ1位になった部門（記録タイトル）を全シーズン分返す。

    戻り値: {pid: [{"key", "season", "name_en", "team", "rec"}]}。
    シーズン×リーグ×打撃/投球の4リクエストで9部門をまとめて取り、
    rank=1 の選手だけを拾う（limit=10 は同点1位を取りこぼさないため）。
    打率・本塁打・打点の3部門を同じ年に同じリーグで取った場合は
    「三冠王」も追加する。
    """
    by_player = {}
    seen = set()
    cats_by_group = {}
    for _key, cat, group, _en in RECORD_TITLES:
        cats_by_group.setdefault(group, []).append(cat)
    for season in range(first_season, last_season + 1):
        for league_id in (103, 104):
            for group, cats in cats_by_group.items():
                data = get(f"/stats/leaders?leaderCategories={','.join(cats)}"
                           f"&season={season}&leagueId={league_id}"
                           f"&statGroup={group}&limit=10")
                for board in data.get("leagueLeaders", []):
                    key = RECORD_KEY_BY_CAT.get(
                        (board.get("leaderCategory") or "").lower())
                    if not key:
                        continue
                    for leader in board.get("leaders", []):
                        pid = (leader.get("person") or {}).get("id")
                        if leader.get("rank") != 1 or pid not in player_ids:
                            continue
                        dedup = (pid, season, key)
                        if dedup in seen:
                            continue
                        seen.add(dedup)
                        by_player.setdefault(pid, []).append({
                            "key": key, "season": str(season),
                            "name_en": f"{LEAGUE_ABBR[league_id]} "
                                       f"{RECORD_EN[key]}",
                            "team": team_ref(leader.get("team"), teams_dict),
                            "rec": True,
                            "_league": league_id,
                        })
                time.sleep(0.1)
    # 三冠王（打率・本塁打・打点の3部門を同じ年・同じリーグで1位）
    for pid, entries in by_player.items():
        by_season_league = {}
        for e in entries:
            by_season_league.setdefault((e["season"], e["_league"]),
                                        []).append(e)
        for (season, league_id), es in by_season_league.items():
            if {"avg", "hr", "rbi"} <= {e["key"] for e in es}:
                team = next((e["team"] for e in es if e["key"] == "avg"),
                            es[0]["team"])
                entries.append({
                    "key": "triplecrown", "season": season,
                    "name_en": f"{LEAGUE_ABBR[league_id]} Triple Crown",
                    "team": team, "rec": True, "_league": league_id,
                })
    for entries in by_player.values():
        for e in entries:
            del e["_league"]
    return by_player


def merge_titles(awards, records):
    """表彰と記録タイトルを時系列（同一シーズンは TITLE_ORDER 順）に混ぜる。"""
    out = awards + records
    out.sort(key=lambda x: (x["season"] or "", TITLE_ORDER[x["key"]]))
    return out


LEAGUE_JA = {103: "アメリカンリーグ", 104: "ナショナルリーグ"}
DIVISION_JA = {200: "西地区", 201: "東地区", 202: "中地区",
               203: "西地区", 204: "東地区", 205: "中地区"}


def get(path):
    req = urllib.request.Request(BASE + path,
                                 headers={"User-Agent": "MLBScopeJAPAN-build"})
    # APIが数分単位で応答を止めることがある（SumoScope の自動化でも
    # 実測）。間隔を広げながら粘り、最終試行だけ例外を上げる。
    for attempt, wait in enumerate((2, 5, 10, 20, 40)):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception:
            if attempt == 4:
                raise
            time.sleep(wait)


def pick(stat, keys):
    return {k: stat.get(k) for k in keys}


def team_ref(team_obj, teams_dict):
    """APIのteamオブジェクトを {id, name_en, name_ja} に整える。"""
    if not team_obj:
        return None
    tid = str(team_obj["id"])
    return {"id": team_obj["id"], "name_en": team_obj["name"],
            "name_ja": teams_dict.get(tid, {}).get("name_ja", team_obj["name"])}


def fetch_stats_block(pid, stat_type, group, season, teams_dict, game_type=None):
    """season / career / gameLog の1ブロックを取得して整形する。

    game_type（R=レギュラー／P=ポストシーズン／S=オープン戦）を渡すと
    その種類だけの成績になる。season で game_type を付けない場合は
    API のデフォルトでレギュラーシーズンのみが返る。
    """
    keys = HIT_KEYS if group == "hitting" else PIT_KEYS
    if stat_type == "gameLog":
        keys = LOG_HIT_KEYS if group == "hitting" else LOG_PIT_KEYS
    data = get(f"/people/{pid}/stats?stats={stat_type}&group={group}"
               + (f"&season={season}" if stat_type != "career" else "")
               + (f"&gameType={game_type}" if game_type else ""))
    if not data.get("stats"):
        return None
    splits = data["stats"][0].get("splits", [])
    if not splits:
        return None
    if stat_type == "gameLog":
        logs = []
        for s in splits:
            logs.append({
                "date": s.get("date"),
                "team": team_ref(s.get("team"), teams_dict),
                "opponent": team_ref(s.get("opponent"), teams_dict),
                "is_home": s.get("isHome"),
                "is_win": s.get("isWin"),
                "stat": pick(s["stat"], keys),
            })
        logs.sort(key=lambda x: x["date"] or "")
        return logs
    # season / career: splits は「チーム別」。複数チームの場合は team 無しの
    # 合算splitが追加で返る。合算を combined、チーム別を splits に分けて保持。
    combined = None
    per_team = []
    for s in splits:
        entry = {"team": team_ref(s.get("team"), teams_dict),
                 "stat": pick(s["stat"], keys)}
        if s.get("team"):
            per_team.append(entry)
        else:
            combined = entry["stat"]
    if combined is None and len(per_team) == 1:
        combined = per_team[0]["stat"]
    return {"combined": combined, "splits": per_team}


def fetch_spring_games(players, teams_dict, spring_season):
    """翌春のオープン戦（gameTypes=S）から、日本人選手の現所属チームが
    関わる試合を抜いて JST 開始時刻つきで返す。APIに日程がまだ無い
    年は None を返す（画面側はセクションごと出さない）。"""
    team_players = {}
    for p in players:
        ct = p["current_team"]
        if ct:
            team_players.setdefault(ct["id"], []).append(
                {"id": p["id"], "name_ja": p["name_ja"],
                 "name_en": p["name_en"]})
    if not team_players:
        return None
    data = get(f"/schedule?sportId=1&gameTypes=S"
               f"&startDate={spring_season}-02-01&endDate={spring_season}-03-31"
               f"&hydrate=probablePitcher")
    games = []
    for day in data.get("dates", []):
        for g in day.get("games", []):
            sides = {}
            jp_teams = []
            for side in ("away", "home"):
                t = g["teams"][side]["team"]
                sides[side] = team_ref(t, teams_dict)
                if t["id"] in team_players:
                    jp_teams.append({
                        "team": sides[side],
                        "is_home": side == "home",
                        "players": team_players[t["id"]],
                    })
            if not jp_teams:
                continue
            utc = datetime.fromisoformat(
                g["gameDate"].replace("Z", "+00:00"))
            jst = utc.astimezone(JST)
            prob = {}
            for side in ("away", "home"):
                pp = g["teams"][side].get("probablePitcher") or {}
                prob[side] = pp.get("fullName")
            games.append({
                "game_pk": g["gamePk"],
                "start_jst": jst.isoformat(timespec="minutes"),
                "start_tbd": bool((g.get("status") or {})
                                   .get("startTimeTBD")),
                "away": sides["away"],
                "home": sides["home"],
                "venue": (g.get("venue") or {}).get("name"),
                "venue_id": (g.get("venue") or {}).get("id"),
                "jp_teams": jp_teams,
                "probable_pitchers": prob,
            })
    # 球場の所在地（都市・州）を venues エンドポイントで引いて付ける。
    # 画面側で球場名を Google マップ検索へリンクするために使う。
    venue_ids = sorted({g["venue_id"] for g in games if g.get("venue_id")})
    if venue_ids:
        vdata = get("/venues?venueIds=" + ",".join(str(v) for v in venue_ids)
                    + "&hydrate=location")
        cities = {}
        for v in vdata.get("venues", []):
            loc = v.get("location") or {}
            city = loc.get("city")
            if city:
                st = loc.get("stateAbbrev") or loc.get("state") or ""
                cities[v["id"]] = f"{city}, {st}" if st else city
        for g in games:
            g["venue_city"] = cities.get(g.get("venue_id"))
    games.sort(key=lambda x: x["start_jst"])
    if not games:
        return None
    return {"season": spring_season, "game_type": "S",
            "total_games_all_teams": data.get("totalGames"),
            "first_game_jst": games[0]["start_jst"],
            "games": games}


def fetch_live_sample(players, teams_dict, season):
    """速報ボードの材料を「直近の試合日」から作る（本番ルール）。

    種別（オープン戦 S／レギュラー R／ポストシーズン F,D,L,W）を問わず、
    日本人選手が関わるチームが出た Final の試合がある直近の日を、今日から
    遡って探す。固定の「レギュラーシーズン最終日」は使わない。これにより
    オープン戦期間に再生成すれば直近のオープン戦の日が、ポストシーズン
    期間ならその最終日が自動で選ばれる。
    対象チームは、各種別の成績所属と現在の所属の和集合。個人の当日ラインは
    boxscore に実際に出ている選手だけを載せる（所属だけでは載せない）。
    スコアは schedule の linescore から取る。
    """
    team_players = {}
    for p in players:
        tids = set()
        for key in ("season_stat_teams", "postseason_stat_teams",
                    "spring_stat_teams"):
            for t in p.get(key) or []:
                tids.add(t["id"])
        if p.get("current_team"):
            tids.add(p["current_team"]["id"])
        for tid in tids:
            team_players.setdefault(tid, []).append(p)
    if not team_players:
        return None
    today = datetime.now(JST).date()
    days = {}
    # 今日から45日ずつ遡って探す（オフの空白は最大で約4か月）。
    for back in range(0, 8):
        end = today - timedelta(days=45 * back)
        start = end - timedelta(days=44)
        data = get(f"/schedule?sportId=1&gameTypes=S,R,F,D,L,W"
                   f"&startDate={start.isoformat()}&endDate={end.isoformat()}"
                   f"&hydrate=linescore")
        for day in data.get("dates", []):
            finals = [g for g in day.get("games", [])
                      if (g.get("status") or {}).get("abstractGameState")
                      == "Final"
                      and (g["teams"]["away"]["team"]["id"] in team_players
                           or g["teams"]["home"]["team"]["id"] in team_players)]
            if finals:
                days[day["date"]] = finals
        if days:
            break
    if not days:
        return None
    last_date = max(days.keys())
    out_games = []
    for g in days[last_date]:
        away_t = g["teams"]["away"]["team"]
        home_t = g["teams"]["home"]["team"]
        if away_t["id"] not in team_players and home_t["id"] not in team_players:
            continue
        box = get(f"/game/{g['gamePk']}/boxscore")
        jp_players = []
        seen = set()
        for side in ("away", "home"):
            tid = g["teams"][side]["team"]["id"]
            bplayers = (box.get("teams", {}).get(side, {}) or {}).get("players", {})
            for cand in team_players.get(tid, []):
                bp = bplayers.get(f"ID{cand['id']}")
                if not bp or cand["id"] in seen:
                    continue
                st = bp.get("stats") or {}
                hit = st.get("batting") or {}
                pit = st.get("pitching") or {}
                if not hit and not pit:
                    continue  # 出場なし（ベンチのみ）は載せない
                entry = {
                    "id": cand["id"], "name_ja": cand["name_ja"],
                    "name_en": cand["name_en"],
                    "team": team_ref(g["teams"][side]["team"], teams_dict),
                }
                if hit:
                    entry["hitting"] = {
                        "at_bats": hit.get("atBats"), "hits": hit.get("hits"),
                        "home_runs": hit.get("homeRuns"), "rbi": hit.get("rbi"),
                    }
                if pit:
                    entry["pitching"] = {
                        "ip": pit.get("inningsPitched"),
                        "runs": pit.get("runs"),
                        "strike_outs": pit.get("strikeOuts"),
                        "decision": ("W" if pit.get("wins") else
                                     "L" if pit.get("losses") else
                                     "SV" if pit.get("saves") else None),
                    }
                jp_players.append(entry)
                seen.add(cand["id"])
        ls_teams = (g.get("linescore") or {}).get("teams") or {}
        out_games.append({
            "game_pk": g["gamePk"],
            "game_type_raw": g.get("gameType"),
            "away": team_ref(away_t, teams_dict),
            "home": team_ref(home_t, teams_dict),
            "away_score": (ls_teams.get("away") or {}).get("runs"),
            "home_score": (ls_teams.get("home") or {}).get("runs"),
            "status": (g.get("status") or {}).get("abstractGameState"),
            "jp_players": jp_players,
        })
    if not out_games:
        return None
    # 表示用の種別: S=オープン戦 / R=レギュラー / F,D,L,W=ポストシーズン。
    # 同日に複数種別が混ざる場合は ポストシーズン > レギュラー > オープン戦。
    def disp_type(raw):
        if raw == "S":
            return "S"
        if raw == "R":
            return "R"
        return "P"
    types = [disp_type(g["game_type_raw"]) for g in out_games]
    board_type = "P" if "P" in types else "R" if "R" in types else "S"
    return {"date": last_date, "game_type": board_type, "games": out_games}


def fetch_team_leagues():
    """全30球団の所属リーグを teams API から取る: {team_id: "AL"/"NL"}。
    league id 103=アメリカンリーグ、104=ナショナルリーグ。"""
    data = get("/teams?sportId=1")
    return {t["id"]: ("AL" if t["league"]["id"] == 103 else "NL")
            for t in data["teams"]}


def fetch_leaders_all(players, teams_dict, season, team_games, team_league):
    """全選手（MLB全体）のリーダーズを dataset.leaders_all に入れる材料。

    ランキングはリーグ別（AL／NL）に分ける。各エントリは league
    （"AL"/"NL"）と、そのリーグ内での順位を持つ。
    本数系（本塁打／打点／盗塁／勝利／奪三振／セーブ）は leaders
    エンドポイントを leagueId 指定でリーグ別に取る。率系（打率／OPS／
    防御率／WHIP）は leaders だと無資格の選手（1打数1安打で打率1.000等）が
    上位に来てしまうため、全選手のシーズン成績プルから規定到達者だけで
    計算する（打者: PA >= 球団試合数×3.1、投手: IP >= 球団試合数×1.0。
    いずれもデータから算出し、固定値は使わない）。所属リーグは選手の
    チーム（teams API の league id）から判定する。
    追加のAPIコールは7回（leaders 打撃・投球×2リーグ、成績プル打撃・
    投球、teams）。
    """
    import math
    jp_ids = {p["id"] for p in players}
    out = {}

    def entry(rank, pid, name, team, value, league):
        return {"rank": rank, "person_id": pid, "name_en": name,
                "team": team_ref(team, teams_dict) if team else None,
                "value": value, "is_japanese": pid in jp_ids,
                "league": league}

    # --- 本数系: leaders エンドポイント（leagueId 指定でリーグ別） ---
    count_cats = [
        ("hitting", "homeRuns", "homeRuns"),
        ("hitting", "runsBattedIn", "rbi"),
        ("hitting", "stolenBases", "stolenBases"),
        ("pitching", "wins", "wins"),
        ("pitching", "strikeouts", "strikeOuts"),
        ("pitching", "saves", "saves"),
    ]
    for group in ("hitting", "pitching"):
        cats = [c for c in count_cats if c[0] == group]
        cat_names = ",".join(c[1] for c in cats)
        for _, _, key in cats:
            out.setdefault(key, [])
        for league_id, lg in ((103, "AL"), (104, "NL")):
            data = get(f"/stats/leaders?leaderCategories={cat_names}"
                       f"&playerPool=ALL&season={season}&sportId=1"
                       f"&leaderGameTypes=R&limit=100&statGroup={group}"
                       f"&leagueId={league_id}")
            by_cat = {e["leaderCategory"]: e
                      for e in data.get("leagueLeaders", [])}
            for _, api_cat, key in cats:
                for L in (by_cat.get(api_cat) or {}).get("leaders", []):
                    out[key].append(entry(L["rank"], L["person"]["id"],
                                          L["person"]["fullName"],
                                          L.get("team"),
                                          int(float(L["value"])), lg))

    # --- 率系: 全選手プルから規定到達者だけで計算 ---
    def aggregate(group):
        data = get(f"/stats?stats=season&group={group}&playerPool=ALL"
                   f"&season={season}&sportId=1&limit=2000")
        per = {}
        for s in data["stats"][0]["splits"]:
            pid = s["player"]["id"]
            rec = per.setdefault(pid, {"name": s["player"]["fullName"],
                                       "team": s.get("team"), "stat": {}})
            if s.get("team"):
                rec["team"] = s["team"]
            for k, v in s["stat"].items():
                if isinstance(v, (int, float)):
                    rec["stat"][k] = rec["stat"].get(k, 0) + v
            # 投球回は "x.y"（yはアウト数）表記なのでアウト数で積算する
            ip = s["stat"].get("inningsPitched")
            if ip is not None:
                w, _, f = str(ip).partition(".")
                rec["stat"]["_outs"] = (rec["stat"].get("_outs", 0)
                                        + int(w) * 3 + int(f or 0))
        return per

    def rank_rows(rows, reverse):
        # 競技ランキング（同値は同順位、次の順位は人数分飛ぶ。leaders
        # エンドポイントの付け方と同じ）。リーグ別に呼ぶこと。
        rows.sort(key=lambda r: r["_v"], reverse=reverse)
        ranked = []
        prev_v, prev_rank = None, 0
        for i, r in enumerate(rows):
            rank = prev_rank if r["_v"] == prev_v else i + 1
            ranked.append(entry(rank, r["pid"], r["name"], r["team"],
                                r["value"], r["league"]))
            prev_v, prev_rank = r["_v"], rank
        return ranked

    def ranked_by_league(rows, reverse):
        # 率系はリーグ別に順位を付け、上位＋圏外の日本人選手を残して結合
        merged = []
        for lg in ("AL", "NL"):
            sub = [r for r in rows if r["league"] == lg]
            merged.extend(top_with_jp(rank_rows(sub, reverse)))
        return merged

    def top_with_jp(ranked, limit=100):
        # 上位limit件。ただし日本人選手が規定到達しながら圏外の場合は
        # 「最高の日本人選手」表示のためにその選手の行も残す。
        kept = ranked[:limit]
        kept_ids = {e["person_id"] for e in kept}
        for e in ranked[limit:]:
            if e["is_japanese"] and e["person_id"] not in kept_ids:
                kept.append(e)
        return kept

    pa_min = math.floor(team_games * 3.1)
    hit = aggregate("hitting")
    rows = {"avg": [], "ops": []}
    for pid, rec in hit.items():
        st = rec["stat"]
        pa = st.get("plateAppearances", 0)
        ab = st.get("atBats", 0)
        if pa < pa_min or ab <= 0:
            continue
        avg = st.get("hits", 0) / ab
        obp = ((st.get("hits", 0) + st.get("baseOnBalls", 0)
                + st.get("hitByPitch", 0))
               / max(ab + st.get("baseOnBalls", 0) + st.get("hitByPitch", 0)
                     + st.get("sacFlies", 0), 1))
        ops = obp + st.get("totalBases", 0) / ab
        lg = team_league.get((rec["team"] or {}).get("id"))
        if not lg:
            continue
        rows["avg"].append({"pid": pid, "name": rec["name"],
                            "team": rec["team"], "_v": avg,
                            "value": round(avg, 3), "league": lg})
        rows["ops"].append({"pid": pid, "name": rec["name"],
                            "team": rec["team"], "_v": ops,
                            "value": round(ops, 3), "league": lg})
    out["avg"] = ranked_by_league(rows["avg"], True)
    out["ops"] = ranked_by_league(rows["ops"], True)

    outs_min = team_games * 3  # IP >= 球団試合数×1.0 をアウト数で
    pit = aggregate("pitching")
    rows = {"era": [], "whip": []}
    for pid, rec in pit.items():
        st = rec["stat"]
        outs = st.get("_outs", 0)
        if outs < outs_min:
            continue
        era = st.get("earnedRuns", 0) * 27 / outs
        whip = (st.get("baseOnBalls", 0) + st.get("hits", 0)) * 3 / outs
        lg = team_league.get((rec["team"] or {}).get("id"))
        if not lg:
            continue
        rows["era"].append({"pid": pid, "name": rec["name"],
                            "team": rec["team"], "_v": era,
                            "value": round(era, 2), "league": lg})
        rows["whip"].append({"pid": pid, "name": rec["name"],
                             "team": rec["team"], "_v": whip,
                             "value": round(whip, 2), "league": lg})
    out["era"] = ranked_by_league(rows["era"], False)
    out["whip"] = ranked_by_league(rows["whip"], False)
    return out


def fetch_team_game_counts(team_ids, season):
    """各チームのレギュラーシーズン日程から、日付ごとの「その日までに
    消化した試合数（累計）」を作る。推移グラフの換算ペースの分母に使う
    （本人の出場試合数で割ると投手の換算が非現実的になるため、メディア
    標準の球団消化試合数ベースにする）。

    雨天順延の振替では同じ gamePk が元の日付（Postponed）と振替日
    （Final）の両方に載るため、順延側を除いて gamePk で一意化し、
    実際に行われた日（officialDate）で数える。これで順位表の勝敗合計
    （通常162）と一致する。
    戻り値: {team_id: {date_str: cumulative_games}}
    """
    out = {}
    for tid in sorted(team_ids):
        data = get(f"/schedule?sportId=1&teamId={tid}&season={season}"
                   f"&gameTypes=R")
        played = {}  # gamePk -> officialDate（実際に行われた日）
        for day in data.get("dates", []):
            for g in day.get("games", []):
                st = g.get("status") or {}
                if st.get("detailedState") == "Postponed":
                    continue  # 順延の元日程側は数えない（振替側で数える）
                if st.get("abstractGameState") != "Final":
                    continue
                played[g["gamePk"]] = g.get("officialDate") or day["date"]
        per_date = {}
        total = 0
        for d in sorted(played.values()):
            total += 1
            per_date[d] = total
        out[tid] = per_date
        print(f"  team {tid}: {total} games completed")
    return out


def team_games_on(counts, team_id, date):
    """date の試合終了時点でチームが消化した試合数。その日自体が日程に
    無い場合は、直前の試合日までの累計で代用する。"""
    per_date = counts.get(team_id)
    if not per_date or not date:
        return None
    if date in per_date:
        return per_date[date]
    prev = [d for d in per_date if d < date]
    return per_date[max(prev)] if prev else None


def build_history(season="2026"):
    """過去シーズンのアーカイブ（history.json / history.js）を作る。

    対象は、既に生成済みの dataset.json に載っている選手のうち MLB
    デビュー済みの選手で、デビュー年から前年（season-1）まで。各年に
    ついてレギュラー（R）／ポストシーズン（P）／オープン戦（S）の
    シーズン成績を、dataset の選手オブジェクトと同じ形
    （*_stats / *_stat_teams）で保持する。成績が1つも無い年は含めない
    （例：ダルビッシュの 2015 年は手術で全休のため一覧に出ない）。
    あわせて dataset.json / dataset.js の各選手に history_seasons
    （参照できる過去シーズンの昇順リスト）を書き込む。選手ページは
    この一覧でのみセレクターに過去年を出し、過去年が初めて選ばれた
    ときだけ history.json を読み込む。
    """
    teams_dict = json.loads((ROOT / "data/teams_dict.json")
                            .read_text(encoding="utf-8"))["teams"]
    dest = OUT_DIR / "dataset.json"
    dataset = json.loads(dest.read_text(encoding="utf-8"))
    current = int(season)
    hist_players = {}
    seasons_by_id = {}
    for p in dataset["players"]:
        pid = p["id"]
        debut = p.get("debut")
        if not debut:
            seasons_by_id[pid] = []
            continue
        debut_year = int(debut[:4])
        years = {}
        for yr in range(debut_year, current):
            entry = {"season_stats": {}, "postseason_stats": {},
                     "spring_stats": {}}
            for group in ("hitting", "pitching"):
                for gt, field in ((None, "season_stats"),
                                  ("P", "postseason_stats"),
                                  ("S", "spring_stats")):
                    block = fetch_stats_block(pid, "season", group, str(yr),
                                              teams_dict, game_type=gt)
                    if block:
                        entry[field][group] = block
                    time.sleep(0.1)
            if not any(entry[f] for f in ("season_stats", "postseason_stats",
                                          "spring_stats")):
                continue  # その年はMLB成績なし（故障離脱など）
            entry["season_stat_teams"] = stat_teams_of(entry["season_stats"])
            entry["postseason_stat_teams"] = stat_teams_of(
                entry["postseason_stats"])
            entry["spring_stat_teams"] = stat_teams_of(entry["spring_stats"])
            years[str(yr)] = entry
        if years:
            hist_players[str(pid)] = years
        seasons_by_id[pid] = sorted(int(y) for y in years)
        print(f"  history {pid} {p['name_en']:<20} "
              f"seasons={seasons_by_id[pid]}")

    history = {
        "generated_at": datetime.now(JST).isoformat(timespec="seconds"),
        "current_season": season,
        "source": "MLB Stats API (statsapi.mlb.com) / MLB Advanced Media",
        "players": hist_players,
    }
    hdest = OUT_DIR / "history.json"
    # main() と同じ安定化: generated_at 以外が前回と同じなら日時も保つ。
    if hdest.exists():
        try:
            old_hist = json.loads(hdest.read_text(encoding="utf-8"))
            strip = lambda d: {k: v for k, v in d.items()
                               if k != "generated_at"}
            if strip(old_hist) == strip(history):
                history["generated_at"] = old_hist["generated_at"]
        except Exception:
            pass
    hdest.write_text(json.dumps(history, ensure_ascii=False, indent=1),
                     encoding="utf-8")
    print(f"saved -> {hdest} ({hdest.stat().st_size/1024:.0f} KB)")
    hjs = OUT_DIR / "history.js"
    hjs.write_text("window.MLB_HISTORY = " +
                   json.dumps(history, ensure_ascii=False) + ";",
                   encoding="utf-8")
    print(f"saved -> {hjs} ({hjs.stat().st_size/1024:.0f} KB)")

    # dataset 側に「参照できる過去シーズン」を書き戻す（セレクター用）。
    # players / active_players / waiting_players の3配列すべてに付ける。
    for key in ("players", "active_players", "waiting_players"):
        for p in dataset.get(key, []):
            p["history_seasons"] = seasons_by_id.get(p["id"], [])
    dest.write_text(json.dumps(dataset, ensure_ascii=False, indent=1),
                    encoding="utf-8")
    js_dest = OUT_DIR / "dataset.js"
    js_dest.write_text("window.MLB_DATASET = " +
                       json.dumps(dataset, ensure_ascii=False) + ";",
                       encoding="utf-8")
    print(f"patched -> {dest} / {js_dest} (history_seasons)")


def main():
    season = sys.argv[1] if len(sys.argv) > 1 else "2026"
    players_dict = json.loads((ROOT / "data/players_dict.json")
                              .read_text(encoding="utf-8"))["players"]
    teams_dict = json.loads((ROOT / "data/teams_dict.json")
                            .read_text(encoding="utf-8"))["teams"]

    # 1) 発見スキャン: シーズン全選手から出生国=Japan を抽出
    all_players = get(f"/sports/1/players?season={season}")["people"]
    discovered = [p for p in all_players if p.get("birthCountry") == "Japan"]
    print(f"discovered: {len(discovered)} Japan-born players (of {len(all_players)})")

    # 記録タイトル（リーグ1位）の棚卸し。対象選手のデビュー年から対象
    # シーズンまでを走査する。対象シーズンが進行中の年（11月より前）
    # なら、その年はまだ確定していないので前年までに留める（シーズン
    # 途中の順位でタイトルが付いたり消えたりしないように）。
    debut_years = [int(p["mlbDebutDate"][:4]) for p in discovered
                   if p.get("mlbDebutDate")]
    first_title_season = min(debut_years) if debut_years else int(season)
    last_title_season = int(season)
    _now = datetime.now(JST)
    if last_title_season == _now.year and _now.month < 11:
        last_title_season -= 1
    record_titles = {}
    if first_title_season <= last_title_season:
        record_titles = fetch_record_titles(
            {p["id"] for p in discovered},
            first_title_season, last_title_season, teams_dict)
        print(f"record titles {first_title_season}-{last_title_season}: " +
              ", ".join(f"{pid}={len(v)}" for pid, v in
                        sorted(record_titles.items())))

    players = []
    for p in sorted(discovered, key=lambda x: x["fullName"]):
        pid = p["id"]
        detail = get(f"/people/{pid}?hydrate=currentTeam")["people"][0]
        current_team = team_ref(detail.get("currentTeam"), teams_dict)
        d_entry = players_dict.get(str(pid), {})
        row = {
            "id": pid,
            "name_en": p["fullName"],
            "name_ja": d_entry.get("name_ja", p["fullName"]),
            "name_ja_verified": d_entry.get("name_ja_verified", False),
            # 現在の所属（移籍すると変わる）。成績の所属とは別フィールド。
            "current_team": current_team,
            "position": (p.get("primaryPosition") or {}).get("abbreviation"),
            "bat": (p.get("batSide") or {}).get("code"),
            "throw": (p.get("pitchHand") or {}).get("code"),
            "birth_date": p.get("birthDate"),
            "debut": p.get("mlbDebutDate"),
            # season_stats は gameType 未指定＝レギュラーシーズンのみ。
            # ポストシーズン（P）とオープン戦（S）は別フィールドに分けて持ち、
            # 合算表示はしない（画面側でも見出しで明示する）。
            "season_stats": {},      # レギュラーシーズン {hitting: {...}, pitching: ...}
            "postseason_stats": {},  # ポストシーズン（gameType=P）。無ければ空
            "spring_stats": {},      # オープン戦（gameType=S）。無ければ空
            "career": {},            # 通算（レギュラーシーズンの通算）
            "game_logs": {},         # レギュラー {hitting: [...], pitching: [...]}
            "postseason_game_logs": {},  # ポストシーズンのゲームログ
            # 主要タイトル・表彰（awards から MAJOR_AWARDS 定義で抽出）。
            # 記録タイトル（リーグ1位、rec=True の印付き）も同じ配列に
            # 時系列で混ぜる。
            "awards": merge_titles(fetch_player_awards(pid, teams_dict),
                                   record_titles.get(pid, [])),
        }
        for group in ("hitting", "pitching"):
            season_block = fetch_stats_block(pid, "season", group, season, teams_dict)
            if season_block:
                row["season_stats"][group] = season_block
            for gt, field in (("P", "postseason_stats"), ("S", "spring_stats")):
                gt_block = fetch_stats_block(pid, "season", group, season,
                                             teams_dict, game_type=gt)
                if gt_block:
                    row[field][group] = gt_block
            career_block = fetch_stats_block(pid, "career", group, season, teams_dict)
            if career_block:
                row["career"][group] = career_block
            logs = fetch_stats_block(pid, "gameLog", group, season, teams_dict)
            if logs:
                row["game_logs"][group] = logs
            p_logs = fetch_stats_block(pid, "gameLog", group, season,
                                       teams_dict, game_type="P")
            if p_logs:
                row["postseason_game_logs"][group] = p_logs
            time.sleep(0.15)
        row["has_mlb_stats"] = bool(row["season_stats"])
        # 成績が付いたチームの一覧（現在所属と食い違う場合の注記用）。
        # ゲーム種別ごとに分けて持ち、注記もセクションごとに付ける。
        row["season_stat_teams"] = stat_teams_of(row["season_stats"])
        row["postseason_stat_teams"] = stat_teams_of(row["postseason_stats"])
        row["spring_stat_teams"] = stat_teams_of(row["spring_stats"])
        players.append(row)
        print(f"  {pid} {p['fullName']:<20} stats={list(row['season_stats'])} "
              f"logs={ {g: len(v) for g, v in row['game_logs'].items()} } "
              f"awards={len(row['awards'])}")

    active = [p for p in players if p["has_mlb_stats"]]
    waiting = [p for p in players if not p["has_mlb_stats"]]
    print(f"active={len(active)} waiting={len(waiting)}")

    # 1.5) 換算ペースの分母（球団の消化試合数）をゲームログに付ける。
    # 本人の出場数で割ると投手が非現実的になる（山本由伸の奪三振は
    # 182 ÷ 28登板 × 162 ＝ 1053）ため、その日までに所属球団が消化した
    # 試合数で割る。必要なチームの日程は1回ずつだけ取得する。シーズン
    # 中の移籍は、ログのエントリごとにチームが付いているのでエントリ
    # 単位で引けばよい。
    log_team_ids = set()
    for p in players:
        for logs in p["game_logs"].values():
            for e in logs:
                if e.get("team"):
                    log_team_ids.add(e["team"]["id"])
    if log_team_ids:
        print(f"team schedules for pace denominator: {sorted(log_team_ids)}")
        counts = fetch_team_game_counts(log_team_ids, season)
        for p in players:
            for logs in p["game_logs"].values():
                for e in logs:
                    e["team_games"] = team_games_on(
                        counts, (e.get("team") or {}).get("id"), e.get("date"))

    # 2) 順位表（両リーグ・全地区）
    jp_team_ids = {p["current_team"]["id"] for p in players if p["current_team"]}
    # 成績面でも日本人所属と分かるよう、成績チームもハイライト対象に含める
    for p in players:
        for t in p["season_stat_teams"]:
            jp_team_ids.add(t["id"])
    standings_raw = get(f"/standings?leagueId=103,104&season={season}"
                        f"&standingsTypes=regularSeason")
    standings = []
    for rec in standings_raw["records"]:
        teams = []
        for tr in rec["teamRecords"]:
            t = team_ref(tr["team"], teams_dict)
            teams.append({
                **t,
                "wins": tr.get("wins"), "losses": tr.get("losses"),
                "pct": tr.get("winningPercentage"),
                "games_back": tr.get("gamesBack"),
                "division_rank": tr.get("divisionRank"),
                "league_rank": tr.get("leagueRank"),
                "streak": (tr.get("streak") or {}).get("streakCode"),
                "runs_scored": tr.get("runsScored"),
                "runs_allowed": tr.get("runsAllowed"),
                "has_japanese": tr["team"]["id"] in jp_team_ids,
            })
        teams.sort(key=lambda x: int(x["division_rank"] or 99))
        standings.append({
            "league_id": rec["league"]["id"],
            "league_ja": LEAGUE_JA.get(rec["league"]["id"], ""),
            "division_id": rec["division"]["id"],
            "division_ja": DIVISION_JA.get(rec["division"]["id"], ""),
            "teams": teams,
        })

    # 2.5) 全選手リーダーズ（リーダーズ欄の「全選手」切替用）。
    # 率系の規定は球団試合数（順位表の勝敗合計の最大）から算出する。
    team_games = max((tr["wins"] + tr["losses"])
                     for rec in standings for tr in rec["teams"])
    team_league = fetch_team_leagues()
    leaders_all = fetch_leaders_all(players, teams_dict, season, team_games,
                                    team_league)
    print("leaders_all: " + ", ".join(
        f"{k}={len(v)}" for k, v in sorted(leaders_all.items())))

    # 3) 翌春のオープン戦日程（gameTypes=S）。日本人選手の現所属チームが
    # 関わる試合だけを抜く。試合は1件＝1エントリで持ち、日本人所属側の
    # 情報を jp_teams に寄せる（両チームとも日本人所属の試合も1件に収まる）。
    spring = fetch_spring_games(players, teams_dict, int(season) + 1)
    if spring:
        print(f"spring {spring['season']}: {len(spring['games'])} games "
              f"involving JP teams, first={spring['first_game_jst']}")
    else:
        print(f"spring {int(season) + 1}: no games found")

    # 4) 速報ボード: 種別を問わず直近の試合日の実データ（スコア＋当日ライン）
    live_sample = fetch_live_sample(players, teams_dict, season)
    if live_sample:
        n_lines = sum(len(g["jp_players"]) for g in live_sample["games"])
        print(f"live_sample: date={live_sample['date']} "
              f"type={live_sample['game_type']} "
              f"games={len(live_sample['games'])} player-lines={n_lines}")
    else:
        print("live_sample: none")

    dataset = {
        "generated_at": datetime.now(JST).isoformat(timespec="seconds"),
        "season": season,
        "source": "MLB Stats API (statsapi.mlb.com) / MLB Advanced Media",
        "players": players,
        "active_players": active,
        "waiting_players": waiting,
        "standings": standings,
        "leaders_all": leaders_all,
        "upcoming_games": spring,
        "live_sample": live_sample,
        "teams_dict": {tid: {"name_en": t["name_en"], "name_ja": t["name_ja"],
                             "league": team_league.get(int(tid))}
                       for tid, t in teams_dict.items()},
    }
    dest = OUT_DIR / "dataset.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    # 既存の dataset.json がある場合の安定化（自動更新で無駄な差分を
    # 出さないため）:
    # 1) history モードが書き込んだ history_seasons を選手ごとに引き継ぐ
    #    （毎日の再生成で過去シーズン参照が消えないように）。
    # 2) generated_at 以外が前回と完全に同じなら generated_at も前回の
    #    値を保つ（中身が変わらない日に「更新」と表示しない）。
    if dest.exists():
        try:
            old = json.loads(dest.read_text(encoding="utf-8"))
            old_hs = {}
            for key in ("players", "active_players", "waiting_players"):
                for p in old.get(key, []):
                    if p.get("history_seasons") is not None:
                        old_hs[p["id"]] = p["history_seasons"]
            for key in ("players", "active_players", "waiting_players"):
                for p in dataset.get(key, []):
                    if p["id"] in old_hs:
                        p["history_seasons"] = old_hs[p["id"]]
            strip = lambda d: {k: v for k, v in d.items()
                               if k != "generated_at"}
            if strip(old) == strip(dataset):
                dataset["generated_at"] = old["generated_at"]
        except Exception:
            pass
    dest.write_text(json.dumps(dataset, ensure_ascii=False, indent=1),
                    encoding="utf-8")
    print(f"saved -> {dest} ({dest.stat().st_size/1024:.0f} KB)")
    # dataset.js: 同じ内容を window.MLB_DATASET として埋め込む。file:// で
    # 開いたとき fetch が使えない場合の予備（ZIPプレビュー用）。HTTP配信時
    # は fetch が優先されるので、こちらは読み込まれるだけ。
    js_dest = OUT_DIR / "dataset.js"
    js_dest.write_text("window.MLB_DATASET = " +
                       json.dumps(dataset, ensure_ascii=False) + ";",
                       encoding="utf-8")
    print(f"saved -> {js_dest} ({js_dest.stat().st_size/1024:.0f} KB)")


if __name__ == "__main__":
    _args = sys.argv[1:]
    if _args and _args[0] == "history":
        build_history(_args[1] if len(_args) > 1 else "2026")
    else:
        main()
