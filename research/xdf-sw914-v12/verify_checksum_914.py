"""Verify the supported SW914 checksum. No dependencies; read-only by default."""
from pathlib import Path
import argparse, sys, zlib

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bin',type=Path)
    parser.add_argument('--fix-out',type=Path,help='Write a corrected NEW file; never overwrite an existing file.')
    args=parser.parse_args()
    try:
        data=bytearray(args.bin.read_bytes())
        if len(data)!=32768:raise ValueError('Expected one 32768-byte BIN, not a doubled image.')
        guard=zlib.crc32(data[:0x1f00]+data[0x1f02:0x4000]+data[0x6000:])
        if guard!=0x06a84d98:raise ValueError('Unsupported code/identification profile. SW591 and assembly patches are not supported.')
        stored=int.from_bytes(data[0x1f00:0x1f02],'big')
        expected=(sum(data[:0x1f00])+sum(data[0x2000:])+0xb51f)&65535
        print(f'SW914: stored=0x{stored:04X}, calculated=0x{expected:04X}; '+('VALID' if stored==expected else 'MISMATCH'))
        if args.fix_out:
            data[0x1f00:0x1f02]=expected.to_bytes(2,'big')
            with args.fix_out.open('xb') as out:out.write(data)
            print('Wrote new file:',args.fix_out)
            return 0
        return 0 if stored==expected else 1
    except (OSError,ValueError) as exc:
        print('ERROR:',exc,file=sys.stderr);return 2
if __name__=='__main__':sys.exit(main())
