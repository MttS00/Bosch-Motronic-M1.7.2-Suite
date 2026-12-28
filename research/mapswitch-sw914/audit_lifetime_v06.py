"""Original RAM lifetime, pre-start call contexts, and RC12 interval evidence.
Only isolated stock fragments and fixed synthetic bit states, no hardware timing.
"""
import json
from pathlib import Path
from mapswitch_poc import load
from mcs51_subset import CPU
from sw914_audit import audit,decode
from collections import deque
from menu_v06 import ACTIVE,LAST


def main():
    s=load();a=audit(s);wait=[]
    for entry in (0x6200,0x6235):
        c=CPU(s);c.ram[ACTIVE]=1;c.bitput(0x2d,0);c.bitput(0xc2,0)
        c.run(entry,limit=400000,stop=0x6000)
        assert c.r(2)==c.r(3)==0 and c.ram[ACTIVE]==1 and not c.xwrites
        wait.append({'entry':f'{entry:04X}','destination':'6000','executed_instructions':c.steps})
    assert s[0x6105:0x6108]==bytes.fromhex('02 21 C6')
    assert s[0x21c6:0x21c9]==bytes.fromhex('02 86 59')
    assert s[0x868e:0x8691]==bytes.fromhex('02 61 08')
    mem=[]
    for p,end,expected in [(0x8659,0x8670,0xaa),(0x7c09,0x7c1e,0),(0x6108,0x610e,0)]:
        for fill in (0,0x55,0xaa,0xff):
            c=CPU(s);c.ram[:]=bytes([fill])*256;c.ram[ACTIVE:LAST+1]=bytes([1,0x20,0,0,99])
            c.run(p,limit=10000,stop=end)
            if p==0x6108:assert not any(c.ram[:0xd7]) and c.ram[0xd7:]==bytes([fill])*41
            else:assert c.ram[0]==0 and c.ram[1:]==bytes([expected])*255
            assert c.ram[ACTIVE]!=1
        mem.append({'entry':f'{p:04X}','stop':f'{end:04X}','covered':'00-D6' if p==0x6108 else '00-FF','fill_cases':4,'final_pattern_except_R0':f'{expected:02X}'})
    contexts=[(0x00b8,0x2223,'initial ROM wait'),(0x61bf,0x21c9,'C2 wait'),(0x61e5,0x21c9,'timer-flag wait'),(0x6215,0x21c9,'bounded C2 wait 1'),(0x624a,0x21c9,'bounded C2 wait 2'),(0x661c,0x8105,'normal-cycle branch')]
    for p,target,_ in contexts:assert s[p:p+3]==bytes((0x12,target>>8,target&255))
    assert s[0x2223:0x2226]==s[0x21c9:0x21cc]==bytes.fromhex('02 81 05')
    for raw in range(256):
        c=CPU(s);c.ram[0x3b]=raw;c.ram[0x68]=0x87
        c.run(0x811f,stop=0x812a);assert c.ram[0x68]==(0x46 if raw==0 else 0x87)
    todo=deque(int(x,16) for x in a['roots']);seen=set();reset_edges=[]
    while todo:
        p=todo.popleft()
        if p in seen or not 0<=p<0xa000:continue
        seen.add(p);n,dests,kind=decode(s,p)
        if p and 0 in dests:reset_edges.append(p)
        todo.extend(dests)
    assert sorted(reset_edges)==[0x013f,0x0183,0x01b7,0x01c3]
    assert all(s[p:p+3]==bytes.fromhex('02 00 00') for p in reset_edges)
    refs={f'{v:02X}':[r for r in a['direct_ram_operands'] if int(r[1],16)==v] for v in range(ACTIVE,LAST+1)}
    assert all(refs.values())
    rc=json.loads((Path(__file__).parent.parent/'extended-logging-sw914/wake-audit-results-rc12.json').read_text())['model']
    assert 0x8105 in rc['hook_addresses']
    result={'scope':'isolated stock control fragments with fixed synthetic bit states, no physical scheduler or timing',
            'bounded_wait_restarts':wait,'stock_selftest_and_clear':mem,'diagnostic_68_reload_cases':256,
            'direct_software_jumps_to_reset_vector':[f'{p:04X}' for p in sorted(reset_edges)],
            'direct_scheduler_contexts':[{'caller':f'{p:04X}','target':f'{t:04X}','context':n,'internal_rom':p<0x2000} for p,t,n in contexts],
            'shared_active_hook_RC12':'8105','rc12_reported_code_bytes':rc['code_bytes'],
            'synthetic_state_direct_stock_refs':refs,'selected_slot_lifetime':'not qualified: ordinary initialization paths overwrite all IRAM; actual hardware reset vs software restart and real key-on phase duration unknown',
            'physical_state_allocated':False,'approved_hook':None}
    Path(__file__).with_name('lifetime-audit-v06.json').write_text(json.dumps(result,indent=2)+'\n')
    print('PASS: 2 bounded wait arrivals at 6000, 12 memory fragments, 256 diagnostic reload cases')

if __name__=='__main__':main()
