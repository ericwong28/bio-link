# 合成桌面视频：俯视 40° 的相机在桌面上方平移/靠近，朝向不变（与注入的 IMU 数据一致）。桌面红点 = 真值
import numpy as np, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter
rng = np.random.default_rng(7); N = 2048; W, H, F = 720, 960, 758.0; PITCH = np.radians(-45)
g = np.zeros((N, N, 3), np.float32) + np.array([176, 138, 98])
yy, xx = np.mgrid[0:N, 0:N]; g += (np.sin(xx / 9 + 3 * np.sin(yy / 160)) * 7)[..., None] + rng.normal(0, 7, (N, N, 1))
im = Image.fromarray(np.clip(g, 0, 255).astype('uint8')); d = ImageDraw.Draw(im)
for _ in range(650):  # 散落的纸片/文具，提供特征点
    x, y = rng.integers(0, N, 2); s = int(rng.integers(10, 60)); c = tuple(int(v) for v in rng.integers(20, 235, 3)); c = (c[0] // 2, c[1], c[2])
    d.rectangle([x, y, x + s, y + int(s * rng.uniform(.3, 1.4))], fill=c) if rng.random() < .6 else d.ellipse([x, y, x + s, y + s], fill=c)
c = N // 2; d.ellipse([c - 60, c - 60, c + 60, c + 60], fill=(235, 235, 230)); d.ellipse([c - 17, c - 17, c + 17, c + 17], fill=(255, 0, 0))
im = im.filter(ImageFilter.GaussianBlur(.8)); SIZE = 3.2  # 贴图边长(单位: 与相机高度同尺度)
R = np.array([[1, 0, 0], [0, np.cos(PITCH), -np.sin(PITCH)], [0, np.sin(PITCH), np.cos(PITCH)]])  # cam→world, 看向 -z
def frame(cam):
    # 图像像素 → 桌面(y=0) → 贴图像素 的单应
    Kinv = np.array([[1 / F, 0, -W / 2 / F], [0, -1 / F, H / 2 / F], [0, 0, -1]]); D = R @ Kinv
    M = np.array([-cam[1] * D[0] + cam[0] * D[1], -cam[1] * D[2] + cam[2] * D[1], D[1]]); s = N / SIZE
    A = np.array([[s, 0, N / 2], [0, s, N / 2], [0, 0, 1]]) @ M; A /= A[2, 2]
    return im.transform((W, H), Image.PERSPECTIVE, A.flatten()[:8], Image.BILINEAR, fillcolor=(150, 140, 130))
T = 14; FPS = 30; p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-pix_fmt', 'yuvj420p', '-c:v', 'mjpeg', '-q:v', '3', sys.argv[1]], stdin=subprocess.PIPE)
for i in range(T * FPS):
    a = 2 * np.pi * i / (T * FPS); cam = np.array([0.33 * np.sin(a), 1 - 0.13 * (1 - np.cos(2 * a)) / 2, 1.02 + 0.12 * np.sin(2 * a)]); p.stdin.write(frame(cam).tobytes())
p.stdin.close(); p.wait()
