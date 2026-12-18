# 지금 나가도 될까? — 서울 나들이 타이밍

서울시 실시간 도시데이터로 주요 121곳의 지금 혼잡도, 날씨, 초미세먼지를 한 화면에 보여주는 사이트.
사이트: https://seoul-nadeuli.pages.dev

서울시 API는 '지금'만 알려주고 지난 기록은 남겨주지 않는다. 그래서 10분마다 직접 받아서 `data` 브랜치에 쌓고 있고,
이 기록이 쌓이면 "평소 같은 요일·시간보다 몇 % 많은지"와 서울시 예측이 얼마나 맞았는지를 따져볼 생각이다.

## 구조

```
GitHub Actions (10분마다)
  collector/collect.py   121곳 인구·혼잡도(매번) + 날씨·상권·교통(30분마다) 수집 → data 브랜치에 gzip JSON
  site/build_data.py     쌓인 기록 → now.json / today.json / usual.json
  site/public/           정적 화면 (Leaflet 지도 + 직접 그린 SVG 차트)
  → GitHub Pages 배포
```

- 인증키는 저장소 Secrets(`SEOUL_API_KEY`)에만 있다.
- 서울시 서버는 121곳을 한꺼번에 부르면 일부가 ERROR-500으로 돌아와서 동시 호출을 6개로 줄이고 재시도한다.
- 장소 목록과 영역은 서울시가 준 xlsx·shapefile을 `places/build_places.py`로 변환한 것이다.

## 나들이 점수

혼잡도 60점(여유 60 / 보통 45 / 약간 붐빔 25 / 붐빔 8) + 날씨 25점(비·눈, 기온) + 초미세먼지 15점.
대충 정한 가중치라서 기록이 쌓이면 다시 손볼 예정.

## 데이터 출처

서울 열린데이터광장 [서울시 실시간 도시데이터](https://data.seoul.go.kr/dataList/OA-21285/A/1/datasetView.do) (공공누리 1유형)

## 만든 사람

© 2026 필이. 기획·분석·개발. 문의: ykp0680@gmail.com
서울시 데이터는 공공누리 1유형, 지도는 국토교통부 브이월드를 출처로 표시해 사용합니다.
