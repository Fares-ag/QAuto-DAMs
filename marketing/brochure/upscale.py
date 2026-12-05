"""Enlarges the brochure photos 2x with Real-ESRGAN (x2plus), on the CPU.

    python -I marketing/brochure/upscale.py <RealESRGAN_x2plus.pth> <in.jpg> <out.jpg> [<in> <out> ...]

The weights (67 MB, BSD-3-Clause, not kept in the repo) come from
https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth
(SHA-256 49fafd45f8fd7aa8d31ab2a22d14d91b536c34494a5cfe31eb5d89c2fa266abb)
and are read with torch.load(weights_only=True). Needs torch, numpy, Pillow.

The result is mixed 4:1 with a plain Lanczos enlargement (BLEND), which keeps
the sharper edges and calms the over-drawn fine texture the network can add
(on the cover, the generated QR pattern).
"""
import sys
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

BLEND = 0.8  # share of the Real-ESRGAN result


class RDB(nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1)
        self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1)
        self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1)
        self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1)
        self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, nf, gc=32):
        super().__init__()
        self.rdb1, self.rdb2, self.rdb3 = RDB(nf, gc), RDB(nf, gc), RDB(nf, gc)

    def forward(self, x):
        return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x


class RRDBNet(nn.Module):
    """scale=2: the input is pixel-unshuffled by 2, then upsampled 4x."""

    def __init__(self, nf=64, nb=23, gc=32):
        super().__init__()
        self.conv_first = nn.Conv2d(12, nf, 3, 1, 1)
        self.body = nn.Sequential(*[RRDB(nf, gc) for _ in range(nb)])
        self.conv_body = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up1 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up2 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_hr = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_last = nn.Conv2d(nf, 3, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, inplace=True)

    def forward(self, x):
        feat = F.pixel_unshuffle(x, 2)
        feat = self.conv_first(feat)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode='nearest')))
        feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode='nearest')))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


def load(weights):
    state = torch.load(weights, map_location='cpu', weights_only=True)
    state = state.get('params_ema', state.get('params', state))
    net = RRDBNet()
    net.load_state_dict(state, strict=True)
    return net.eval()


@torch.inference_mode()
def upscale(net, img, tile=320, pad=24):
    arr = np.asarray(img.convert('RGB'), dtype=np.float32) / 255.0
    x = torch.from_numpy(arr).permute(2, 0, 1).unsqueeze(0)
    _, _, H, W = x.shape
    out = torch.zeros(1, 3, H * 2, W * 2)
    for y0 in range(0, H, tile):
        for x0 in range(0, W, tile):
            y1, x1 = min(y0 + tile, H), min(x0 + tile, W)
            ya, xa = max(y0 - pad, 0), max(x0 - pad, 0)
            yb, xb = min(y1 + pad, H), min(x1 + pad, W)
            patch = x[:, :, ya:yb, xa:xb]
            ph, pw = patch.shape[2], patch.shape[3]
            # pixel_unshuffle needs even sides
            patch = F.pad(patch, (0, pw % 2, 0, ph % 2), mode='reflect')
            res = net(patch)[:, :, : ph * 2, : pw * 2]
            out[:, :, y0 * 2 : y1 * 2, x0 * 2 : x1 * 2] = res[
                :, :, (y0 - ya) * 2 : (y0 - ya) * 2 + (y1 - y0) * 2, (x0 - xa) * 2 : (x0 - xa) * 2 + (x1 - x0) * 2
            ]
    o = (out.squeeze(0).clamp(0, 1).permute(1, 2, 0).numpy() * 255.0).round().astype(np.uint8)
    return Image.fromarray(o)


if __name__ == '__main__':
    torch.set_num_threads(24)
    weights, *pairs = sys.argv[1:]
    net = load(weights)
    for src, dst in zip(pairs[::2], pairs[1::2]):
        t = time.time()
        im = Image.open(src)
        up = upscale(net, im)
        up = Image.blend(im.convert('RGB').resize(up.size, Image.LANCZOS), up, BLEND)
        up.save(dst, quality=95, subsampling=0)
        print(f'{src} {im.size} -> {dst} {up.size} in {time.time() - t:.0f}s', flush=True)
