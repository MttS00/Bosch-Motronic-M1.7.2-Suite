"""Read-only verification of the M43 8-KiB capture and original SW914 EPROM."""
import argparse
import hashlib
import json
from pathlib import Path

ROM_SHA256 = "7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62"
EPROM_SHA256 = "defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a"

def verify(first, second, eprom=None):
    if len(first) != 8192 or len(second) != 8192:
        raise ValueError("Both ROM reads must contain exactly 8192 bytes")
    if first != second:
        raise ValueError("ROM reads differ")
    digest = hashlib.sha256(first).hexdigest()
    if digest != ROM_SHA256:
        raise ValueError("The reads match each other but not this project's verified ROM")
    report = {"rom_size_bytes": len(first), "reads_equal": True, "rom_sha256": digest,
              "rom_sum16": "0x%04X" % (sum(first) & 0xFFFF),
              "range": "CODE 0x0000-0x1FFF", "full_chip_capacity_proven": False}
    if eprom is not None:
        if len(eprom) != 32768 or hashlib.sha256(eprom).hexdigest() != EPROM_SHA256:
            raise ValueError("EPROM is not the exact original SW914 profile")
        stored = int.from_bytes(eprom[0x1F00:0x1F02], "big")
        calculated = (sum(eprom[:0x1F00]) + sum(eprom[0x2000:]) + sum(first)) & 0xFFFF
        report.update(eprom_sha256=EPROM_SHA256, stored_checksum="0x%04X" % stored,
                      calculated_checksum="0x%04X" % calculated, checksum_matches=stored == calculated)
        if stored != calculated:
            raise ValueError("EPROM checksum does not match the directly measured ROM sum")
    return report

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("--eprom", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(verify(args.first.read_bytes(), args.second.read_bytes(),
                                args.eprom.read_bytes() if args.eprom else None), indent=2))
        return 0
    except (OSError, ValueError) as error:
        print("ERROR:", error)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
