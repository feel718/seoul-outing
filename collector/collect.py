"""서울 실시간 도시데이터 수집기.

GitHub Actions가 10분마다 부른다. 표준 라이브러리만 쓴다(설치 시간 아끼려고).

- 매번: citydata_ppltn (인구·혼잡도·12시간 예측) 121곳
- 30분마다: citydata 전체에서 날씨·대기·상권 결제·지하철/버스 승하차·도로·행사만 골라 121곳

결과는 실행 한 번에 파일 하나씩, gzip JSON으로 남긴다.
  {out}/ppltn/YYYY/MM/DD/HHMM.json.gz
  {out}/city/YYYY/MM/DD/HHMM.json.gz
하루치를 한 파일에 계속 덧붙이면 git이 매번 파일 전체를 새로 저장해서 저장소가 금방 커진다.
그래서 작은 파일을 여러 개 쌓는 쪽을 골랐다.

서울시 서버는 121곳을 한꺼번에 부르면 일부가 ERROR-500으로 돌아온다(12-17 확인).
동시 호출은 6개로 줄이고, 실패한 곳은 잠깐 쉬었다 다시 부른다.
"""
import argparse
import gzip
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
BASE = "http://openapi.seoul.go.kr:8088/{key}/json/{svc}/1/5/{code}"
ROOT = Path(__file__).resolve().parent.parent


def fetch(key, svc, code, tries=4):
    url = BASE.format(key=key, svc=svc, code=urllib.parse.quote(code))
    last = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=30) as r:
                j = json.loads(r.read().decode("utf-8"))
            if svc == "citydata_ppltn":
                rows = j.get("SeoulRtd.citydata_ppltn")
                if rows:
                    return rows[0]
            else:
                if j.get("CITYDATA"):
                    return j["CITYDATA"]
            last = j.get("RESULT") or j
        except Exception as e:  # 네트워크 끊김, JSON 깨짐 모두 다시 시도
            last = repr(e)
        time.sleep(1.5 * (i + 1))
    print(f"  실패 {svc} {code}: {str(last)[:150]}", file=sys.stderr)
    return None


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def slim_ppltn(p):
    """인구 응답에서 쓸 것만. 예측은 [시각, 단계, 최소, 최대] 목록으로 줄인다."""
    rates = {k: num(p.get(f"PPLTN_RATE_{k}")) for k in ("0", "10", "20", "30", "40", "50", "60", "70")}
    return {
        "code": p.get("AREA_CD"),
        "ptime": p.get("PPLTN_TIME"),
        "lvl": p.get("AREA_CONGEST_LVL"),
        "msg": p.get("AREA_CONGEST_MSG"),
        "min": num(p.get("AREA_PPLTN_MIN")),
        "max": num(p.get("AREA_PPLTN_MAX")),
        "male": num(p.get("MALE_PPLTN_RATE")),
        "age": rates,
        "resident": num(p.get("RESNT_PPLTN_RATE")),
        "replaced": p.get("REPLACE_YN") == "Y",
        "fcst": [[f.get("FCST_TIME"), f.get("FCST_CONGEST_LVL"), num(f.get("FCST_PPLTN_MIN")),
                  num(f.get("FCST_PPLTN_MAX"))] for f in (p.get("FCST_PPLTN") or [])],
    }


