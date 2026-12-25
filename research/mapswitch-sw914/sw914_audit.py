"""Conservative recursive 8051 control-flow audit; not a full disassembly.

Seeds reset/vector stubs from captured ROM. Direct calls/jumps/branches are
followed; indirect jumps are reported unresolved. No CODE/RAM availability
claim is made from the absence of an observed reference.
"""
import collections
import json
from pathlib import Path
from mapswitch_poc import load

LENS = [
 "1231121111111111", "3231121111111111",
 "3211221111111111", "3211221111111111",
 "2223221111111111", "2223221111111111",
 "2223221111111111", "2221232222222222",
 "2221132222222222", "3221221111111111",
 "2221112222222222", "2221333333333333",
 "2221121111111111", "2221131122222222",
 "1211121111111111", "1211121111111111",
]
LENS = tuple(int(x) for line in LENS for x in line)
assert len(LENS)==256
END=0xA000
REGIONS=((0x3ec2,0x4000),(0x7fba,0x8000),(0x9d1c,0x9ee5))
HOOKS=(0x379b,0x3b65)

def decode(c,p):
    op=c[p]; n=LENS[op]; q=p+n
    a=c[p+1] if n>1 else None
    b=c[p+2] if n>2 else None
    def rel(v): return q+(v if v<128 else v-256)
    if op in (0x22,0x32,0x73,0xa5):
        return n, [], ("indirect" if op==0x73 else "reserved" if op==0xa5 else "return")
    if op in (0x02,0x12):
        return n,[a*256+b]+([q] if op==0x12 else []),"call" if op==0x12 else "jump"
    if (op&31) in (1,17):
        return n,[((p+2)&0xf800)|((op&0xe0)<<3)|a]+([q] if op&31==17 else []),"call" if op&31==17 else "jump"
    if op==0x80:return n,[rel(a)],"jump"
    if op in (0x10,0x20,0x30,0xd5) or 0xb4<=op<=0xbf:
        return n,[rel(b),q],"conditional"
    if op in (0x40,0x50,0x60,0x70) or 0xd8<=op<=0xdf:
        return n,[rel(a),q],"conditional"
    return n,[q],"linear"

def direct_operands(c,p):
    op=c[p]
    if op==0x85:return [(c[p+1],"read"),(c[p+2],"write")]
    if op in (0x05,0x15,0x42,0x43,0x52,0x53,0x62,0x63,0xc5,0xd5):
        return [(c[p+1],"read/write")]
    if op in (0x75,0x86,0x87,0xd0,0xf5) or 0x88<=op<=0x8f:
        return [(c[p+1],"write")]
    if op in (0x25,0x35,0x45,0x55,0x65,0x95,0xb5,0xc0,0xe5,0xa6,0xa7) or 0xa8<=op<=0xaf:
        return [(c[p+1],"read")]
    return []

