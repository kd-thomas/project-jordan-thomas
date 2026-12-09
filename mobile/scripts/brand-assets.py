"""Builds every JORDAN app icon and splash screen from the approved media-kit
logos (assets/media-kit/logos). Night design: the white roadway J on a deep
night tile; splash is the reversed wordmark on the night ground.

Run from the repository root:  python3 mobile/scripts/brand-assets.py
Needs Pillow and NumPy.
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
LOGOS = ROOT / "assets/media-kit/logos"
NIGHT = (6, 8, 12)


def white_mark():
    # The blue J and road become white; the white lane dashes become see-through;
    # the orange cone keeps its color. Same artwork, reversed for a dark ground.
    a = np.array(Image.open(LOGOS / "jordan-mark.png").convert("RGBA")).astype(float)
    r, g, b, al = (a[:, :, i] for i in range(4))
    orange = (r > b + 60) & (r > 150)
    whiteness = np.clip((np.minimum(np.minimum(r, g), b) - 110) / 120, 0, 1)
    out = np.zeros_like(a)
    for c, ch in enumerate((r, g, b)):
        out[:, :, c] = np.where(orange, ch, 255)
    out[:, :, 3] = np.where(orange, al, al * (1 - whiteness))
    im = Image.fromarray(out.astype("uint8"))
    return im.crop(im.getbbox())


def wordmark():
    # Reversed wordmark without the tagline lines.
    a = np.array(Image.open(LOGOS / "jordan-reversed.png").convert("RGBA"))
    a[465:, 525:, 3] = 0
    im = Image.fromarray(a)
    return im.crop(im.getbbox())


def night(size):
    w, h = size
    y, x = np.mgrid[0:h, 0:w]
    d = np.clip(np.sqrt((x / w - .25) ** 2 + (y / h - .1) ** 2 * (h / w) ** 2) / 1.05, 0, 1)
    a = np.zeros((h, w, 4))
    for c, (top, edge) in enumerate(zip((30, 62, 120), NIGHT)):
        a[:, :, c] = top * (1 - d) + edge * d
    a[:, :, 3] = 255
    return Image.fromarray(a.astype("uint8"))


def place(canvas, art, scale):
    art = art.copy()
    art.thumbnail((int(canvas.width * scale), int(canvas.height * scale)), Image.LANCZOS)
    canvas.alpha_composite(art, ((canvas.width - art.width) // 2, (canvas.height - art.height) // 2))
    return canvas


def icon(size, scale=.68):
    return place(night((size, size)), MARK, scale)


def save_rgb(im, path, size=None):
    im = im.resize((size, size), Image.LANCZOS) if size else im
    path.parent.mkdir(parents=True, exist_ok=True)
    im.convert("RGB").save(path)


def masked(im, shape):
    m = Image.new("L", im.size, 0)
    if shape == "circle":
        ImageDraw.Draw(m).ellipse((0, 0, im.width - 1, im.height - 1), fill=255)
    else:
        ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), int(im.width * .2), fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im, (0, 0), m)
    return out


def splash(w, h):
    canvas = Image.new("RGBA", (w, h), NIGHT + (255,))
    glow = night((w, h))
    canvas = Image.blend(canvas, glow, .55)
    art = WORD.copy()
    art.thumbnail((int(min(w, h) * .55), int(min(w, h) * .55)), Image.LANCZOS)
    canvas.alpha_composite(art, ((w - art.width) // 2, (h - art.height) // 2))
    return canvas.convert("RGB")


MARK = white_mark()
WORD = wordmark()
big = icon(1024)

# Web and PWA
web = ROOT / "apps/worksite-link/icons"
save_rgb(big, web / "jordan-app-512.png", 512)
save_rgb(big, web / "jordan-app-192.png", 192)
save_rgb(big, web / "apple-touch-icon.png", 180)
save_rgb(icon(1024, .5), web / "jordan-maskable-512.png", 512)
masked(big, "rounded").resize((128, 128), Image.LANCZOS).save(web / "jordan-mark-128.png")
for s in (48, 72, 96, 128, 192, 256, 512):
    big.convert("RGB").resize((s, s), Image.LANCZOS).save(ROOT / f"mobile/icons/icon-{s}.webp", quality=92)

# Capacitor source images
res = ROOT / "mobile/resources"
save_rgb(big, res / "icon-only.png")
save_rgb(night((1024, 1024)), res / "icon-background.png")
place(Image.new("RGBA", (1024, 1024), (0, 0, 0, 0)), MARK, .46).save(res / "icon-foreground.png")
splash(2732, 2732).save(res / "splash.png")
splash(2732, 2732).save(res / "splash-dark.png")

# iOS
ios = ROOT / "mobile/ios/App/App/Assets.xcassets"
save_rgb(big, ios / "AppIcon.appiconset/AppIcon-512@2x.png")
for f in (ios / "Splash.imageset").glob("*.png"):
    splash(2732, 2732).save(f)

# Android
android = ROOT / "mobile/android/app/src/main/res"
for d in android.glob("mipmap-*dpi"):
    s = Image.open(d / "ic_launcher.png").width
    fg_size = Image.open(d / "ic_launcher_foreground.png").width
    masked(icon(1024), "rounded").resize((s, s), Image.LANCZOS).save(d / "ic_launcher.png")
    masked(icon(1024), "circle").resize((s, s), Image.LANCZOS).save(d / "ic_launcher_round.png")
    save_rgb(night((1024, 1024)), d / "ic_launcher_background.png", fg_size)
    place(Image.new("RGBA", (1024, 1024), (0, 0, 0, 0)), MARK, .62).resize((fg_size, fg_size), Image.LANCZOS).save(d / "ic_launcher_foreground.png")
for f in android.glob("drawable*/splash.png"):
    w, h = Image.open(f).size
    splash(w, h).save(f)
print("Brand assets written.")
