"""SW914 MapSwitch 0.3: isolated alternate dispatcher, no shared pointer writes.

In-memory only. Gate still uses the v0.2 virtual bit intercepted by TestCPU.
The menu remains a separate synthetic module. Never export or flash this image.
"""
import itertools
import json
from pathlib import Path
from mapswitch_poc import load, BASE, RELOCATIONS
from mapswitch_v02 import (make_image as v02_image, prepare, evaluate, GROUPS,
                           GATE, HOOKS, GATE_BYTES, WRAPPER, STUB)
from menu_v02 import build
from sw914_audit import audit, REGIONS

ALT_FIRST = 0x9D1C
FIRST_INDEX = 0x16
ALT_BASE = ALT_FIRST - FIRST_INDEX  # virtual base; do not write its preceding bytes
PREFIX_1 = WRAPPER
PREFIX_2 = 0x9D3C
MENU_ADDR = 0x9D52

def make_image(stock):
    _, mapping, _ = v02_image(stock)
    image = bytearray(stock)
    regions = []
    def install(name, addr, body):
        assert all(v == 255 for v in stock[addr:addr+len(body)])
        assert any(lo <= addr and addr+len(body) <= hi for lo,hi in REGIONS)
        assert not any(addr < hi and lo < addr+len(body) for _,lo,hi in regions)
        regions.append((name,addr,addr+len(body)))
        image[addr:addr+len(body)] = body
    for lo,hi,dest in RELOCATIONS:
        install("alternate calibration blocks",dest,stock[lo:hi])
    # Gate: R2=0/1, base 4698 and odd list start 4133..4141. These
    # select exactly the 16 known odd selectors mapped to 16 pointer pairs.
    selectors = [stock[p] for p in range(0x4133,0x4143)]
    assert sorted(selectors) == list(range(0x17,0x36,2))
    ptr = bytearray(stock[BASE+FIRST_INDEX:BASE+0x36])
    for i in range(0,len(ptr),2):
        h = int.from_bytes(ptr[i:i+2],"big")
        assert h in mapping
        ptr[i:i+2] = mapping[h].to_bytes(2,"big")
    assert len(ptr)==32
    install("compact alternate pointer pairs",ALT_FIRST,ptr)
    # Copy the original dispatcher entry through its MOVC. The checked
    # selector can never be FF, and CJNE carry is overwritten by MOV C,ACC.0.
    # Preserve the exact stock register-bank/stack prologue, then switch DPTR
    # directly, not the global RAM73:74. Original code resumes at 0426 and
    # restores PSW, B and DPTR in the original epilogue.
    assert stock[0x400:0x413] == bytes.fromhex("C0 D0 C0 F0 C0 83 C0 82 85 75 83 85 76 82 EA 0A D2 D3 93")
    assert stock[0x413:0x426] == bytes.fromhex("B4 FF 04 D2 4B 81 5F C2 4B A2 E0 C2 E0 85 73 83 85 74 82")
    prefix1=stock[0x400:0x413]+bytes((0x02,PREFIX_2>>8,PREFIX_2&255))
    prefix2=stock[0x41a:0x420]+bytes((0x90,ALT_BASE>>8,ALT_BASE&255,0x02,0x04,0x26))
    install("dispatcher prefix 1",PREFIX_1,prefix1)
    install("dispatcher prefix 2",PREFIX_2,prefix2)
    install("descriptor gate (virtual bit)",GATE,GATE_BYTES)
    menu,_=build(MENU_ADDR)
    install("synthetic menu (not connected)",MENU_ADDR,menu)
    for p in HOOKS:
        assert stock[p:p+3] == bytes.fromhex("12 04 00")
        image[p:p+3] = bytes((0x12,GATE>>8,GATE&255))
    assert image[:0x2000] == stock[:0x2000]
    return image,mapping,regions

def watched_evaluate(c,call):
    # The isolated stack contexts are explicitly limited; track direct
    # RAM73:74 writes, including writes restored before return.
    hits=[]
    put=c.put
    def watch(addr,value):
        if addr in (0x73,0x74):hits.append((c.pc,addr,value))
        return put(addr,value)
    c.put=watch
    start=c.steps
    try: sig,depth=evaluate(c,call)
    finally:c.put=put
    return sig,depth,c.steps-start,hits

