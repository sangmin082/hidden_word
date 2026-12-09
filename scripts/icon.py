#!/usr/bin/env python3
"""앱 아이콘(1024×1024)과 스플래시를 그린다: 유사도 막대 넷과 가려진 단어 한 줄."""
import pathlib
from PIL import Image, ImageDraw

CREAM, TEAL, AMBER, TRACK, INK = (244, 239, 230), (15, 118, 110), (217, 119, 6), (226, 217, 200), (29, 42, 47)
S = 4  # 슈퍼샘플링
N = 1024 * S


def icon():
    img = Image.new("RGB", (N, N), TEAL)
    d = ImageDraw.Draw(img)
    m = 150 * S
    d.rounded_rectangle([m, m, N - m, N - m], radius=110 * S, fill=CREAM)
    left, right = m + 90 * S, N - m - 90 * S
    h, gap = 76 * S, 58 * S
    top = (N - (4 * h + 3 * gap)) // 2
    for i, (frac, color) in enumerate([(0.42, TEAL), (0.63, TEAL), (0.92, AMBER)]):
        y = top + i * (h + gap)
        d.rounded_rectangle([left, y, right, y + h], radius=h // 2, fill=TRACK)
        d.rounded_rectangle([left, y, left + int((right - left) * frac), y + h], radius=h // 2, fill=color)
    # 가려진 단어: 점 다섯
    y = top + 3 * (h + gap) + h // 2
    step = (right - left) / 5
    for k in range(5):
        x = left + step * (k + 0.5)
        r = 30 * S
        d.ellipse([x - r, y - r, x + r, y + r], fill=INK)
    return img.resize((1024, 1024), Image.LANCZOS)


root = pathlib.Path(__file__).resolve().parent.parent
assets = root / "ios/App/App/Assets.xcassets"
mark = icon()
mark.save(assets / "AppIcon.appiconset/AppIcon-512@2x.png")
splash = Image.new("RGB", (2732, 2732), CREAM)
small = mark.resize((512, 512), Image.LANCZOS)
mask = Image.new("L", (512, 512), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, 511, 511], radius=112, fill=255)
splash.paste(small, ((2732 - 512) // 2, (2732 - 512) // 2), mask)
for f in (assets / "Splash.imageset").glob("*.png"):
    splash.save(f)
public = root / "public"
mark.resize((512, 512), Image.LANCZOS).save(public / "icon-512.png")
mark.resize((180, 180), Image.LANCZOS).save(public / "apple-touch-icon.png")
print("아이콘과 스플래시를 그렸습니다")
