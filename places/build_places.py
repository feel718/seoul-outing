"""서울시가 준 121곳 목록(xlsx)과 영역 shapefile을 사이트에서 쓰기 좋은 JSON 두 개로 바꾼다.

places.json        코드, 이름, 분류, 중심 좌표 (수집기·화면 공용)
places.geojson     영역 폴리곤 (화면 지도용, 좌표를 줄여서 가볍게)

한 번만 돌리면 되는 스크립트. 서울시가 장소를 바꾸면 다시 돌린다.
"""
import json
import sys
from pathlib import Path

import pandas as pd
import shapefile
from shapely.geometry import shape, mapping

xlsx, shp = sys.argv[1], sys.argv[2]
out = Path(__file__).parent

df = pd.read_excel(xlsx)
eng = dict(zip(df.AREA_CD, df.ENG_NM.str.strip()))

r = shapefile.Reader(shp, encoding="utf-8")
places, feats = [], []
for sr in r.iterShapeRecords():
    code, cat, name = sr.record
    geom = shape(sr.shape.__geo_interface__).buffer(0)
    c = geom.representative_point()  # 오목한 영역에서도 안쪽에 찍히는 점
    places.append({"code": code, "name": name, "eng": eng.get(code, ""), "category": cat,
                   "lat": round(c.y, 5), "lng": round(c.x, 5)})
    g = geom.simplify(0.00008, preserve_topology=True)
    gj = json.loads(json.dumps(mapping(g)), parse_float=lambda v: round(float(v), 5))
    feats.append({"type": "Feature", "properties": {"code": code}, "geometry": gj})

places.sort(key=lambda p: p["code"])
(out / "places.json").write_text(json.dumps(places, ensure_ascii=False, indent=1), encoding="utf-8")
(out / "places.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats},
                                               ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(places), "places")
