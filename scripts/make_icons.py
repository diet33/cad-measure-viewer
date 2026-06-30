#!/usr/bin/env python3
"""간단한 PNG 앱 아이콘 생성 (iOS 홈 화면용)"""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, size: int):
    # 파란 배경 + 흰 사각 + 삼각형 느낌의 단순 CAD 아이콘
    rows = []
    for y in range(size):
        row = b"\x00"
        for x in range(size):
            t = y / max(size - 1, 1)
            u = x / max(size - 1, 1)
            in_card = 0.18 < u < 0.82 and 0.22 < t < 0.78
            in_tri = (t > 0.55 - u * 0.25) and in_card
            if in_tri:
                row += bytes([29, 78, 216, 255])  # blue
            elif in_card:
                row += bytes([240, 244, 255, 255])  # white card
            else:
                row += bytes([37, 99, 235, 255])  # outer blue
        rows.append(row)

    raw = b"".join(rows)
    compressed = zlib.compress(raw, 9)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    data = (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", compressed)
        + png_chunk(b"IEND", b"")
    )
    path.write_bytes(data)


for s in (180, 192, 512):
    write_png(ROOT / f"icon-{s}.png", s)
print("icons created")