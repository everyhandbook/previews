# -*- coding: utf-8 -*-
"""
첫 화면 QGIS 사진(assets/webapps/qgis-boundary.jpg)에서 「펜 도면 같은 선화」 한 장을 뽑는다.

결과
  assets/ink/qgis-boundary-ink.png   900x1392 투명 RGBA. 선의 진하기는 alpha에, 선의 종류는 색에 담는다.
      - 주황(사진의 경계선 색 그대로)  : AI가 그은 경계 다각형. alpha 255
      - 옅은 주황(alpha 낮음)          : 다각형 안쪽 물감(옅은 칠)
      - 청록                           : 지적 경계 같은 청록 선
      - 무채색(먹)                     : 흰 선·축척·건물 윤곽·숲 가장자리·밭고랑·나무 갓
      - 번호 원                        : 흰 바탕·검은 테두리·숫자(사진의 번호 원과 같은 모양)
    어두운 화면에서는 ink-qgis.js가 먹 화소만 밝은 먹색으로 바꿔 쓴다(번호 원은 그대로, 별도 판 없음).
  assets/ink/qgis-boundary-geom.js   붓 경로에 쓰는 다각형 꼭짓점·번호 위치(0~1 정규화 좌표)

원본 사진은 읽기만 한다. 실행: python tools/ink-plate/make_qgis_ink_plate.py (레포 최상위에서)
필요: numpy, opencv-contrib-python(cv2.ximgproc 세선화), Pillow. 사이트 실행에는 필요 없는 제작 도구다
미리보기: python tools/ink-plate/make_qgis_ink_plate.py <미리보기.png>  (밝은 판 | 어두운 판 | 원본 사진)
"""
import json, os, sys
import numpy as np
import cv2

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'assets', 'webapps', 'qgis-boundary.jpg')
OUT_DIR = os.path.join(ROOT, 'assets', 'ink')
PREVIEW = sys.argv[1] if len(sys.argv) > 1 else None   # 선택: 미리보기 PNG 경로(레포 밖)

im = cv2.imread(SRC)
H, W = im.shape[:2]
hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV).astype(np.int32)
Hh, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
L = lab[..., 0] / 255.0
rng = np.random.default_rng(7)

def k(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))

def drop_small(mask, min_area):
    n, lbl, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    keep = np.zeros(n, bool); keep[1:] = st[1:, cv2.CC_STAT_AREA] >= min_area
    return keep[lbl]

# ───── 1. 색 분리 ─────
orange = (Hh >= 5) & (Hh <= 22) & (S >= 140) & (V >= 170)
cyan = (Hh >= 78) & (Hh <= 95) & (S >= 120) & (V >= 170)
white = (S <= 45) & (V >= 205)
ORANGE_RGB = tuple(int(v) for v in np.median(im[orange], 0)[::-1])
CYAN_RGB = tuple(int(v) for v in np.median(im[cyan], 0)[::-1])

# 흰 덩어리(지붕·번호 원·축척 상자)와 가는 흰 선을 나눈다: 5px 열림으로 남는 것이 덩어리
blobs = cv2.morphologyEx(white.astype(np.uint8), cv2.MORPH_OPEN, k(5)).astype(bool)
blobs = drop_small(blobs, 60)
blobs_d = cv2.dilate(blobs.astype(np.uint8), k(5)).astype(bool)
white_line = white & ~blobs_d
white_line = drop_small(white_line, 40)

# 번호 원(둥글고 지름 30~40px)과 축척 상자(왼쪽 아래 넓은 직사각형)
labels, scalebox = [], None
n, lbl, st, cen = cv2.connectedComponentsWithStats(blobs.astype(np.uint8), 8)
for i in range(1, n):
    x, y, w, h, a = st[i]
    if 26 <= w <= 44 and 26 <= h <= 44 and a / (w * h) > 0.6:
        labels.append((float(cen[i][0]), float(cen[i][1]), (w + h) / 4.0))
    elif x < W * 0.3 and y > H * 0.85 and w > 100 and a / (w * h) > 0.75:
        scalebox = (x, y, w, h)
# 원 속 숫자는 왼→오가 아니라 글자 모양으로 정해야 하지만, 이 사진은 번호 위치가 고정이라 위치로 붙인다
#   ① 위쪽 둥근 부분, ② 목, ④ 왼쪽 바깥, ③ 꼬리 아래
by_y = sorted(labels, key=lambda c: c[1])          # y 순서: ①, ②, ④, ③
assert len(by_y) == 4, f'번호 원 {len(by_y)}개'
named = {1: by_y[0], 2: by_y[1], 4: by_y[2], 3: by_y[3]}

