"""Offline validation of TWO independent BMR1 ROM captures. No ECU connection."""
from pathlib import Path
import argparse, binascii, hashlib, json

MAGIC=b'BMR1'
VERSION=1
ROM_SIZE=8192
BLOCK_SIZE=32
FRAME_SIZE=42
CAPTURE_SIZE=(ROM_SIZE//BLOCK_SIZE)*FRAME_SIZE

class CaptureError(ValueError):pass

def decode_capture(capture):
    if len(capture)!=CAPTURE_SIZE:
        raise CaptureError(f'Expected exactly {CAPTURE_SIZE} capture bytes, got {len(capture)}')
    result=bytearray()
    for offset in range(0,ROM_SIZE,BLOCK_SIZE):
        start=(offset//BLOCK_SIZE)*FRAME_SIZE
        frame=capture[start:start+FRAME_SIZE]
        if frame[:4]!=MAGIC:raise CaptureError(f'Bad frame marker at ROM offset {offset:04X}')
        if frame[4]!=VERSION or frame[7]!=BLOCK_SIZE:
            raise CaptureError(f'Unsupported frame version/length at {offset:04X}')
        if int.from_bytes(frame[5:7],'big')!=offset:
            raise CaptureError(f'Missing, repeated or out-of-order block at {offset:04X}')
        if binascii.crc_hqx(frame[4:-2],0xffff)!=int.from_bytes(frame[-2:],'big'):
            raise CaptureError(f'CRC16 mismatch at ROM offset {offset:04X}')
        result.extend(frame[8:-2])
    if len(set(result))==1:raise CaptureError('Uniform data is not accepted as a ROM dump')
    return bytes(result)

def verify_pair(first,second,expected_sum=0xb51f):
    a,b=decode_capture(first),decode_capture(second)
    if a!=b:raise CaptureError('The two independent acquisitions differ')
    total=sum(a)&0xffff
    if total!=expected_sum:
        raise CaptureError(f'SUM16 {total:04X} differs from expected profile aggregate {expected_sum:04X}')
    return a,{'size':len(a),'sha256':hashlib.sha256(a).hexdigest(),'sum16':f'{total:04X}',
              'captures_match':True,'block_crc16':'validated',
              'limitation':'Transport checks and inferred aggregate do not prove physical internal-ROM identity.'}

def load_capture(path):
    if path.stat().st_size!=CAPTURE_SIZE:raise CaptureError('Incorrect capture-file size')
    return path.read_bytes()

def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('first',type=Path);p.add_argument('second',type=Path)
    p.add_argument('--out',type=Path,help='Exclusive-create ROM output after both captures pass. Never overwrite.')
    p.add_argument('--expected-sum',type=lambda s:int(s,16),default=0xb51f,
                   help='Expected internal-ROM SUM16 in hex; default B51F inferred for the owner SW914 profile.')
    args=p.parse_args(argv)
    try:
        if not 0<=args.expected_sum<=65535:raise CaptureError('SUM16 must fit 16 bits')
        if args.first.resolve()==args.second.resolve():raise CaptureError('Supply two distinct acquisition files')
        rom,report=verify_pair(load_capture(args.first),load_capture(args.second),args.expected_sum)
        if args.out:
            with args.out.open('xb') as f:f.write(rom)
            report['output']=str(args.out)
        print(json.dumps(report,indent=2));return 0
    except (OSError,CaptureError) as exc:
        print('ERROR:',exc);return 1

if __name__=='__main__':raise SystemExit(main())
