#!/usr/bin/env python3
"""앱 아이콘(1024×1024)과 스플래시를 그린다.

보라색 바탕 위에 글자 타일 넷: W·o·r, 그리고 마지막 글자는 가려진 주황 타일.
사용법: python3 scripts/icon.py <굵은 한글 글꼴 파일, 예: Pretendard-Black.otf>
"""
import pathlib
import sys
from PIL import Image, ImageDraw, ImageFont

TOP, BOTTOM, HOT, WHITE, PAPER = (104, 84, 255), (52, 33, 190), (255, 84, 54), (255, 255, 255), (243, 242, 251)
INK = (46, 30, 170)
S = 4  # 슈퍼샘플링
N = 1024 * S
FONT = sys.argv[1] if len(sys.argv) > 1 else "Pretendard-Black.otf"


def icon():
    # 대각선 그라데이션 바탕
    ramp = Image.linear_gradient("L").resize((2 * N, 2 * N)).rotate(-45, resample=Image.BICUBIC)
    ramp = ramp.crop((N // 2, N // 2, N // 2 + N, N // 2 + N))  # 가운데만 잘라 모서리까지 매끄럽게
    img = Image.composite(Image.new("RGB", (N, N), BOTTOM), Image.new("RGB", (N, N), TOP), ramp)
    d = ImageDraw.Draw(img)

    tile, gap, radius = 330 * S, 44 * S, 76 * S
    left = (N - 2 * tile - gap) / 2
    font = ImageFont.truetype(FONT, 230 * S)
    for k, ch in enumerate("Word"):
        x, y = left + (k % 2) * (tile + gap), left + (k // 2) * (tile + gap)
        hidden = k == 3
        # 타일 아래 그림자
        d.rounded_rectangle([x, y + 18 * S, x + tile, y + tile + 18 * S], radius, fill=(38, 22, 150))
        d.rounded_rectangle([x, y, x + tile, y + tile], radius, fill=HOT if hidden else WHITE)
        if hidden:  # 가려진 글자: 점 셋
            step, dot = 78 * S, 26 * S
            for j in (-1, 0, 1):
                cx, cy = x + tile / 2 + j * step, y + tile / 2
                d.ellipse([cx - dot, cy - dot, cx + dot, cy + dot], fill=WHITE)
        else:
            d.text((x + tile / 2, y + tile / 2 - 6 * S), ch, font=font, fill=INK, anchor="mm")
    return img.resize((1024, 1024), Image.LANCZOS)


root = pathlib.Path(__file__).resolve().parent.parent
assets = root / "ios/App/App/Assets.xcassets"
mark = icon()
mark.save(assets / "AppIcon.appiconset/AppIcon-512@2x.png")
splash = Image.new("RGB", (2732, 2732), PAPER)
small = mark.resize((512, 512), Image.LANCZOS)
mask = Image.new("L", (512, 512), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, 511, 511], radius=114, fill=255)
splash.paste(small, ((2732 - 512) // 2, (2732 - 512) // 2), mask)
for f in (assets / "Splash.imageset").glob("*.png"):
    splash.save(f)
public = root / "public"
mark.resize((512, 512), Image.LANCZOS).save(public / "icon-512.png")
mark.resize((180, 180), Image.LANCZOS).save(public / "apple-touch-icon.png")
print("아이콘과 스플래시를 그렸습니다")
