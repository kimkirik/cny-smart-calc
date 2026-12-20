from PIL import Image, ImageDraw, ImageFont
import os

project_root = "/Volumes/lucahdd/Antigravity/cny-smart-calc"
public_dir = os.path.join(project_root, "public")
res_dir = os.path.join(project_root, "android", "app", "src", "main", "res", "mipmap-xxxhdpi")
os.makedirs(public_dir, exist_ok=True)
os.makedirs(res_dir, exist_ok=True)

font_paths = [
    "/System/Library/Fonts/AppleSDGothicNeo.ttc",
    "/System/Library/Fonts/Supplemental/AppleGothic.ttf",
]
font_path = next((p for p in font_paths if os.path.exists(p)), None)

def load_font(size):
    return ImageFont.truetype(font_path, size) if font_path else ImageFont.load_default()

# 1) 512x512 앱 아이콘
icon = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
d = ImageDraw.Draw(icon)
d.rounded_rectangle([0, 0, 512, 512], radius=108, fill=(29, 78, 216, 255))
d.rounded_rectangle([24, 24, 488, 488], radius=90, fill=(37, 99, 235, 255))

# 상단 디스플레이 카드
d.rounded_rectangle([64, 62, 448, 200], radius=34, fill=(239, 246, 255, 255))
d.text((92, 92), "¥ ⇄ ₩", fill=(30, 64, 175, 255), font=load_font(86))

# 하단 계산기 키패드 느낌 6개 블록
btn_colors = [
    (255, 255, 255, 245), (255, 255, 255, 245), (254, 226, 226, 255),
    (255, 255, 255, 245), (255, 255, 255, 245), (16, 185, 129, 255),
]
labels = ["7", "8", "¥", "4", "5", "="]
label_colors = [
    (15, 23, 42, 255), (15, 23, 42, 255), (220, 38, 38, 255),
    (15, 23, 42, 255), (15, 23, 42, 255), (255, 255, 255, 255),
]
for idx in range(6):
    r = idx // 3
    c = idx % 3
    x = 64 + c * 134
    y = 228 + r * 116
    d.rounded_rectangle([x, y, x + 116, y + 98], radius=24, fill=btn_colors[idx])
    d.text((x + 38, y + 20), labels[idx], fill=label_colors[idx], font=load_font(54))

icon.save(os.path.join(public_dir, "icon-512.png"))
icon.resize((192, 192), Image.Resampling.LANCZOS).save(os.path.join(public_dir, "icon-192.png"))
icon.save(os.path.join(res_dir, "ic_launcher.png"))

# 2) 1200x800 kirik-apps 포털용 썸네일
thumb = Image.new("RGB", (1200, 800), (15, 23, 42))
td = ImageDraw.Draw(thumb)

for y in range(0, 800, 4):
    ratio = y / 800
    r = int(24 + ratio * 10)
    g = int(52 + ratio * 38)
    b = int(130 - ratio * 45)
    td.rectangle([0, y, 1200, y + 4], fill=(r, g, b))

# 왼쪽 스마트폰 목업 카드
px, py, pw, ph = 85, 70, 410, 660
td.rounded_rectangle([px - 10, py - 10, px + pw + 10, py + ph + 10], radius=46, fill=(15, 23, 42), outline=(147, 197, 253), width=4)
td.rounded_rectangle([px, py, px + pw, py + ph], radius=38, fill=(244, 246, 249))

# 3개 통화 카드 미리보기
cards = [
    ("KRW 원", "₩ 49,930", (255, 255, 255), (15, 23, 42), (226, 232, 240)),
    ("CNY 위안", "¥ 250", (239, 246, 255), (37, 99, 235), (37, 99, 235)),
    ("USD 달러", "$ 37.20", (255, 255, 255), (15, 23, 42), (226, 232, 240)),
]
for i, (label, val, bg, fg, bd) in enumerate(cards):
    cy = py + 32 + i * 112
    td.rounded_rectangle([px + 22, cy, px + pw - 22, cy + 96], radius=18, fill=bg, outline=bd, width=3)
    td.text((px + 42, cy + 16), label, fill=(100, 116, 139), font=load_font(22))
    td.text((px + 185, cy + 38), val, fill=fg, font=load_font(36))

# 200위안 배지
td.rounded_rectangle([px + 22, py + 372, px + pw - 22, py + 414], radius=12, fill=(254, 243, 199), outline=(252, 211, 77), width=2)
td.text((px + 40, py + 381), "200+50 나눠 내면 약 1,498원 절약", fill=(146, 64, 14), font=load_font(20))

# 키패드 미니 그리드
for r in range(3):
    for c in range(4):
        kx = px + 22 + c * 93
        ky = py + 436 + r * 66
        kbg = (37, 99, 235) if (r == 2 and c == 3) else ((219, 234, 254) if c == 3 else (255, 255, 255))
        td.rounded_rectangle([kx, ky, kx + 82, ky + 56], radius=12, fill=kbg, outline=(226, 232, 240), width=1)

# 오른쪽 타이틀 영역
tx = 560
td.rounded_rectangle([tx, 145, tx + 350, 206], radius=30, fill=(253, 224, 71))
td.text((tx + 28, 158), "중국 여행 필수 계산기", fill=(15, 23, 42), font=load_font(30))

td.text((tx, 240), "위안화 똑똑", fill=(255, 255, 255), font=load_font(78))
td.text((tx, 336), "환율 계산기", fill=(147, 197, 253), font=load_font(78))

td.text((tx, 465), "KRW · CNY · USD 실시간 동시 환산", fill=(226, 232, 240), font=load_font(32))
td.text((tx, 520), "오프라인 캐시 · 사칙연산 · 빠른 금액", fill=(226, 232, 240), font=load_font(32))
td.text((tx, 575), "200元 수수료 절약 · 흥정 · N빵 · 지출장", fill=(253, 224, 71), font=load_font(32))

thumb.save(os.path.join(public_dir, "thumb.jpg"), quality=92)
print("Generated cny-smart-calc icons and thumbnail successfully!")
