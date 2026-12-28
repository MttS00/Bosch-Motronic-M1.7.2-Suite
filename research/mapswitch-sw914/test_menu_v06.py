"""Compact menu regression against v0.4 host oracle and stock candidate layout."""
from pathlib import Path
from itertools import product
import random,json
import menu_v04 as old
import menu_v06 as new
from mcs51_subset import CPU
from mapswitch_poc import load
from mapswitch_reuse_v03 import build_reuse,REUSE
from mapswitch_v02 import GROUPS,prepare
from mapswitch_v03 import watched_evaluate
from test_frame_guard_v05 import Fixture as FrameFixture
from dataclasses import replace
from sw914_audit import REGIONS

class Fixture:
    def __init__(self,image=None):
        self.code=bytearray(65536) if image is None else bytearray(image);self.code[new.BASE:new.BASE+len(new.CODE)]=new.CODE
        self.cpu=CPU(self.code);self.cpu.put(0x81,0xd5);self.cpu.put(0xd0,0x98);self.cpu.a=0x5a;self.cpu.b=0xa7
        self.cpu.run(new.LABELS['reset']);self.ref=old.Reference();self.seq=255;self.calls=0;self.check()
    def check(self):
        expected=list(self.ref.snapshot()[:7])
        if expected[1] not in (0,1):expected[1]=0
        assert new.project(self.cpu)==tuple(expected),(new.project(self.cpu),expected)
        assert self.cpu.ram[new.PACK]&new.RESERVED==0
    def tick(self,tps=0,n=1,flags=old.VALID,rpm=0,vss=0,crank=0,seq=None):
        for _ in range(n):
            self.seq=(self.seq+1)%256 if seq is None else seq
            self.cpu.ram[new.ZONE:new.SEQ+1]=bytes([new.classify(tps),flags,rpm&255,rpm>>8,vss&255,vss>>8,crank,self.seq])
            r=bytes(self.cpu.ram);s=bytes(self.cpu.sfr)
            self.cpu.run(new.BASE);self.ref.tick(old.Sample(tps,self.seq,flags,rpm,vss,crank));self.calls+=1
            self.check();assert self.cpu.ram[:new.ACTIVE]==r[:new.ACTIVE]
            assert self.cpu.ram[new.LAST+1:0xd6]==r[new.LAST+1:0xd6] and self.cpu.ram[0xd8:]==r[0xd8:]
            assert self.cpu.sfr==s and not self.cpu.xwrites and not self.cpu.xreads
    def state(self,a,p,s):assert new.project(self.cpu)[:3]==(a,p,s)
    def before_commit(self):
        self.tick(0,n=3);self.tick(100,n=51);self.tick(0,n=2)
        self.tick(100,n=2);self.tick(0,n=3);self.tick(100,n=50)
        assert new.project(self.cpu)[2]==old.MENU_HOLD


