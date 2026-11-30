"""r254/r255: generate APIC-cover MP3 fixtures and known-frame seek fixtures.

Run: python3 tests/fixtures/make_apic_fixtures.py
The APIC .mp3 files are a 10-byte ID3 header + TIT2/TPE1/APIC frames + three
synthetic MPEG frames. Raw images are reused by tests/mp3_apic.c for variant
tags (unsupported MIME, oversize, compressed frames, unsync, UTF-16).
The r255 seek fixtures reuse the first self-contained frame of the existing
silence-44100.mp3 so every frame boundary and sample count is known exactly.
"""
import io
import pathlib
import struct

from PIL import Image

OUT = pathlib.Path(__file__).resolve().parent


def syncsafe(n):
    return bytes([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127])


def frame(fid, body, v4, flags=b"\x00\x00"):
    size = syncsafe(len(body)) if v4 else struct.pack(">I", len(body))
    return fid.encode("ascii") + size + flags + body


def tag(frames, v4, unsync=False):
    body = b"".join(frames)
    return (b"ID3" + bytes([4 if v4 else 3, 0, 0x80 if unsync else 0])
            + syncsafe(len(body)) + body)


def apic(mime, picture, enc=0, description=b"", ptype=3):
    terminator = b"\x00\x00" if enc in (1, 2) else b"\x00"
    return (bytes([enc]) + mime.encode("ascii") + b"\x00" + bytes([ptype])
            + description + terminator + picture)


def image(fmt):
    im = Image.new("RGB", (48, 48))
    for y in range(48):
        for x in range(48):
            im.putpixel((x, y), ((x * 5) % 256, (y * 5) % 256, ((x + y) * 3) % 256))
    buf = io.BytesIO()
    im.save(buf, format=fmt)
    return buf.getvalue()


def make_seek_fixtures():
    """Fixed-frame MP3s for tests/mp3_seek.c.

    The first frame of silence-44100.mp3 is a self-contained MPEG1 Layer III
    44.1 kHz / 128 kbps frame (417 bytes, 1152 samples, main_data_begin=0),
    so replicating it gives exact byte boundaries. Other bitrates are built by
    changing the bitrate nibble and resizing the frame with zero main data.
    Four trailing frames keep minimp3's next-frame sync check happy near EOF.
    """
    base = (OUT / "silence-44100.mp3").read_bytes()
    frame = base[:417]
    assert frame[:4] == b"\xff\xfb\x90\x64", "unexpected base frame header"

    def variant(frame_bytes, hdr2):
        b = bytearray(frame[:min(frame_bytes, len(frame))])
        b.extend(bytearray(max(0, frame_bytes - len(b))))
        b[2] = hdr2
        return bytes(b)

    f128 = frame
    f96 = variant(1152 * 96 * 125 // 44100, 0x70)
    f192 = variant(1152 * 192 * 125 // 44100, 0xB0)
    trailer = f128 * 4
    # ~96 frames = 2.2 s at these bitrates, enough for second-scale seeks.
    (OUT / "seek-cbr128.mp3").write_bytes(f128 * 96 + trailer)
    (OUT / "seek-cbr96.mp3").write_bytes(f96 * 96 + trailer)
    pattern = f96 + f128 + f192 + f128
    (OUT / "seek-vbr.mp3").write_bytes(pattern * 24 + trailer)
    return {"cbr128": 417, "cbr96": len(f96), "vbr": (len(f96), 417, len(f192))}


def main():
    sizes = make_seek_fixtures()
    jpeg = image("JPEG")
    png = image("PNG")
    (OUT / "apic-cover.jpg").write_bytes(jpeg)
    (OUT / "apic-cover.png").write_bytes(png)
    fake_mp3 = (b"\xff\xfb\x90\x64" + b"\x00" * 413) * 3
    v23 = tag([
        frame("TIT2", b"\x00Cover Track", False),
        frame("TPE1", b"\x00Lume", False),
        # UTF-16LE BOM description: "front" followed by a 2-byte terminator.
        frame("APIC", apic("image/jpeg", jpeg, 1,
                           b"\xff\xfef\x00r\x00o\x00n\x00t\x00"), False),
    ], False) + fake_mp3
    v24 = tag([
        frame("TIT2", b"\x03PNG Cover", True),
        # UTF-16BE description, no BOM, empty string.
        frame("APIC", apic("image/png", png, 2, b""), True),
    ], True) + fake_mp3
    (OUT / "apic-jpeg-v23.mp3").write_bytes(v23)
    (OUT / "apic-png-v24.mp3").write_bytes(v24)
    print("jpeg=%d B png=%d B v23=%d B v24=%d B" %
          (len(jpeg), len(png), len(v23), len(v24)))
    print("seek fixture frame sizes: %s" % sizes)
    print("--- apic-jpeg-v23.mp3 first 144 bytes (hex) ---")
    for i in range(0, 144, 16):
        chunk = v23[i:i + 16]
        print("%04x  %s  %s" % (
            i, " ".join("%02x" % b for b in chunk),
            "".join(chr(b) if 32 <= b < 127 else "." for b in chunk)))


if __name__ == "__main__":
    main()
