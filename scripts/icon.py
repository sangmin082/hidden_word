#!/usr/bin/env python3
"""앱 아이콘(1024×1024)과 스플래시를 그린다.

보라색 바탕 위에 95%쯤 찬 유사도 게이지(끝은 주황 점)와, 가운데 가려진 단어를 뜻하는 점 셋.
"""
import math
import pathlib
from PIL import Image, ImageDraw

TOP, BOTTOM, HOT, WHITE, PAPER = (104, 84, 255), (52, 33, 190), (255, 84, 54), (255, 255, 255), (243, 242, 251)
S = 4  # 슈퍼샘플링
N = 1024 * S


def icon():
    # 대각선 그라데이션 바탕
    ramp = Image.linear_gradient("L").resize((2 * N, 2 * N)).rotate(-45, resample=Image.BICUBIC)
    ramp = ramp.crop((N // 2, N // 2, N // 2 + N, N // 2 + N))  # 가운데만 잘라 모서리까지 매끄럽게
    img = Image.composite(Image.new("RGB", (N, N), BOTTOM), Image.new("RGB", (N, N), TOP), ramp)

    c, r, w = N / 2, 300 * S, 92 * S
    box = [c - r, c - r, c + r, c + r]
    # 게이지 바닥: 반투명 흰 고리
    track = Image.new("L", (N, N), 0)
    ImageDraw.Draw(track).ellipse(box, outline=56, width=w)
    img.paste(Image.new("RGB", (N, N), WHITE), (0, 0), track)

    d = ImageDraw.Draw(img)
    start, sweep = -90, 360 * 0.80  # 12시에서 시작해 시계 방향
    d.arc(box, start, start + sweep, fill=WHITE, width=w)
    mid = r - w / 2

    def cap(angle, color, radius):
        x, y = c + mid * math.cos(math.radians(angle)), c + mid * math.sin(math.radians(angle))
        d.ellipse([x - radius, y - radius, x + radius, y + radius], fill=color)

    cap(start, WHITE, w / 2)
    cap(start + sweep, WHITE, w / 2)
    cap(start + sweep + 30, HOT, w / 2 * 1.12)  # 95% 지점의 주황 점

    # 가려진 단어: 점 셋
    gap, dot = 108 * S, 40 * S
    for k in (-1, 0, 1):
        d.ellipse([c + k * gap - dot, c - dot, c + k * gap + dot, c + dot], fill=WHITE)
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
