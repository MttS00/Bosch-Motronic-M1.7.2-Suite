"""Executable 8051 pedal-menu module, with a synthetic wiring/tick contract.

This module is assembled at CODE A000 solely in a test buffer and uses
synthetic RAM 60..68, which is NOT free in stock SW914. It is not installable.
One invocation = one hypothetical 100 ms scheduler tick. SAFE must be exactly
1 (all external safety conditions and freshness checks validated).
"""
import json
import random
from pathlib import Path
from mcs51_subset import CPU
from mapswitch_v02 import Asm

BASE=0xa000
ACTIVE,PENDING,STATE,HOLD,IDLE,STABLE,PREV,RAW,SAFE=range(0x60,0x69)
WAIT,READY,ENTRY,MENU_WAIT,MENU_READY,MENU_HOLD=range(6)
LONG=50
TIMEOUT=200

def build(base=BASE):
    a=Asm(base)
    def mov(addr,x):a.emit(0x75,addr,x)
    def copy(dst,src):a.emit(0x85,src,dst)
    def acc(addr):a.emit(0xe5,addr)
    def ret():a.emit(0x22)
    def eq(value,yes):
        # If A == value then page-local jump; otherwise skip it.
        a.emit(0xb4,value,2);a.ajmp(yes)
    def trans(state,hold=0):
        a.emit(0x74,state);a.ajmp("trans1" if hold else "trans0")
    a.mark("tick")
    acc(ACTIVE);a.emit(0x24,0xfe);a.branch(0x40,"reset")
    acc(PENDING);a.emit(0x24,0xfe);a.branch(0x40,"cancel")
    acc(SAFE);a.branch(0xb4,"cancel",1)
    acc(RAW);a.emit(0x24,0xfe);a.branch(0x50,"raw_ok")
    a.mark("cancel");copy(PENDING,ACTIVE);mov(STATE,WAIT);mov(HOLD,0);mov(IDLE,0)
    mov(STABLE,1);mov(PREV,1);ret()
    a.mark("reset");mov(ACTIVE,0);a.branch(0x80,"cancel")
    a.mark("raw_ok")
    acc(RAW);a.branch(0xb5,"update_prev",PREV);copy(STABLE,RAW)
    a.mark("update_prev");copy(PREV,RAW)
    acc(STATE);a.emit(0x24,0xfa);a.branch(0x40,"cancel")
    acc(STATE);a.emit(0x24,0xfd);a.branch(0x50,"dispatch")
    a.emit(0x05,IDLE);acc(IDLE);a.branch(0xb4,"dispatch",TIMEOUT);a.branch(0x80,"cancel")
    a.mark("dispatch")
    acc(STATE)
    for i,label in enumerate(("wait","ready","entry","menu_wait","menu_ready")):
        eq(i,label)
    # STATE was already checked to be 0..5 above.
    a.ajmp("menu_hold")
    a.mark("wait")
    acc(STABLE);a.branch(0x70,"return");trans(READY)
    a.mark("ready")
    acc(STABLE);a.branch(0x60,"return");trans(ENTRY,1)
    a.mark("entry")
    acc(STABLE);a.branch(0x60,"ready_now");a.emit(0x05,HOLD);acc(HOLD);a.branch(0xb4,"return",LONG)
    copy(PENDING,ACTIVE);trans(MENU_WAIT)
    a.mark("ready_now");trans(READY)
    a.mark("menu_wait")
    acc(STABLE);a.branch(0x70,"return");trans(MENU_READY)
    a.mark("menu_ready")
    acc(STABLE);a.branch(0x60,"return");trans(MENU_HOLD,1)
    a.mark("menu_hold")
    acc(STABLE);a.branch(0x60,"short");a.emit(0x05,HOLD);acc(HOLD);a.branch(0xb4,"return",LONG)
    copy(ACTIVE,PENDING);a.ajmp("cancel")
    a.mark("short");a.emit(0x63,PENDING,1);trans(MENU_READY)
    a.mark("trans1");mov(HOLD,1);a.branch(0x80,"trans_common")
    a.mark("trans0");mov(HOLD,0)
    a.mark("trans_common");a.emit(0xf5,STATE);mov(IDLE,0);ret()
    a.mark("return");ret()
    return a.finish(),{k:base+v for k,v in a.labels.items()}

CODE,LABELS=build()

