"""SW914 MapSwitch 0.4: synthetic TPS/engine-off menu, actual MCS-51 code.

Only an isolated emulator ABI, never physical RAM, never a firmware exporter.
The adapter supplies coherent fresh normalized samples, separately verified
engine/vehicle stop evidence, and a consecutive nominal 100 ms tick sequence.
No stock sensor addresses or scheduler are assumed.
"""
from mapswitch_v02 import Asm
from mcs51_subset import CPU
from dataclasses import dataclass

BASE=0x9D52
# Addresses are synthetic, overlap stock IRAM. Never reserve or install.
ACTIVE,PENDING,STATE,COUNT,AGE,SEEN,LAST,ZONE,TPS,FLAGS,RPM_LO,RPM_HI,VSS_LO,VSS_HI,CRANK,SEQ=range(0x60,0x70)
WAIT,ARMED,ENTRY,MENU_WAIT,MENU_READY,MENU_HOLD,SHORT_RELEASE=range(7)
LOW,MID,HIGH=range(3)
# For an example normalized 0..100 scale, NOT physical TPS thresholds.
LOW_MAX=10
HIGH_MIN=90
# 51 consecutive observations span 50 nominal 100 ms intervals.
LONG=51
TIMEOUT=200
# Exactly all 7 conditions, not just a truthy flag:
# ignition / TPS valid+fresh / RPM valid+fresh / VSS valid+fresh /
# crank valid+fresh / coherent snapshot / independently verified tick.
VALID=0x7f

def build(base=BASE):
    a=Asm(base)
    serial=0
    def mark(n):a.mark(n)
    def mov(d,v):a.emit(0x75,d,v)
    def copy(dst,src):a.emit(0x85,src,dst)
    def acc(d):a.emit(0xe5,d)
    def go(n):a.ajmp(n)
    def far(op,label):
        nonlocal serial
        # Conditional far branch via inverted short condition and page-local AJMP.
        serial+=1;n=f"skip_{serial}";a.branch({0x40:0x50,0x50:0x40,0x60:0x70,0x70:0x60}[op],n)
        go(label);mark(n)
    def ne(v,label,direct=False):
        nonlocal serial
        serial+=1;n=f"neq_{serial}"
        a.emit(0xb5 if direct else 0xb4,v,2);a.branch(0x80,n);go(label);mark(n)
    def eq(v,label):
        a.emit(0xb4,v,2);go(label)
    def maxval(d,v,label="cancel",near=False):
        acc(d);a.emit(0x24,256-(v+1));(a.branch(0x40,label) if near else far(0x40,label))
    def trans(s,c=0):
        mov(STATE,s);mov(COUNT,c);go("return")
    def high_or(label,near=False):
        acc(ZONE);(a.branch(0xb4,label,HIGH) if near else ne(HIGH,label))
    def high_step(near=False):
        a.emit(0x05,COUNT);acc(COUNT);(a.branch(0xb4,"return",LONG) if near else ne(LONG,"return"))
    def prologue():a.emit(0xc0,0xe0,0xc0,0xd0)
    mark("tick");prologue()
    acc(SEEN);a.branch(0xb4,"baseline",1)
    acc(LAST);a.emit(0x04);a.branch(0xb5,"baseline",SEQ)
    copy(LAST,SEQ)
    acc(FLAGS);a.branch(0xb4,"cancel",VALID)
    for d in (RPM_LO,RPM_HI,VSS_LO,VSS_HI,CRANK):
        acc(d);a.branch(0x70,"cancel")
    # Invalid active isn't repaired by a tick (especially while running).
    maxval(ACTIVE,1,near=True);maxval(PENDING,1,near=True);maxval(STATE,6,near=True)
    maxval(TPS,100,near=True);maxval(COUNT,50,near=True);maxval(AGE,TIMEOUT-1,near=True)
    go("classify")
    mark("baseline");mov(SEEN,1);copy(LAST,SEQ)
    mark("cancel");copy(PENDING,ACTIVE);mov(STATE,WAIT);mov(COUNT,0);mov(AGE,0);mov(ZONE,MID);go("return")
    mark("reset");prologue();mov(ACTIVE,0);mov(SEEN,0);mov(LAST,0);go("cancel")
    mark("classify")
    mov(ZONE,LOW);acc(TPS);a.emit(0x24,256-(LOW_MAX+1));a.branch(0x50,"time")
    mov(ZONE,MID);acc(TPS);a.emit(0x24,256-HIGH_MIN);a.branch(0x50,"time");mov(ZONE,HIGH)
    mark("time");acc(STATE);a.emit(0x24,253);a.branch(0x50,"dispatch")
    a.emit(0x05,AGE);acc(AGE);eq(TIMEOUT,"cancel") # age range checked before increment
    mark("dispatch");acc(STATE)
    for val,n in ((WAIT,"wait"),(ARMED,"armed"),(ENTRY,"entry"),(MENU_WAIT,"menu_wait"),(MENU_READY,"menu_ready"),(MENU_HOLD,"menu_hold")):
        eq(val,n)
    go("short_release")
    # Common released qualification for both initial/menu waiting states.
    mark("wait");mark("menu_wait")
    mark("release_wait");maxval(COUNT,1)
    acc(ZONE);a.branch(0x70,"clear_count");a.emit(0x05,COUNT);acc(COUNT);ne(2,"return")
    a.emit(0x05,STATE);go("clear_count") # WAIT->ARMED, MENU_WAIT->MENU_READY
    mark("clear_count");mov(COUNT,0);go("return")
    mark("armed");acc(COUNT);far(0x70,"cancel");high_or("return");trans(ENTRY,1)
    mark("entry");acc(COUNT);far(0x60,"cancel");high_or("entry_break",near=True);high_step(near=True)
    copy(PENDING,ACTIVE);mov(AGE,0);trans(MENU_WAIT)
    mark("entry_break");trans(WAIT)
    mark("menu_ready");acc(COUNT);far(0x70,"cancel");high_or("return",near=True);trans(MENU_HOLD,1)
    mark("menu_hold");acc(COUNT);far(0x60,"cancel");high_or("menu_break",near=True);high_step(near=True)
    copy(ACTIVE,PENDING);go("cancel")
    mark("menu_break");acc(COUNT);eq(1,"menu_wait_clear");trans(SHORT_RELEASE)
    mark("menu_wait_clear");trans(MENU_WAIT)
    mark("short_release");maxval(COUNT,1);acc(ZONE);eq(HIGH,"menu_wait_clear");far(0x70,"clear_count")
    a.emit(0x05,COUNT);acc(COUNT);a.branch(0xb4,"return",2)
    a.emit(0x63,PENDING,1);trans(MENU_READY)
    mark("return");a.emit(0xd0,0xd0,0xd0,0xe0,0x22)
    result=a.finish()
    return result,{k:base+v for k,v in a.labels.items()}

