"""Reproduce the two-byte ADS patch for the exact user-supplied DLL. Python 3.8+."""
import argparse
import hashlib
import json
from pathlib import Path

ORIGINAL_SHA256 = "632af43d5d8adde08546a0534e478fb155f779f3c03b07f0b2f8fd01c0234379"
PATCHED_SHA256 = "db58d789c7eac7d2f0d58cecbf4ffab2c975c36e871c4e80393a55ed0beda7c6"
OFFSETS = (0x12751, 0x12771)

def patch(data):
    if len(data) != 843776 or hashlib.sha256(data).hexdigest() != ORIGINAL_SHA256:
        raise ValueError("Unsupported DLL: exact original SHA-256 and size are required")
    result = bytearray(data)
    for offset in OFFSETS:
        if result[offset] != 0x17:
            raise ValueError("Unexpected IL opcode")
        result[offset] = 0x16
    result = bytes(result)
    if hashlib.sha256(result).hexdigest() != PATCHED_SHA256:
        raise ValueError("Patched DLL does not match the hardware-tested artifact")
    return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("output", nargs="?", type=Path)
    parser.add_argument("--check", action="store_true", help="Validate and calculate the patch in memory; do not write")
    args = parser.parse_args()
    try:
        result = patch(args.original.read_bytes())
        if not args.check:
            if args.output is None:
                parser.error("output is required unless --check is used")
            with args.output.open("xb") as stream:
                stream.write(result)
        print(json.dumps({"original_sha256": ORIGINAL_SHA256, "patched_sha256": PATCHED_SHA256,
                          "bytes_changed": 2, "written": not args.check}, indent=2))
        return 0
    except (OSError, ValueError) as error:
        print("ERROR:", error)
        return 2

if __name__ == "__main__":
    raise SystemExit(main())