# ───── 2. 경계 다각형: 다각형 속의 반투명 주황 칠(색상 5~33)로 잡는다 ─────
#   선만으로 잡으면 번호 원 ②·③이 선을 덮은 곳에서 새고, 좁은 꼬리가 닫힘 연산에 막힌다
fill = (Hh >= 5) & (Hh <= 33) & (S >= 80)
m = cv2.morphologyEx(fill.astype(np.uint8), cv2.MORPH_CLOSE, k(7))
m = cv2.morphologyEx(m, cv2.MORPH_OPEN, k(5))
n, lbl, st, _ = cv2.connectedComponentsWithStats(m, 8)
region = (lbl == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
f = region.copy(); ff = np.zeros((H + 2, W + 2), np.uint8)
cv2.floodFill(f, ff, (0, H // 2), 2)
region = (f != 2).astype(np.uint8)                 # 구멍(번호 원) 메우기
region = cv2.erode(region, k(3))                   # 선 바깥 가장자리 → 선 중심
cs, _ = cv2.findContours(region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
poly = max(cs, key=cv2.contourArea)
poly = cv2.approxPolyDP(poly, 1.0, True)[:, 0, :].astype(np.float64)
region_full = np.zeros((H, W), np.uint8)
cv2.fillPoly(region_full, [poly.astype(np.int32)], 1)

# ───── 3. 색 선·번호·지붕을 지운 사진(바탕만) ─────
lines_all = cv2.dilate((orange | cyan | white).astype(np.uint8), k(9))
clean = cv2.inpaint(im, lines_all, 5, cv2.INPAINT_TELEA)
Lc = cv2.cvtColor(clean, cv2.COLOR_BGR2LAB)[..., 0].astype(np.float32) / 255.0
keep_out = cv2.dilate((orange | cyan | white_line | blobs).astype(np.uint8), k(11)).astype(bool)
inside = cv2.dilate(region_full, k(7)).astype(bool)   # 다각형 안은 옅은 주황 칠만 둔다

def dog(img, s1, s2):
    return cv2.GaussianBlur(img, (0, 0), s1) - cv2.GaussianBlur(img, (0, 0), s2)

RIDGE_T = float(os.environ.get('INK_RIDGE_T', '0.02'))   # 밝은 둑 능선 임계값
STRIPE_T = float(os.environ.get('INK_STRIPE_T', '0.005'))  # 줄무늬 밭 판정(고랑 응답 밀도)
# 숲 지시자: 거친 축척(DoG 4/8)의 명암 변화 세기. 나무 갓 그늘이 있는 숲은 0.009 이상, 밭·논 안쪽은 0.003 이하로
# 고정 임계값 하나로 갈린다(12/8 실측: 숲 6곳 0.009~0.023, 위쪽 밭 0.002~0.003, 왼쪽 아래 논 0.001~0.002).
# 예전의 「어두운 점 밀도 + 백분위」 판정은 왼쪽 아래 논까지 숲으로 잡아 논 위에 나무 갓 기호가 찍혔다
# 밭고랑 원응답: 고랑 방향(왼위→오른아래)으로 맞춘 Gabor 필터. 평행한 가는 줄에만 반응한다(숲 판정에도 쓴다)
fur = np.zeros_like(Lc)
for th in np.deg2rad([118, 122, 126]):
    kern = cv2.getGaborKernel((21, 21), 2.5, th, 7.0, 0.3, 0, ktype=cv2.CV_32F)
    kern -= kern.mean(); kern /= np.abs(kern).sum()
    fur = np.maximum(fur, cv2.filter2D(-Lc, cv2.CV_32F, kern))
energy = cv2.GaussianBlur(np.abs(dog(Lc, 4.0, 8.0)), (0, 0), 12)
# 줄무늬 밭도 거친 축척 변화가 커서 숲처럼 보인다 → 고랑 응답이 모인 곳은 뺀다
stripes = cv2.GaussianBlur(np.maximum(fur, 0), (0, 0), 12)
forest = ((energy > 0.008) & (stripes < STRIPE_T)).astype(np.uint8)
forest = cv2.morphologyEx(forest, cv2.MORPH_OPEN, k(71))     # 논 사이 풀밭 길(폭 40~60px)·좁은 나무줄은 숲으로 치지 않는다
forest = cv2.morphologyEx(forest, cv2.MORPH_CLOSE, k(41))
forest = drop_small(forest, 45000)                            # 건물 옆 작은 덩어리 제외
forest_soft = cv2.GaussianBlur(forest.astype(np.float32), (0, 0), 6)

# ───── 4. 펜 선 세 종류 ─────
# (1) 구조선: 평균 이동으로 나무 갓 질감을 평평하게 한 뒤 윤곽 → 밭 둑, 숲 가장자리, 길.
#     숲 속의 구불구불한 짧은 윤곽은 잡음이라, 숲 안에서는 긴 것만 남긴다
ms = cv2.pyrMeanShiftFiltering(clean, 12, 18, maxLevel=2)
g = cv2.GaussianBlur(cv2.cvtColor(ms, cv2.COLOR_BGR2GRAY), (0, 0), 1.5)
ed = cv2.Canny(g, 18, 40) > 0
# 밝은 둑·길은 Canny가 양쪽 가장자리를 둘 다 잡아 이중선이 된다. 밝은 능선(DoG 1.5/3)으로 둑을 따로 찾아
# 가운데 한 줄만 긋고, 그 띠 안의 Canny 가장자리는 지운다(숲 밖에서만)
ridge_raw = (dog(Lc, 1.5, 3.0) > RIDGE_T) & ~forest & ~keep_out & ~inside
ridge_raw = drop_small(ridge_raw, 80)
ridge = cv2.ximgproc.thinning(ridge_raw.astype(np.uint8) * 255) > 0
ridge = drop_small(ridge, 30)
ed &= ~cv2.dilate(ridge_raw.astype(np.uint8), k(7)).astype(bool)
ed &= ~keep_out & ~inside
n, lbl, st, _ = cv2.connectedComponentsWithStats(ed.astype(np.uint8), 8)
fshare = np.bincount(lbl.ravel(), weights=forest.ravel().astype(np.float64), minlength=n) / np.maximum(st[:, cv2.CC_STAT_AREA], 1)
need = np.where(fshare > 0.5, 260, 45)
keep = st[:, cv2.CC_STAT_AREA] >= need; keep[0] = False
ed = keep[lbl] | ridge
structure = cv2.GaussianBlur(cv2.dilate(ed.astype(np.uint8), k(2)).astype(np.float32), (0, 0), 0.6)

# (2) 밭고랑: 고랑이 실제로 모인 밭에서만 쓴다(논 사이 길·도로 가장자리의 줄 무늬는 빼고)
fields = cv2.morphologyEx((stripes > 0.0038).astype(np.uint8), cv2.MORPH_OPEN, k(71))   # 도로처럼 좁은 줄무늬 띠는 밭이 아니다
fields = drop_small(fields, 20000)
# 흰 선(지도의 도로 경계)을 품은 줄무늬 덩어리는 밭이 아니라 도로·마당이다(12/8 실측: 도로 쪽 460px, 밭 두 곳 0px)
n, lbl, st, _ = cv2.connectedComponentsWithStats(fields.astype(np.uint8), 8)
on_road = np.bincount(lbl.ravel(), weights=white_line.ravel().astype(np.float64), minlength=n) >= 100
on_road[0] = True
fields = ~on_road[lbl]
field_soft = cv2.GaussianBlur(fields.astype(np.float32), (0, 0), 8) * np.clip((stripes - 0.0034) / 0.0012, 0, 1) * (1 - forest_soft)
fur *= field_soft
t_hi = np.percentile(fur[~forest], 93)
fur = np.clip((fur - 0.55 * t_hi) / (0.6 * t_hi), 0, 1)
fur_m = drop_small(fur > 0.3, 40)
fur = np.where(fur_m, fur, 0)
fur[keep_out | inside] = 0

# (3) 나무 갓: 사진에서 나무 갓 꼭대기(밝은 점)를 찾아, 지도 도법처럼 열린 작은 호로 하나씩 그린다(숲 안에서만)
Ls = cv2.GaussianBlur(Lc, (0, 0), 3.0)
peak = (Ls >= cv2.dilate(Ls, k(15))) & cv2.erode(forest.astype(np.uint8), k(11)).astype(bool) & ~keep_out & ~inside   # 숲 가장자리 안쪽만
peak &= (Ls - cv2.GaussianBlur(Lc, (0, 0), 9)) > 0.006
ys, xs = np.nonzero(peak)
order = rng.permutation(len(xs))
taken = np.zeros((H // 8 + 2, W // 8 + 2), bool)
crowns = []
for i in order:
    x, y = xs[i], ys[i]
    gx, gy = x // 8, y // 8
    if taken[max(gy - 1, 0):gy + 2, max(gx - 1, 0):gx + 2].any():
        continue                           # 이웃 갓과 너무 가까우면 건너뛴다(약 14px 간격)
    taken[gy, gx] = True
    r = 4.5 + 3.0 * rng.random()
    a0 = rng.uniform(0, 2 * np.pi); span = rng.uniform(4.0, 5.2)   # 230~300도만 그린 열린 호
    t = np.linspace(a0, a0 + span, 24)
    crowns.append(np.c_[x + r * np.cos(t), y + r * 0.9 * np.sin(t)])

# ───── 5. 판 조립 ─────
INK = (28, 28, 26)   # 밝은 판 먹색(어두운 판은 JS가 바꾼다)
rgb = np.zeros((H, W, 3), np.float32)
alpha = np.zeros((H, W), np.float32)

def lay(a_layer, color):
    """위에 덧칠(source-over). a_layer는 0~255"""
    global rgb, alpha
    a = np.clip(a_layer, 0, 255) / 255.0
    A0 = alpha / 255.0
    Aout = a + A0 * (1 - a)
    c = np.array(color, np.float32)
    num = c * a[..., None] + rgb * (A0 * (1 - a))[..., None]
    rgb = np.where(Aout[..., None] > 0, num / np.maximum(Aout, 1e-6)[..., None], rgb)
    alpha = Aout * 255

def stroke(polys, thick, closed=False, scale=4):
    """선을 4배 크기에서 그려 줄여 부드러운 가장자리를 얻는다"""
    big = np.zeros((H * scale, W * scale), np.uint8)
    for p in polys:
        pts = (np.asarray(p, np.float64) * scale).round().astype(np.int32)
        cv2.polylines(big, [pts], closed, 255, max(1, int(round(thick * scale))), cv2.LINE_AA)
    return cv2.resize(big, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32)

lay(stroke(crowns, 1.05) * 0.5, INK)   # 나무 갓 기호(가장 옅게)
lay(fur * 120, INK)            # 밭고랑
lay(np.clip(structure * 1.2, 0, 1) * 165, INK)   # 구조선
if os.environ.get('INK_DEBUG'):
    cv2.imwrite(os.environ['INK_DEBUG'], np.hstack([(forest * 255).astype(np.uint8), (fur * 255).astype(np.uint8), (stroke(crowns, 1.05)).astype(np.uint8), (structure.clip(0, 1) * 255).astype(np.uint8)]))
# (다) 건물 지붕 윤곽(번호 원·축척 상자 제외)
roof = blobs.copy()
for (cx, cy, r) in labels:
    cv2.circle(roof.view(np.uint8), (int(cx), int(cy)), int(r + 4), 0, -1)
if scalebox:
    x, y, w, h = scalebox; roof[y - 4:y + h + 4, x - 4:x + w + 4] = False
roof = drop_small(roof, 120).astype(np.uint8)
rcs, _ = cv2.findContours(roof, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
rcs = [cv2.approxPolyDP(c, 2.0, True)[:, 0, :] for c in rcs if cv2.contourArea(c) > 120]
lay(stroke(rcs, 1.3, True) * 0.75, INK)
# (라) 흰 선 → 먹 선
wl = cv2.GaussianBlur(white_line.astype(np.float32), (0, 0), 0.6)
lay(np.clip(wl * 1.4, 0, 1) * 200, INK)
# (마) 청록 선
cy_ = cv2.GaussianBlur(cyan.astype(np.float32), (0, 0), 0.6)
lay(np.clip(cy_ * 1.5, 0, 1) * 225, CYAN_RGB)
# (바) 축척: 검은 막대와 「20 m」 글자만
if scalebox:
    x, y, w, h = scalebox
    sub = (V[y:y + h, x:x + w] < 110).astype(np.float32)
    a = np.zeros((H, W), np.float32); a[y:y + h, x:x + w] = cv2.GaussianBlur(sub, (0, 0), 0.5)
    lay(np.clip(a * 1.3, 0, 1) * 210, INK)
# (사) 다각형 안 옅은 물감 → 경계선
wash = cv2.GaussianBlur(region_full.astype(np.float32), (0, 0), 1.5) * 36
lay(wash, ORANGE_RGB)
lay(stroke([poly], 2.3, True), ORANGE_RGB)
# (아) 번호 원: 흰 바탕 + 테두리 + 숫자 — 사진의 번호 원과 같은 모양(JS도 이 색을 바꾸지 않는다).
#   바탕을 비워 두면 어두운 화면에서 밝은 숫자가 사진의 흰 원판과 겹치는 순간 회색 덩어리로 뭉개진다
for num, (cx, cy, r) in named.items():
    yy, xx = np.mgrid[0:H, 0:W]
    disc = cv2.GaussianBlur(((xx - cx) ** 2 + (yy - cy) ** 2 < (r - 1.2) ** 2).astype(np.float32), (0, 0), 0.7)
    lay(disc * 255, (255, 255, 255))
    ring = stroke([np.c_[cx + (r - 0.8) * np.cos(t), cy + (r - 0.8) * np.sin(t)] for t in [np.linspace(0, 2 * np.pi, 90)]], 1.5, True)
    lay(ring * 0.92, INK)
    x0, y0, rr = int(cx - r), int(cy - r), int(2 * r + 1)
    sub = V[y0:y0 + rr, x0:x0 + rr] < 120
    yy, xx = np.mgrid[y0:y0 + rr, x0:x0 + rr]
    sub &= (xx - cx) ** 2 + (yy - cy) ** 2 < (r - 4) ** 2
    a = np.zeros((H, W), np.float32); a[y0:y0 + rr, x0:x0 + rr] = cv2.GaussianBlur(sub.astype(np.float32), (0, 0), 0.5)
    lay(np.clip(a * 1.3, 0, 1) * 235, INK)

os.makedirs(OUT_DIR, exist_ok=True)
plate = np.dstack([rgb.round().clip(0, 255), alpha.round().clip(0, 255)]).astype(np.uint8)
plate[alpha < 6] = 0      # 거의 안 보이는 화소는 비워 JS 순회 수를 줄인다
# 256색 팔레트 PNG로 저장(약 360KB → 90KB). 선 종류는 색으로 가르므로 팔레트로 줄여도 갈래가 섞이지 않는다
from PIL import Image
pal = Image.fromarray(plate, 'RGBA').quantize(256, method=Image.Quantize.FASTOCTREE)
pal.save(os.path.join(OUT_DIR, 'qgis-boundary-ink.png'), optimize=True)
plate = np.array(pal.convert('RGBA'))

# ───── 6. 붓 경로용 도형 ─────
# 시작점: ① 위쪽 둥근 부분의 꼭대기, 끝점: ③ 아래 꼬리 끝. 둘레를 두 갈래로 나눠 함께 내려간다
top = int(np.argmin(np.hypot(poly[:, 0] - named[1][0], poly[:, 1] - 0)))
bot = int(np.argmax(poly[:, 1]))
geom = {
    'w': W, 'h': H,
    'poly': [[round(x / W, 4), round(y / H, 4)] for x, y in poly],
    'start': top, 'end': bot,
    'labels': {str(k): [round(c[0] / W, 4), round(c[1] / H, 4), round(c[2] / W, 4)] for k, c in named.items()},
    'orange': ORANGE_RGB, 'cyan': CYAN_RGB, 'ink': INK,
}
with open(os.path.join(OUT_DIR, 'qgis-boundary-geom.js'), 'w', encoding='utf-8', newline='\n') as f:
    f.write('// tools/ink-plate/make_qgis_ink_plate.py가 만든 파일. 손으로 고치지 않는다\n')
    f.write('// 경계 다각형 꼭짓점(0~1, 사진 기준), 붓 시작·끝 꼭짓점 번호, 번호 원 [x, y, 반지름]\n')
    f.write('export const GEOM = ' + json.dumps(geom, ensure_ascii=False, separators=(',', ':')) + ';\n')

print('poly', len(poly), 'labels', {k: tuple(round(v) for v in c) for k, c in named.items()}, 'scalebox', scalebox)
print('orange', ORANGE_RGB, 'cyan', CYAN_RGB, 'inked px', int((plate[..., 3] > 0).sum()), 'of', W * H, 'png bytes', os.path.getsize(os.path.join(OUT_DIR, 'qgis-boundary-ink.png')))

if PREVIEW:
    def comp(bg, recolor=None):
        p = plate.astype(np.float32)
        c = p[..., :3].copy()
        if recolor is not None:
            mx, mn = c.max(-1), c.min(-1)
            neutral = (mx - mn) < 30
            c[neutral] = recolor
            cyanish = (c[..., 1] > c[..., 0] + 40) & (c[..., 2] > c[..., 0] + 40)
        a = p[..., 3:4] / 255
        return (c * a + np.array(bg, np.float32) * (1 - a)).astype(np.uint8)
    light = comp((242, 242, 242)); dark = comp((22, 26, 34), (242, 241, 237))
    side = np.hstack([light, np.full((H, 12, 3), 255, np.uint8), dark, np.full((H, 12, 3), 255, np.uint8), im[..., ::-1]])
    cv2.imwrite(PREVIEW, cv2.cvtColor(side, cv2.COLOR_RGB2BGR))
