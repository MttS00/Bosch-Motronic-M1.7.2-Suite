"""Compact v0.6 MCS-51 menu: isolated synthetic ABI only, no firmware export.

Five persistent bytes instead of eight. Full active byte retained so an
invalid selector cannot be silently rewritten during a tick. The packed
byte has 3 state bits, pending bit 4, seen bit 5, and reserved bits 3/6/7.
The producer supplies a validated LOW/MID/HIGH zone instead of normalized
TPS. Independent flags and full-width activity inputs remain unchanged.
All addresses are synthetic; no stock memory ownership is asserted.
"""
from mapswitch_v02 import Asm
from menu_v04 import (WAIT, ARMED, ENTRY, MENU_WAIT, MENU_READY, MENU_HOLD,
                     SHORT_RELEASE, LOW, MID, HIGH, LOW_MAX, HIGH_MIN,
                     LONG, TIMEOUT, VALID)
BASE=0x9d52
ACTIVE,PACK,COUNT,AGE,LAST=range(0x60,0x65)
ZONE,FLAGS,RPM_LO,RPM_HI,VSS_LO,VSS_HI,CRANK,SEQ=range(0x68,0x70)
STATE_MASK=7; PENDING=0x10; SEEN=0x20; RESERVED=0xc8


def build(base=BASE):
    a=Asm(base);serial=0
    def mark(n):a.mark(n)
    def mov(d,v):a.emit(0x75,d,v)
    def copy(dst,src):a.emit(0x85,src,dst)
    def acc(d):a.emit(0xe5,d)
    def go(n):a.ajmp(n)
    def far(op,label):
        nonlocal serial
        serial+=1;n=f'skip_{serial}';a.branch({0x40:0x50,0x50:0x40,0x60:0x70,0x70:0x60}[op],n)
        go(label);mark(n)
    def ne(v,label):
        nonlocal serial
        serial+=1;n=f'neq_{serial}';a.emit(0xb4,v,2);a.branch(0x80,n);go(label);mark(n)
    def eq(v,label):a.emit(0xb4,v,2);go(label)
    def maxval(d,v,label='cancel',near=False):
        acc(d);a.emit(0x24,256-(v+1));(a.branch(0x40,label) if near else far(0x40,label))
    def phase():acc(PACK);a.emit(0x54,STATE_MASK)
    def trans(s,c=0,old=None):
        if old is not None:
            if old!=s:a.emit(0x63,PACK,old^s)
        else:
            a.emit(0x53,PACK,0xf8)
            if s:a.emit(0x43,PACK,s)
        mov(COUNT,c);go('return')
    def high_or(label,near=False):
        acc(ZONE);(a.branch(0xb4,label,HIGH) if near else ne(HIGH,label))
    def high_step(near=False):
        a.emit(0x05,COUNT);acc(COUNT);(a.branch(0xb4,'return',LONG) if near else ne(LONG,'return'))
    def pending_from_active():
        nonlocal serial
        serial+=1;n=f'pending_{serial}'
        a.emit(0x53,PACK,0xef);acc(ACTIVE);a.branch(0xb4,n,1);a.emit(0x43,PACK,PENDING);mark(n)
    def prologue():a.emit(0xc0,0xe0,0xc0,0xd0)
    mark('tick');prologue()
    acc(PACK);a.emit(0x54,SEEN);a.branch(0x60,'baseline')
    acc(LAST);a.emit(0x04);a.branch(0xb5,'baseline',SEQ);copy(LAST,SEQ)
    acc(FLAGS);a.branch(0xb4,'cancel',VALID)
    for d in (RPM_LO,RPM_HI,VSS_LO,VSS_HI,CRANK):acc(d);a.branch(0x70,'cancel')
    maxval(ACTIVE,1,near=True);acc(PACK);a.emit(0x54,RESERVED);a.branch(0x70,'cancel')
    phase();a.branch(0xb4,'phase_ok',7);go('cancel');mark('phase_ok')
    maxval(ZONE,HIGH,near=True);maxval(COUNT,50,near=True);maxval(AGE,TIMEOUT-1,near=True)
    go('time')
    mark('baseline');a.emit(0x43,PACK,SEEN);copy(LAST,SEQ)
    mark('cancel');a.emit(0x53,PACK,SEEN);pending_from_active();mov(COUNT,0);mov(AGE,0);go('return')
    mark('reset');prologue();mov(ACTIVE,0);mov(PACK,0);mov(LAST,0);go('cancel')
    mark('time');phase();a.emit(0x24,253);a.branch(0x50,'dispatch')
    a.emit(0x05,AGE);acc(AGE);eq(TIMEOUT,'cancel')
    mark('dispatch');phase()
    for val,n in ((WAIT,'wait'),(ARMED,'armed'),(ENTRY,'entry'),(MENU_WAIT,'menu_wait'),(MENU_READY,'menu_ready'),(MENU_HOLD,'menu_hold')):eq(val,n)
    go('short_release')
    mark('wait');mark('menu_wait');maxval(COUNT,1)
    acc(ZONE);a.branch(0x70,'clear_count');a.emit(0x05,COUNT);acc(COUNT);ne(2,'return')
    a.emit(0x05,PACK);go('clear_count')
    mark('clear_count');mov(COUNT,0);go('return')
    mark('armed');acc(COUNT);far(0x70,'cancel');high_or('return');trans(ENTRY,1,ARMED)
    mark('entry');acc(COUNT);far(0x60,'cancel');high_or('entry_break',near=True);high_step()
    pending_from_active();mov(AGE,0);trans(MENU_WAIT,old=ENTRY)
    mark('entry_break');trans(WAIT,old=ENTRY)
    mark('menu_ready');acc(COUNT);far(0x70,'cancel');high_or('return',near=True);trans(MENU_HOLD,1,MENU_READY)
    mark('menu_hold');acc(COUNT);far(0x60,'cancel');high_or('menu_break',near=True);high_step(near=True)
    acc(PACK);a.emit(0x54,PENDING,0xc4,0xf5,ACTIVE);go('cancel')
    mark('menu_break');acc(COUNT);eq(1,'menu_wait_clear');trans(SHORT_RELEASE,old=MENU_HOLD)
    mark('menu_wait_clear');trans(MENU_WAIT)
    mark('short_release');maxval(COUNT,1);acc(ZONE);eq(HIGH,'menu_wait_clear');far(0x70,'clear_count')
    a.emit(0x05,COUNT);acc(COUNT);a.branch(0xb4,'return',2);a.emit(0x63,PACK,PENDING);trans(MENU_READY,old=SHORT_RELEASE)
    mark('return');a.emit(0xd0,0xd0,0xd0,0xe0,0x22)
    return a.finish(),{k:base+v for k,v in a.labels.items()}


def pack(pending,state,seen):
    assert pending in (0,1) and 0<=state<=7 and seen in (0,1)
    return (PENDING if pending else 0)|(SEEN if seen else 0)|state


def project(cpu):
    p=cpu.ram[PACK]
    return (cpu.ram[ACTIVE],int(bool(p&PENDING)),p&STATE_MASK,
            cpu.ram[COUNT],cpu.ram[AGE],int(bool(p&SEEN)),cpu.ram[LAST])


def classify(tps):
    if type(tps) is not int or not 0 <= tps <= 100:return 255
    return LOW if tps<=LOW_MAX else HIGH if tps>=HIGH_MIN else MID

CODE,LABELS=build()