@dataclass(frozen=True)
class Sample:
    tps:int
    seq:int
    flags:int=VALID
    rpm:int=0
    vss:int=0
    crank:int=0

class Reference:
    """Independent host-level state transformation. No ECU semantics implied."""
    def __init__(self):
        self.active=0;self.seen=0;self.last=0;self.abort()
    def abort(self):
        self.pending=self.active;self.state=WAIT;self.count=self.age=0;self.zone=MID
    def snapshot(self):
        return self.active,self.pending,self.state,self.count,self.age,self.seen,self.last,self.zone
    def tick(self,s):
        consecutive=self.seen==1 and s.seq==(self.last+1)%256
        self.seen=1;self.last=s.seq
        if not consecutive or s.flags!=VALID or s.rpm or s.vss or s.crank or not 0<=s.tps<=100 or self.active not in (0,1) or self.pending not in (0,1) or not 0<=self.state<=6 or not 0<=self.count<=50 or not 0<=self.age<TIMEOUT:
            self.abort();return
        self.zone=LOW if s.tps<=LOW_MAX else HIGH if s.tps>=HIGH_MIN else MID
        if self.state>=MENU_WAIT:
            self.age+=1
            if self.age>=TIMEOUT:self.abort();return
        z=self.zone
        if self.state in (WAIT,MENU_WAIT,SHORT_RELEASE):
            if self.count>1:self.abort();return
            if self.state==SHORT_RELEASE and z==HIGH:
                self.state=MENU_WAIT;self.count=0;return
            self.count=self.count+1 if z==LOW else 0
            if self.count==2:
                if self.state==SHORT_RELEASE:self.pending=1-self.pending;self.state=MENU_READY
                else:self.state+=1
                self.count=0
            return
        if self.state in (ARMED,MENU_READY):
            if self.count:self.abort();return
            if z==HIGH:self.state=ENTRY if self.state==ARMED else MENU_HOLD;self.count=1
            return
        if self.count==0:self.abort();return
        if z!=HIGH:
            self.state=WAIT if self.state==ENTRY else SHORT_RELEASE if self.count>=2 else MENU_WAIT
            self.count=0;return
        self.count+=1
        if self.count==LONG:
            if self.state==ENTRY:self.pending=self.active;self.state=MENU_WAIT;self.count=self.age=0
            else:self.active=self.pending;self.abort()

CODE,LABELS=build()

class Harness:
    def __init__(self, base=BASE, image=None):
        body,self.labels=build(base);self.base=base
        code=bytearray(65536) if image is None else bytearray(image)
        assert image is None or all(x==255 for x in code[base:base+len(body)])
        code[base:base+len(body)]=body
        self.cpu=CPU(code);self.cpu.put(0x81,0xa0);self.cpu.put(0xd0,0x91);self.cpu.a=0x5a
        self.cpu.run(self.labels["reset"]);self.ref=Reference();self.seq=255;self.calls=0
        self.check()
    def check(self):
        assert tuple(self.cpu.ram[ACTIVE:ZONE+1])==self.ref.snapshot(),(tuple(self.cpu.ram[ACTIVE:ZONE+1]),self.ref.snapshot())
        assert self.cpu.get(0x81)==0xa0 and self.cpu.a==0x5a and self.cpu.get(0xd0)==0x90
    def tick(self,tps=0,n=1,flags=VALID,rpm=0,vss=0,crank=0,seq=None):
        for _ in range(n):
            self.seq=(self.seq+1)%256 if seq is None else seq
            s=Sample(tps,self.seq,flags,rpm,vss,crank)
            self.cpu.ram[TPS:SEQ+1]=bytes([s.tps,s.flags,s.rpm&255,s.rpm>>8,s.vss&255,s.vss>>8,s.crank,s.seq])
            old=bytes(self.cpu.ram);oldsfr=bytes(self.cpu.sfr)
            self.cpu.run(self.base);self.ref.tick(s);self.calls+=1;self.check()
            # No unrelated direct/indirect RAM, input, SFR or XDATA writes.
            assert self.cpu.ram[:ACTIVE]==old[:ACTIVE] and self.cpu.ram[ZONE+1:0xa1]==old[ZONE+1:0xa1]
            assert self.cpu.ram[0xa3:]==old[0xa3:] and self.cpu.sfr==oldsfr
            assert not self.cpu.xwrites
        return self.ref.snapshot()
    def state(self,active,pending,state):
        assert self.ref.snapshot()[:3]==(active,pending,state),self.ref.snapshot()