def main():
    assert __debug__
    calls=0
    f=Fixture();f.before_commit();f.tick(100);f.state(1,1,old.WAIT)
    f.tick(100,n=100,rpm=800);f.state(1,1,old.WAIT)
    f.before_commit();f.tick(100);f.state(0,0,old.WAIT);calls+=f.calls
    matrix=0;f=Fixture()
    for a,p,state,tps,count,age in product(range(2),range(2),range(7),range(256),(0,1,2,49,50,51),(0,198,199,200)):
        f.ref.active=a;f.ref.pending=p;f.ref.state=state;f.ref.count=count;f.ref.age=age;f.ref.seen=1;f.ref.last=99
        f.cpu.ram[new.ACTIVE:new.LAST+1]=bytes((a,new.pack(p,state,1),count,age,99));f.seq=99
        f.tick(tps);matrix+=1
    calls+=f.calls
    f=Fixture();packed_faults=0
    for a,p in product((0,1),range(256)):
        if not (p&new.RESERVED or p&new.STATE_MASK==7):continue
        f.cpu.ram[new.ACTIVE:new.LAST+1]=bytes((a,p,50,150,99))
        f.cpu.ram[new.ZONE:new.SEQ+1]=bytes((old.HIGH,old.VALID,0,0,0,0,0,100))
        f.cpu.run(new.BASE);assert new.project(f.cpu)==(a,a,old.WAIT,0,0,1,100);packed_faults+=1
    invalid_active=0
    for a in range(2,256):
        f.cpu.ram[new.ACTIVE:new.LAST+1]=bytes((a,new.pack(1,old.MENU_HOLD,1),50,150,99))
        f.cpu.run(new.BASE);assert new.project(f.cpu)==(a,0,old.WAIT,0,0,1,100);invalid_active+=1
    last_faults=0
    for kwargs in [{'flags':i} for i in range(256) if i!=old.VALID]+[{'rpm':1},{'rpm':256},{'vss':1},{'vss':256},{'crank':1},{'seq':0}]:
        f=Fixture();f.before_commit();f.tick(100,**kwargs);f.state(0,0,old.WAIT)
        f.tick(100,n=52);f.state(0,0,old.WAIT);calls+=f.calls;last_faults+=1
    f=Fixture();rng=random.Random(91406)
    for _ in range(5000):
        f.tick(rng.choice((0,10,11,89,90,100,101)),flags=old.VALID if rng.randrange(8) else 0,
               rpm=0 if rng.randrange(32) else 256,vss=0 if rng.randrange(32) else 1,crank=0 if rng.randrange(64) else 1)
    calls+=f.calls
    stock=load();image,mapping,alias,regions,_=build_reuse(stock)
    old_region=[(a,b) for n,a,b in regions if n=='synthetic menu (not connected)']
    assert len(old_region)==1 and old_region[0][0]==new.BASE
    for a,b in old_region:image[a:b]=stock[a:b]
    regions=[r for r in regions if r[0]!='synthetic menu (not connected)']
    lo=new.BASE;hi=lo+len(new.CODE);assert all(x==255 for x in image[lo:hi])
    assert any(lo>=a and hi<=b for a,b in REGIONS) and all(hi<=a or lo>=b for _,a,b in regions)
    rc12=[(0x3ec2,0x3fe8),(0x415a,0x41f0)]
    assert all(hi<=a or lo>=b for a,b in rc12) and all(b<=c or a>=d for _,a,b in regions for c,d in rc12)
    used=sum(b-a for _,a,b in regions)+len(new.CODE)
    f=Fixture(image);integrated=f.cpu.code;assert integrated[:0x2000]==stock[:0x2000]
    mutant=bytearray(integrated)
    for (_,_,_,offset,count),reuse in zip(GROUPS,REUSE):mutant[reuse+offset:reuse+offset+count]=bytes([0x33])*count
    stages=[]
    def observe(label):
        slot=new.project(f.cpu)[0]+1;checked=0
        for e,s,c,t in [(0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80)]:
            for ba,val,rpm in product((0,0xff),(0,t+1),(0,100,255)):
                args=(ba,e,s,c,val,rpm)
                orig=prepare(stock,1,*args);b=prepare(integrated,slot,*args);d=prepare(mutant,slot,*args)
                ra=watched_evaluate(orig,c);rb=watched_evaluate(b,c);rd=watched_evaluate(d,c)
                header=orig.reads[3];assert ra[0]==rb[0] and not rb[3]
                assert b.reads[3]==(alias.get(header,header) if slot==1 else mapping[header])
                assert (rd[0]==ra[0])==(slot==1);checked+=1
        stages.append({'stage':label,'active_slot':slot,'cases':checked})
    observe('boot');f.before_commit();observe('pending');f.tick(100,crank=1);observe('crank_abort')
    f.before_commit();f.tick(100);observe('confirmed');f.tick(0,n=30,rpm=900);observe('running');calls+=f.calls
    f=Fixture(image);observe('new_power_session');calls+=f.calls
    frame_cases=0
    for fault in ('duplicate','stale','crank','skew','clock'):
        q=FrameFixture();q.menu=Fixture();q.before_commit();z=q.make(100)
        if fault=='duplicate':z=replace(z,now_ms=z.now_ms-100)
        if fault=='stale':z=replace(z,vss=replace(z.vss,stamp_ms=z.now_ms-101))
        if fault=='crank':z=replace(z,crank=replace(z.crank,value=1))
        if fault=='skew':z=replace(z,crank=replace(z.crank,stamp_ms=z.now_ms-20))
        if fault=='clock':z=replace(z,clock_valid=False)
        q.send(z);q.menu.state(0,0,old.WAIT);q.ticks(100,60);q.menu.state(0,0,old.WAIT)
        q.before_commit();q.ticks(100,1);q.menu.state(1,1,old.WAIT);calls+=q.menu.calls;frame_cases+=1
    report={'scope':'synthetic compact machine-code ABI compared to v0.4 independent oracle; producer classification is host only',
            'persistent_bytes_v04':8,'persistent_bytes_v06':5,'input_bytes':8,
            'menu_bytes_v04':len(old.CODE),'menu_bytes_v06':len(new.CODE),'isolated_stack_scratch_bytes':2,
            'oracle_comparisons':calls,'boundary_matrix_cases':matrix,'packed_corruption_cases':packed_faults,
            'invalid_active_preserved_cases':invalid_active,'last_confirmation_faults':last_faults,
            'host_bridged_dispatcher':stages,'host_bridge_cases':sum(x['cases'] for x in stages),'host_frame_fault_recovery_cases':frame_cases,
            'physical_addresses_qualified':False,'candidate_code_interval':[f'{lo:04X}',f'{hi-1:04X}'],
            'candidate_map_total':used,'arithmetic_remainder_of_1229_with_RC12':1229-used-444,
            'interval_overlap_RC12':False,'no_programming_image':True}
    Path(__file__).with_name('menu-results-v06.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))

if __name__=='__main__':main()
