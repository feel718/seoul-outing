"""쌓인 수집 기록(store)으로 화면이 읽을 JSON을 만든다.

  dist/data/now.json    121곳의 지금 상태 + 나들이 점수 + 추천 시간 + 평소 대비
  dist/data/today.json  오늘 0시부터 지금까지 장소별 인구 곡선
  dist/data/usual.json  요일 종류(평일/주말)·시간별 평소 인구 (기록이 7일 이상 쌓이면)

평소값은 계산이 무거워서 하루 한 번만 다시 만들고 store/derived/usual.json에 둔다.
"""
import gzip
import json
import math
import statistics
import sys
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
ROOT = Path(__file__).resolve().parent.parent
LEVELS = ["여유", "보통", "약간 붐빔", "붐빔"]
CROWD_PTS = {"여유": 60, "보통": 45, "약간 붐빔": 25, "붐빔": 8}
AIR_PTS = {"좋음": 15, "보통": 11, "나쁨": 4, "매우나쁨": 0}
MIN_USUAL_DAYS = 7


def read_gz(p):
    with gzip.open(p, "rt", encoding="utf-8") as f:
        return json.load(f)


def files_for(store, kind, day):
    d = Path(store) / kind / day.strftime("%Y/%m/%d")
    return sorted(d.glob("*.json.gz")) if d.exists() else []


def latest_file(store, kind, now, back_days=2):
    for i in range(back_days + 1):
        fs = files_for(store, kind, now - timedelta(days=i))
        if fs:
            return fs[-1]
    return None


def mid(r):
    if r.get("min") is None or r.get("max") is None:
        return None
    return (r["min"] + r["max"]) / 2


def daytype(dt):
    return "weekend" if dt.weekday() >= 5 else "weekday"


def weather_points(w):
    """날씨 25점: 비·눈이면 크게 깎고, 기온은 10~24도를 편한 구간으로 본다."""
    if not w:
        return 15
    pts = 25.0
    if w.get("ptype") and w["ptype"] != "없음":
        pts -= 18
    t = w.get("temp")
    if t is not None:
        if t < 10:
            pts -= min(12, (10 - t) * 0.6)
        elif t > 24:
            pts -= min(12, (t - 24) * 1.2)
    return max(0, pts)


def outing_score(lvl, w):
    crowd = CROWD_PTS.get(lvl, 30)
    air = AIR_PTS.get((w or {}).get("pm25_idx"), 10)
    return round(crowd + weather_points(w) + air)


def best_time(now_lvl, fcst):
    """앞으로 12시간 중 가장 한가한 시각. 지금이 그보다 낫거나 같으면 '지금'."""
    if not fcst:
        return None
    rank = {l: i for i, l in enumerate(LEVELS)}
    cands = [(rank.get(f[1], 9), (f[2] or 0) + (f[3] or 0), f[0], f[1]) for f in fcst]
    # 새벽·늦은 밤은 나들이 추천으로 의미가 없으니 오전 8시~밤 9시만 본다
    cands = [c for c in cands if 8 <= int(c[2][11:13]) <= 21]
    if not cands:
        return {"when": "late", "lvl": now_lvl}
    best = min(cands)
    if rank.get(now_lvl, 9) <= best[0]:
        return {"when": "now", "lvl": now_lvl}
    return {"when": best[2][11:16], "lvl": best[3]}