def audit(c):
    # Only vectors actually present as LJMP in the internal capture. Include
    # reset, plus derivative-specific slots up to the observed 0073 reset.
    roots=[p for p in [0,*range(3,0x73,8)] if c[p]==2]
    todo=collections.deque(roots)
    seen={}; owners=collections.defaultdict(set); edges=collections.defaultdict(list)
    outside=set(); indirect=[]; resolved=[]; reserved=[]; dptr=[]; sfr=[]; ram=[]; bit=[]
    while todo:
        p=todo.popleft()
        if not 0<=p<END:outside.add(p);continue
        if p in seen:continue
        n,dests,kind=decode(c,p);seen[p]=(n,kind)
        for i in range(p,p+n):owners[i].add(p)
        if kind=="indirect":
            # At 1DB0 the captured code loads A from RAM2E, masks with 07,
            # copies A to R2, rotates A left (0..7 -> even 0..14), loads
            # DPTR=1DB8 and jumps. The eight table entries are all SJMP.
            if p==0x1db7 and c[p-9:p+1]==bytes.fromhex("E5 2E 54 07 FA 23 90 1D B8 73"):
                dests=[0x1db8+2*i for i in range(8)]
                assert all(c[x]==0x80 for x in dests)
                resolved.append({"source":"1DB7","targets":[f"{x:04X}" for x in dests],"basis":"ANL A,#07; RL A; DPTR=1DB8"})
            else:indirect.append(p)
        if kind=="reserved":reserved.append(p)
        op=c[p]
        if op==0x90:dptr.append((p,int.from_bytes(c[p+1:p+3],"big")))
        for addr,access in direct_operands(c,p):
            (sfr if addr>=128 else ram).append((p,addr,access))
        if op in (0x10,0x20,0x30,0x72,0x82,0x92,0xa0,0xa2,0xb0,0xb2,0xc2,0xd2):
            bit.append((p,c[p+1]))
        for dest in dests:
            edges[dest].append((p,kind))
            todo.append(dest)
    # Include a separate raw scan for references to absolute candidate regions.
    # Raw matches are not necessarily instruction starts.
    caves=[]
    for lo,hi in REGIONS:
        raw=[(p,c[p],int.from_bytes(c[p+1:p+3],"big"))
             for p in range(END-2) if c[p] in (0x02,0x12,0x90)
             and lo<=int.from_bytes(c[p+1:p+3],"big")<hi]
        caves.append({"start":f"{lo:04X}","end_inclusive":f"{hi-1:04X}",
           "bytes":hi-lo,"all_ff":all(v==255 for v in c[lo:hi]),
           "decoded_bytes":sum(i in owners for i in range(lo,hi)),
           "decoded_incoming_edges":[[f"{a:04X}",f"{d:04X}",k]
             for d,es in edges.items() if lo<=d<hi for a,k in es if not lo<=a<hi],
           "decoded_dptr_immediate":[[f"{a:04X}",f"{d:04X}"] for a,d in dptr if lo<=d<hi],
           "raw_absolute_matches":[{"at":f"{a:04X}","byte":f"{op:02X}","target":f"{d:04X}",
             "decoded_instruction_start":a in seen,"decoded_owners":[f"{x:04X}" for x in sorted(owners[a])]} for a,op,d in raw]})
    overlaps={i:sorted(v) for i,v in owners.items() if len(v)>1}
    # This is an over-approximation of vector-rooted reachability, not a
    # determination of nesting/ISR context. Tail jumps can enter main code.
    succ=collections.defaultdict(list)
    for dest,es in edges.items():
        for src,k in es:succ[src].append(dest)
    vectors=[]
    for root in roots[1:]:
        pending=[root];visited=set()
        while pending:
            p=pending.pop()
            if p in visited or p not in seen:continue
            visited.add(p);pending.extend(succ[p])
        refs=[(p,a,k) for p,a,k in ram if p in visited and 0x73<=a<=0x76]
        vectors.append({"root":f"{root:04X}","decoded_reachable":len(visited),
          "hook_sites":[f"{p:04X}" for p in HOOKS if p in visited],
          "pointer_direct_references":len(refs)})
    return {"scope":"recursive direct CFG only, unresolved indirect jumps and data/code overlaps",
        "roots":[f"{x:04X}" for x in roots],"decoded_instruction_starts":len(seen),
        "decoded_unique_bytes":len(owners),"overlap_byte_count":len(overlaps),
        "resolved_indirect_jumps":resolved,"unresolved_indirect_jumps":[f"{x:04X}" for x in sorted(indirect)],
        "reserved_opcodes":[f"{x:04X}" for x in sorted(reserved)],
        "out_of_range_destinations":[f"{x:04X}" for x in sorted(outside)],
        "hooks":[{"address":f"{p:04X}","bytes":c[p:p+3].hex().upper(),
                  "reachable_decoded":p in seen,"overlap":any(len(owners[i])>1 for i in range(p,p+3)),
                  "incoming":[[f"{a:04X}",k] for a,k in edges[p]]} for p in HOOKS],
        "candidates":caves,
        "vector_reachability_overapproximation":vectors,
        "direct_ram_operands":[[f"{p:04X}",f"{a:02X}",k] for p,a,k in sorted(ram)],
        "direct_sfr_operands":[[f"{p:04X}",f"{a:02X}",k] for p,a,k in sorted(sfr)],
        "bit_operands":[[f"{p:04X}",f"{a:02X}"] for p,a in sorted(bit)],
        "warning":"Not proof of unused memory, free RAM, peripheral identity, or interrupt safety."}

if __name__=="__main__":
    result=audit(load())
    Path(__file__).with_name("audit-v02.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({k:v for k,v in result.items() if not k.endswith("operands")},indent=2))
