"""Bounded tests of actual SW914 external bytes; no internal-ROM emulation."""
from pathlib import Path
import hashlib, json
ROOT=Path(__file__).resolve().parent
b=(ROOT/'upload/Bin ori E36.BIN').read_bytes()
assert hashlib.sha256(b).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
def rollback(dp,r2):
    a=c=0;pc=0x75fc;m={2:r2,6:6,0x82:dp&255,0x83:dp>>8}
    for _ in range(16):
        if pc==0x760a:return (m[0x83]<<8)|m[0x82]
        op,v,w=b[pc:pc+3];n=1;j=None
        if op==0xea:a=m[2]
        elif op==0x60:
            n=2
            if a==0:j=pc+2+v
        elif op==0xc3:c=0
        elif op==0xe5:a=m[v];n=2
        elif op==0x95:
            t=a-m[v]-c;c=int(t<0);a=t&255;n=2
        elif op==0xf5:m[v]=a;n=2
        elif op==0x50:
            n=2
            if not c:j=pc+2+v
        elif op==0x15:m[v]=(m[v]-1)&255;n=2
        else:raise AssertionError(hex(pc))
        pc=j if j is not None else pc+n
    raise AssertionError('budget')
for dp in range(65536):
    for flag in (0,1):assert rollback(dp,flag)==((dp-6)&65535 if flag else dp)
assert b[0x760a:0x7612]==bytes.fromhex('7d ff 78 ba 12 0b 92 f6')
# The call is an explicit boundary. Test F6 with every possible return R0/A;
# this proves why assigning the store to BA requires a preservation contract.
for r0 in range(256):
    for a in range(256):
        m=bytearray(256);m[r0]=a
        assert m[0xba]==(a if r0==0xba else 0)
literal=[]
for i in range(len(b)-1):
    if b[i] in (0x78,0x79) and b[i+1]==0xba:
        literal.append({'code':f'{i if i>=8192 else i+32768:04X}', 'register':f'R{b[i]-0x78}'})
result={'input_sha256':hashlib.sha256(b).hexdigest(), 'external_rollback_cases':131072,
 'store_boundary_cases':65536,'literal_load_candidates':literal,
 'scope':'Byte-pattern inventory only; not a complete writer/control-flow proof. Internal 0AF2/0B92 not executed.',
 'configuration_read':{'CODE75EA_75EF_file4455':b[0x4455]},'status':'passed'}
if __name__=='__main__':print(json.dumps(result,indent=2))