class Reference:
    def __init__(self):self.active=0;self.cancel()
    def cancel(self):
        self.pending=self.active;self.state=WAIT;self.hold=self.idle=0
        self.stable=self.prev=1
    def tick(self,raw,safe):
        if self.active not in (0,1):self.active=0;self.cancel();return
        if self.pending not in (0,1) or safe!=1 or raw not in (0,1):self.cancel();return
        if raw==self.prev:self.stable=raw
        self.prev=raw
        if self.state not in range(6):self.cancel();return
        if self.state>=MENU_WAIT:
            self.idle+=1
            if self.idle==TIMEOUT:self.cancel();return
        if self.state==WAIT:
            if not self.stable:self.state=READY;self.hold=self.idle=0
        elif self.state==READY:
            if self.stable:self.state=ENTRY;self.hold=1;self.idle=0
        elif self.state==ENTRY:
            if not self.stable:self.state=READY;self.hold=self.idle=0
            else:
                self.hold+=1
                if self.hold==LONG:
                    self.pending=self.active;self.state=MENU_WAIT;self.hold=self.idle=0
        elif self.state==MENU_WAIT:
            if not self.stable:self.state=MENU_READY;self.hold=self.idle=0
        elif self.state==MENU_READY:
            if self.stable:self.state=MENU_HOLD;self.hold=1;self.idle=0
        elif self.state==MENU_HOLD:
            if not self.stable:
                self.pending^=1;self.state=MENU_READY;self.hold=self.idle=0
            else:
                self.hold+=1
                if self.hold==LONG:self.active=self.pending;self.cancel()
    def snapshot(self):return (self.active,self.pending,self.state,self.hold,self.idle,self.stable,self.prev)

class Harness:
    def __init__(self,base=BASE,image=None):
        body,self.labels=build(base);self.base=base
        c=bytearray(65536) if image is None else bytearray(image)
        if image is not None:assert all(x==255 for x in c[base:base+len(body)])
        c[base:base+len(body)]=body
        self.cpu=CPU(c);self.cpu.put(0x81,0xa0);self.ref=Reference()
        self.count=0;self.cpu.run(self.labels["reset"])
        self.compare()
    def compare(self):
        assert tuple(self.cpu.ram[ACTIVE:PREV+1])==self.ref.snapshot()
        assert self.cpu.get(0x81)==0xa0
    def tick(self,raw,safe=1,n=1):
        for _ in range(n):
            self.cpu.ram[RAW]=raw;self.cpu.ram[SAFE]=safe
            self.cpu.run(self.base);self.ref.tick(raw,safe);self.compare();self.count+=1
        return self.ref.snapshot()
    def state(self,active,pending,state):
        assert self.ref.snapshot()[:3]==(active,pending,state),self.ref.snapshot()

def tests():
    total=0;scenarios=0
    def finish(h):
        nonlocal total,scenarios
        total+=h.count;scenarios+=1
    h=Harness()
    h.tick(1,n=100);h.state(0,0,WAIT) # held on boot cannot arm
    h.tick(0,n=2);h.state(0,0,READY)
    h.tick(1,n=50);h.state(0,0,ENTRY) # first sample does not count
    h.tick(1);h.state(0,0,MENU_WAIT)
    h.tick(1,n=20);h.state(0,0,MENU_WAIT)
    h.tick(0,n=2);h.state(0,0,MENU_READY)
    h.tick(1,n=3);h.tick(0,n=2);h.state(0,1,MENU_READY)
    h.tick(1,n=51);h.state(1,1,WAIT)
    h.tick(1,n=70);h.state(1,1,WAIT)
    h.tick(0,n=2);h.state(1,1,READY)
    h.tick(1,n=51);h.tick(0,n=2);h.tick(1,n=4);h.tick(0,n=2)
    h.state(1,0,MENU_READY)
    h.tick(1,n=51);h.state(0,0,WAIT);finish(h)
    # Unsafe or unknown signal immediately cancels while preserving active.
    for unsafe in (0,2,255):
        h=Harness();h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2)
        h.tick(1,n=4);h.tick(0,n=2);h.state(0,1,MENU_READY)
        h.tick(1,n=49);h.tick(1,safe=unsafe);h.state(0,0,WAIT)
        h.tick(1,n=60);h.state(0,0,WAIT);finish(h)
    h=Harness();h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2)
    h.tick(1);h.tick(0);h.state(0,0,MENU_READY) # one-sample bounce
    h.tick(0,n=198);h.state(0,0,WAIT) # timeout
    h.tick(0,n=2);h.state(0,0,READY);finish(h)
    # Last-moment invalid raw input cannot become a press.
    h=Harness();h.tick(0,n=2);h.tick(1,n=51);h.tick(0,n=2)
    h.tick(1,n=4);h.tick(0,n=2);h.tick(1,n=50)
    h.tick(255);h.state(0,0,WAIT);finish(h)
    # Deterministic varied-duration sequences: compare every tick to independent model.
    rng=random.Random(914)
    for _ in range(100):
        h=Harness()
        for _ in range(25):
            raw=rng.choices([0,1,2],[49,49,2])[0];safe=rng.choices([1,0,2],[94,5,1])[0]
            h.tick(raw,safe,rng.randint(1,80))
        finish(h)
    result={"status":"PASS - synthetic tick and RAM ABI only",
        "module_bytes":len(CODE),"synthetic_code_base":f"{BASE:04X}",
        "synthetic_state_addresses":"60-68 (not available on stock ECU)",
        "scenarios":scenarios,"tick_comparisons":total,
        "nominal_tick_ms":100,"debounce_samples":2,
        "long_press_debounced_ticks":LONG,"inactivity_ticks":TIMEOUT,
        "module_hex":CODE.hex(" ").upper(),
        "warning":"No scheduler, brake/speed signal, persistence or RAM allocation implemented."}
    print(json.dumps(result,indent=2))
    Path(__file__).with_name("menu-results-v02.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")

if __name__=="__main__":tests()