def main():
    assert __debug__
    stock=load()
    image,mapping,regions=make_image(stock)
    mutated=bytearray(image)
    for exemplar,_,_,offset,count in GROUPS:
        p=mapping[exemplar]+offset
        mutated[p:p+count]=bytes([0x33])*count
    variants=[(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]
    pairs=redirs=changes=guard=malformed=0
    peak={"stock":0,"slot1":0,"slot2":0};delta=[999,-999];headers=set()
    for entry,split,call,threshold in variants:
        for ba,value,rpm in itertools.product(range(256),(0,threshold,threshold+1,255),(0,100,255)):
            args=(ba,entry,split,call,value,rpm)
            cpus=[prepare(stock,1,*args),prepare(image,1,*args),prepare(image,2,*args)]
            results=[watched_evaluate(c,call) for c in cpus]
            assert results[0][0]==results[1][0]==results[2][0],args
            assert not any(r[3] for r in results),args
            old=cpus[0].reads[3]
            assert cpus[1].reads[3]==old and cpus[2].reads[3]==mapping[old]
            assert all(c.ram[0x73:0x75]==bytes.fromhex("46 98") for c in cpus)
            assert cpus[1].trace_gate==cpus[2].trace_gate==1
            headers.add(old);pairs+=2;redirs+=1
            for key,r in zip(peak,results):peak[key]=max(peak[key],r[1])
            d=results[2][2]-results[0][2];delta=[min(d,delta[0]),max(d,delta[1])]
            if rpm==100 and value in (0,threshold+1):
                c=prepare(mutated,2,*args);r=watched_evaluate(c,call)
                assert r[0]!=results[0][0] and not r[3] and c.reads[3]==mapping[old]
                changes+=1
        for ba,value in itertools.product(range(256),(0,255)):
            args=(ba,entry,split,call,value,100)
            a=prepare(stock,1,*args);b=prepare(image,2,*args)
            a.wr(2,6);b.wr(2,6)
            ra=watched_evaluate(a,call);rb=watched_evaluate(b,call)
            assert ra[0]==rb[0] and a.reads==b.reads and not rb[3]
            guard+=1
    for field,val in itertools.product((0x73,0x74,0x75,0x76),(0x00,0x32,0x34,0x42,0xff)):
        c=prepare(image,2,0,0x7812,0x3b5a,0x3b65,0,100)
        c.ram[field]=val
        sig=(c.a,c.get(0xd0),c.dptr,bytes(c.ram[0x73:0x77]),tuple(c.r(i) for i in range(8)))
        c.run(GATE,stop=0x400)
        assert sig==(c.a,c.get(0xd0),c.dptr,bytes(c.ram[0x73:0x77]),tuple(c.r(i) for i in range(8)))
        malformed+=1
    # Additional stack seeds observed in stock code. These are isolated
    # calls, not proof of margin in a live context or nested interrupts.
    seed_cases=0
    for sp,ba,(entry,split,call,threshold),value in itertools.product(
        (0x52,0xd5),(0,0xff),variants,(0,255)):
        a=prepare(stock,1,ba,entry,split,call,value,100)
        b=prepare(image,2,ba,entry,split,call,value,100)
        a.put(0x81,sp);b.put(0x81,sp)
        ra=watched_evaluate(a,call);rb=watched_evaluate(b,call)
        assert ra[0]==rb[0] and not rb[3] and a.get(0x81)==b.get(0x81)==sp
        seed_cases+=1
    assert headers==set(mapping)
    legacy=prepare(v02_image(stock)[0],2,0,0x7812,0x3b5a,0x3b65,0,100)
    _,_,_,legacy_hits=watched_evaluate(legacy,0x3b65)
    assert legacy_hits # negative control catches v0.2 temporary modifications
    graph=audit(stock)
    assert all(not x["decoded_bytes"] and not x["decoded_incoming_edges"] for x in graph["candidates"])
    capacity=sum(hi-lo for lo,hi in REGIONS)
    used=sum(hi-lo for _,lo,hi in regions)
    result={
      "scope":"isolated actual MCS-51 instructions; virtual selector, no flashable output",
      "equivalence_comparisons":pairs,"alternate_calls":redirs,"mutation_witnesses":changes,
      "auxiliary_passthrough":guard,"malformed_descriptor_passthrough":malformed,
      "additional_stack_seed_cases":seed_cases,"primary_headers":len(headers),
      "direct_pointer_write_events_v03":0,"v02_negative_control_pointer_write_events":len(legacy_hits),
      "isolated_peak_stack_bytes":peak,"alternate_extra_emulated_instructions_min_max":delta,
      "compact_pointer_bytes":32,"candidate_capacity":capacity,"used":used,"remaining":capacity-used,
      "regions":[{"name":n,"start":f"{lo:04X}","end":f"{hi-1:04X}","bytes":hi-lo} for n,lo,hi in regions],
      "internal_ROM_unchanged":True,
      "limitations":"No physical selector/RAM, validated input, scheduler, full interrupt safety, cycles, live ECU or combined Extended Logging image."
    }
    Path(__file__).with_name("results-v03.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()