def slim_city(c):
    w = (c.get("WEATHER_STTS") or [{}])[0]
    cm = c.get("LIVE_CMRCL_STTS") or {}
    sub = c.get("LIVE_SUB_PPLTN") or {}
    bus = c.get("LIVE_BUS_PPLTN") or {}
    road = (c.get("ROAD_TRAFFIC_STTS") or {}).get("AVG_ROAD_DATA") or {}
    bikes = c.get("SBIKE_STTS") or []
    return {
        "code": c.get("AREA_CD"),
        "weather": {
            "time": w.get("WEATHER_TIME"), "temp": num(w.get("TEMP")), "tmax": num(w.get("MAX_TEMP")),
            "tmin": num(w.get("MIN_TEMP")), "humidity": num(w.get("HUMIDITY")), "wind": num(w.get("WIND_SPD")),
            "precip": w.get("PRECIPITATION"), "ptype": w.get("PRECPT_TYPE"), "pcp_msg": w.get("PCP_MSG"),
            "uv": w.get("UV_INDEX_LVL"), "pm25": num(w.get("PM25")), "pm25_idx": w.get("PM25_INDEX"),
            "pm10": num(w.get("PM10")), "pm10_idx": w.get("PM10_INDEX"), "air_idx": w.get("AIR_IDX"),
            "sunset": w.get("SUNSET"),
            "fcst": [[f.get("FCST_DT"), num(f.get("TEMP")), f.get("PRECPT_TYPE"), num(f.get("RAIN_CHANCE")),
                      f.get("SKY_STTS")] for f in (w.get("FCST24HOURS") or [])],
        },
        "cmrcl": {
            "lvl": cm.get("AREA_CMRCL_LVL"), "cnt": num(cm.get("AREA_SH_PAYMENT_CNT")),
            "amt_min": num(cm.get("AREA_SH_PAYMENT_AMT_MIN")), "amt_max": num(cm.get("AREA_SH_PAYMENT_AMT_MAX")),
            "time": cm.get("CMRCL_TIME"),
        },
        "subway": {k: num(sub.get(f"SUB_{k}")) for k in
                   ("30WTHN_GTON_PPLTN_MAX", "30WTHN_GTOFF_PPLTN_MAX", "ACML_GTON_PPLTN_MAX", "ACML_GTOFF_PPLTN_MAX")},
        "bus": {k: num(bus.get(f"BUS_{k}")) for k in
                ("30WTHN_GTON_PPLTN_MAX", "30WTHN_GTOFF_PPLTN_MAX", "ACML_GTON_PPLTN_MAX", "ACML_GTOFF_PPLTN_MAX")},
        "road": {"idx": road.get("ROAD_TRAFFIC_IDX"), "spd": num(road.get("ROAD_TRAFFIC_SPD"))},
        "bike": {"spots": len(bikes), "bikes": sum(int(num(b.get("SBIKE_PARKING_CNT")) or 0) for b in bikes)},
        "events": [{"name": e.get("EVENT_NM"), "period": e.get("EVENT_PERIOD"), "place": e.get("EVENT_PLACE"),
                    "url": e.get("URL"), "pay": e.get("PAY_YN")} for e in (c.get("EVENT_STTS") or [])][:8],
    }


def save(out, kind, now, rows):
    path = Path(out) / kind / now.strftime("%Y/%m/%d") / f"{now:%H%M}.json.gz"
    path.parent.mkdir(parents=True, exist_ok=True)
    body = {"collected_at": now.isoformat(timespec="seconds"), "rows": rows}
    with gzip.open(path, "wt", encoding="utf-8") as f:
        json.dump(body, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {kind}: {len(rows)}곳 -> {path}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--city", choices=["auto", "yes", "no"], default="auto",
                    help="전체 citydata도 받을지. auto는 정각·30분 회차에만")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()

    key = os.environ.get("SEOUL_API_KEY")
    if not key:
        sys.exit("SEOUL_API_KEY 환경변수가 없다")
    places = json.loads((ROOT / "places" / "places.json").read_text(encoding="utf-8"))
    codes = [p["code"] for p in places]
    now = datetime.now(KST).replace(second=0, microsecond=0)

    t0 = time.time()
    with ThreadPoolExecutor(a.workers) as ex:
        got = list(ex.map(lambda c: fetch(key, "citydata_ppltn", c), codes))
    rows = [slim_ppltn(g) for g in got if g]
    save(a.out, "ppltn", now, rows)
    print(f"  인구 {len(rows)}/{len(codes)}곳, {time.time() - t0:.0f}초")

    do_city = a.city == "yes" or (a.city == "auto" and now.minute % 30 < 10)
    if do_city:
        t0 = time.time()
        with ThreadPoolExecutor(a.workers) as ex:
            got = list(ex.map(lambda c: fetch(key, "citydata", c), codes))
        crow = [slim_city(g) for g in got if g]
        save(a.out, "city", now, crow)
        print(f"  전체 {len(crow)}/{len(codes)}곳, {time.time() - t0:.0f}초")

    # 절반도 못 받았으면 실패로 끝내서 Actions 화면에 빨간불이 들어오게 한다
    if len(rows) < len(codes) / 2:
        sys.exit(f"인구 데이터를 {len(rows)}곳밖에 못 받았다")


if __name__ == "__main__":
    main()
