"""r254: generate minimal ID3v2.3/2.4 MP3 fixtures carrying real JPEG/PNG APIC covers.

Run: python3 tests/fixtures/make_apic_fixtures.py
The generated .mp3 files are a 10-byte ID3 header + TIT2/TPE1/APIC frames +
three synthetic MPEG frames. Raw images are reused by tests/mp3_apic.c for
variant tags (unsupported MIME, oversize, compressed frames, unsync, UTF-16).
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


def main():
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
    print("--- apic-jpeg-v23.mp3 first 144 bytes (hex) ---")
    for i in range(0, 144, 16):
        chunk = v23[i:i + 16]
        print("%04x  %s  %s" % (
            i, " ".join("%02x" % b for b in chunk),
            "".join(chr(b) if 32 <= b < 127 else "." for b in chunk)))


if __name__ == "__main__":
    main()
