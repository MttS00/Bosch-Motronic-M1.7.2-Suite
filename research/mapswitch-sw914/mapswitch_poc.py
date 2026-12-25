"""SW914 Map Switch 0.1: offline, isolated actual 8051 dispatcher test.

No flashable BIN is written. The alternate dispatcher is entered ONLY by the
test harness, not by the stock ECU. Candidate FF regions are not proven free.
"""
import hashlib
import itertools
import json
from pathlib import Path
from mcs51_subset import CPU

ROOT = Path(__file__).resolve().parent
ORIGINAL = "defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a"
INTERNAL = "7091b4dea15a6c35b52609a3ac5db0f4f8196629f0bd2cd388b112c7e2396e62"
BASE = 0x4698
ALT = 0x9D1C
WRAPPER = 0x3FE9
RELOCATIONS = (
    (0x5872, 0x593B, 0x9E1C),  # I3, both load branches
    (0x5D1B, 0x5E42, 0x3EC2),  # S3, both load branches
)
HEADERS = (0x5872, 0x58DD, 0x5D1B, 0x5DC8)
# PUSH 73,74; MOV 73,#9D; MOV 74,#1C; LCALL 0400; POP 74,73; RET.
STUB = bytes.fromhex("C0 73 C0 74 75 73 9D 75 74 1C 12 04 00 D0 74 D0 73 22")

def load():
    # Accept an exact standalone source pair or the existing repository
    # references without duplicating firmware in this research directory.
    names = ("Original_SW914.bin", "ROM_0000_1FFF_VERIFIED.bin")
    local = [ROOT / name for name in names]
    repo = ROOT.parent.parent / "firmware" / "sw914"
    if any(p.exists() for p in local):
        source = ROOT
    else:
        source = repo
    ext = (source / names[0]).read_bytes()
    rom = (source / names[1]).read_bytes()
    assert len(ext) == 32768 and hashlib.sha256(ext).hexdigest() == ORIGINAL
    assert len(rom) == 8192 and hashlib.sha256(rom).hexdigest() == INTERNAL
    assert (sum(rom)+sum(ext[:0x1f00])+sum(ext[0x2000:])) & 65535 == int.from_bytes(ext[0x1f00:0x1f02],"big") == 0xc6a2
    return bytearray(rom + ext[0x2000:] + ext[:0x2000] + bytes(0x6000))

def make_alternate(stock):
    alt = bytearray(stock)
    regions = []
    def install(addr, payload):
        assert all(x == 255 for x in stock[addr:addr+len(payload)])
        assert all(addr+len(payload) <= lo or addr >= hi for lo,hi in regions)
        regions.append((addr,addr+len(payload)))
        alt[addr:addr+len(payload)] = payload
    pointers = bytearray(stock[BASE:BASE+256])
    mapping = {}
    for lo,hi,dest in RELOCATIONS:
        install(dest,stock[lo:hi])
        for header in HEADERS:
            if lo <= header < hi:
                mapping[header] = dest+header-lo
                matches = [i for i in range(0,256,2) if int.from_bytes(pointers[i:i+2],"big")==header]
                assert len(matches)==1
                i=matches[0]
                pointers[i:i+2]=mapping[header].to_bytes(2,"big")
    install(ALT,pointers)
    install(WRAPPER,STUB)
    return alt,mapping,regions

def run_case(code,ba,entry,split,call,value,speed,alternate=False):
    c=CPU(code)
    c.ram[0xba]=ba
    c.run(0x787a)
    c.run(entry)
    c.ram[0x40]=value
    c.ram[0x3b]=speed
    c.run(split,stop=call)
    assert c.ram[0x73:0x75] == bytes.fromhex("46 98")
    listaddr=int.from_bytes(c.ram[0x75:0x77],"big")
    selector=code[listaddr+c.r(2)]
    header=int.from_bytes(code[BASE+(selector&254):BASE+(selector&254)+2],"big")
    sp=c.get(0x81)
    c.reads=[]
    c.run(WRAPPER if alternate else 0x400)
    assert c.get(0x81)==sp and c.ram[0x73:0x75]==bytes.fromhex("46 98")
    signature=(c.a,c.b,c.get(0xd0),c.dptr,tuple(c.r(i) for i in range(8)),c.ram[0x20:0x60],c.ram[0x73:0x77])
    return c,header,signature

def main():
    assert __debug__
    stock=load()
    alt,mapping,regions=make_alternate(stock)
    families=[(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]
    cases=redirected=0
    for entry,split,call,threshold in families:
        for ba,value,speed in itertools.product(range(256),(0,threshold,threshold+1,255),(0,100,255)):
            args=(ba,entry,split,call,value,speed)
            a,header,sig=run_case(stock,*args)
            b,h,sig2=run_case(alt,*args,alternate=True)
            assert h==header and sig==sig2, (args,header,sig,sig2)
            assert a.reads[3]==header and b.reads[3]==mapping.get(header,header)
            cases+=1
            redirected+=header in mapping
    # Deliberately change all cell bytes in the duplicated tables ONLY in
    # memory. Preserve headers and axis bytes; prove interpolation changes.
    changed=bytearray(alt)
    cells={0x5872:(23,84),0x58dd:(22,72),0x5d1b:(29,144),0x5dc8:(26,96)}
    for header,(offset,count) in cells.items():
        addr=mapping[header]+offset
        changed[addr:addr+count]=bytes([0x33])*count
    witnesses={}
    for entry,split,call,threshold in families:
        for value in (0,threshold+1):
            args=(0,entry,split,call,value,100)
            a,h,sig=run_case(stock,*args)
            b,_,sig2=run_case(changed,*args,alternate=True)
            assert h in mapping and sig!=sig2,(hex(h),sig,sig2)
            witnesses[f"{h:04X}"]={"original_A":a.a,"alternate_A":b.a,"original_R7":a.r(7),"alternate_R7":b.r(7)}
    result={"identity":"SW914 original, checksum C6A2","isolated_equivalence_cases":cases,
            "redirected_cases":redirected,"shared_cases":cases-redirected,
            "alternate_headers":{f"{k:04X}":f"{v:04X}" for k,v in mapping.items()},
            "candidate_regions":[[f"{a:04X}",f"{b-1:04X}",b-a] for a,b in regions],
            "allocated_bytes":sum(b-a for a,b in regions),"mutation_witnesses":witnesses,
            "status":"PASS - offline only, no ECU hook or flash output"}
    print(json.dumps(result,indent=2))
    (ROOT/"results.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":
    main()