def haversine(a, b):
    r = 6371.0
    la1, lo1, la2, lo2 = map(math.radians, (a["lat"], a["lng"], b["lat"], b["lng"]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def build_usual(store, now):
    """지난 28일 기록으로 (장소, 평일/주말, 시) 중앙값을 낸다."""
    buckets = defaultdict(list)
    days = 0
    for i in range(1, 29):
        day = now - timedelta(days=i)
        fs = files_for(store, "ppltn", day)
        if not fs:
            continue
        days += 1
        seen = set()
        for f in fs:
            for r in read_gz(f)["rows"]:
                key = (r["code"], r.get("ptime"))
                if key in seen or not r.get("ptime"):
                    continue
                seen.add(key)
                m = mid(r)
                if m is None:
                    continue
                pt = datetime.strptime(r["ptime"], "%Y-%m-%d %H:%M")
                buckets[(r["code"], daytype(pt), pt.hour)].append(m)
    out = {"built": now.strftime("%Y-%m-%d"), "days": days, "values": {}}
    if days >= MIN_USUAL_DAYS:
        for (code, dtp, h), v in buckets.items():
            if len(v) >= 3:
                out["values"].setdefault(code, {}).setdefault(dtp, {})[str(h)] = round(statistics.median(v))
    return out


def main(store, dist):
    store, dist = Path(store), Path(dist)
    (dist / "data").mkdir(parents=True, exist_ok=True)
    now = datetime.now(KST)
    places = json.loads((ROOT / "places" / "places.json").read_text(encoding="utf-8"))
    pmap = {p["code"]: p for p in places}

    pf = latest_file(store, "ppltn", now)
    cf = latest_file(store, "city", now)
    pop = {r["code"]: r for r in read_gz(pf)["rows"]} if pf else {}
    city = {r["code"]: r for r in read_gz(cf)["rows"]} if cf else {}
    collected = read_gz(pf)["collected_at"] if pf else None

    # 평소값: 하루 한 번만 다시 계산
    up = store / "derived" / "usual.json"
    usual = json.loads(up.read_text(encoding="utf-8")) if up.exists() else None
    if not usual or usual.get("built") != now.strftime("%Y-%m-%d"):
        usual = build_usual(store, now)
        up.parent.mkdir(parents=True, exist_ok=True)
        up.write_text(json.dumps(usual, ensure_ascii=False), encoding="utf-8")
    (dist / "data" / "usual.json").write_text(json.dumps(usual, ensure_ascii=False, separators=(",", ":")),
                                              encoding="utf-8")

    rows = []
    for p in places:
        r = pop.get(p["code"])
        if not r:
            continue
        c = city.get(p["code"], {})
        w = c.get("weather")
        item = {
            "code": p["code"], "lvl": r["lvl"], "min": r["min"], "max": r["max"], "ptime": r["ptime"],
            "age": r["age"], "male": r["male"], "resident": r["resident"], "fcst": r["fcst"],
            "score": outing_score(r["lvl"], w), "best": best_time(r["lvl"], r["fcst"]),
        }
        if w:
            # 하늘 상태는 24시간 예보에만 있다. 지금 시각 이전 것 중 가장 최근 값을 쓴다
            past = [f for f in w.get("fcst", []) if f[0] and f[0][:10] <= now.strftime("%Y%m%d%H")]
            sky = (past[-1] if past else (w.get("fcst") or [[None] * 5])[0])[4]
            item["w"] = {k: w.get(k) for k in ("temp", "tmax", "tmin", "ptype", "pcp_msg", "pm25", "pm25_idx",
                                                "pm10_idx", "uv", "sunset", "time")}
            item["w"]["sky"] = sky
        if c:
            item["cm"] = c.get("cmrcl")
            item["road"] = c.get("road")
            item["bike"] = c.get("bike")
            item["events"] = c.get("events", [])[:3]
            item["subway30"] = (c.get("subway") or {}).get("30WTHN_GTOFF_PPLTN_MAX")
        m = mid(r)
        uv = (usual or {}).get("values", {}).get(p["code"], {})
        if m is not None and r.get("ptime"):
            pt = datetime.strptime(r["ptime"], "%Y-%m-%d %H:%M")
            base = uv.get(daytype(pt), {}).get(str(pt.hour))
            if base:
                item["vs_usual"] = round((m / base - 1) * 100)
        rows.append(item)

    # 같은 분류에서 지금 더 한가한 가까운 곳 3곳
    rank = {l: i for i, l in enumerate(LEVELS)}
    by = {x["code"]: x for x in rows}
    for x in rows:
        p = pmap[x["code"]]
        alts = [y for y in rows if y["code"] != x["code"] and pmap[y["code"]]["category"] == p["category"]
                and rank.get(y["lvl"], 9) < rank.get(x["lvl"], 9)]
        alts.sort(key=lambda y: (haversine(p, pmap[y["code"]]), rank.get(y["lvl"], 9)))
        x["alts"] = [y["code"] for y in alts[:3]]

    out = {"collected_at": collected, "built_at": now.isoformat(timespec="seconds"),
           "usual_days": (usual or {}).get("days", 0), "places": rows}
    (dist / "data" / "now.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")),
                                            encoding="utf-8")

    # 오늘 곡선: 같은 PPLTN_TIME은 한 번만
    series = defaultdict(dict)
    for f in files_for(store, "ppltn", now):
        for r in read_gz(f)["rows"]:
            pt = r.get("ptime") or ""
            if pt[:10] == now.strftime("%Y-%m-%d") and mid(r) is not None:
                series[r["code"]][pt[11:16]] = [round(mid(r)), LEVELS.index(r["lvl"]) if r["lvl"] in LEVELS else None]
    today = {"date": now.strftime("%Y-%m-%d"),
             "series": {k: sorted([[t] + v for t, v in d.items()]) for k, d in series.items()}}
    (dist / "data" / "today.json").write_text(json.dumps(today, ensure_ascii=False, separators=(",", ":")),
                                              encoding="utf-8")
    print(f"now.json {len(rows)}곳, today {len(series)}곳, 평소값 기록 {usual.get('days')}일")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
