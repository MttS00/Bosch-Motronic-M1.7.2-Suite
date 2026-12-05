"""Tests use synthetic memory only; they do not read a real ECU."""
from pathlib import Path
import binascii, hashlib, json, random, tempfile, contextlib, io
from reader_core import assemble
from rom_capture import decode_capture, verify_pair, CaptureError, main

def encode_reference(rom):
    out=bytearray()
    for offset in range(0,8192,32):
        body=bytes([1])+offset.to_bytes(2,'big')+bytes([32])+rom[offset:offset+32]
        out.extend(b'BMR1'+body+binascii.crc_hqx(body,0xffff).to_bytes(2,'big'))
    return bytes(out)

def emulate(rom,origin=0x9000,tx=0xff00):
    core,labels=assemble(origin,tx)
    code=bytearray([0xff]*65536);code[:8192]=rom;code[origin:origin+len(core)]=core
    before=bytes(code)
    ram=bytearray(256);sfr=bytearray(256);sfr[0x81]=0x60
    pc=origin;output=bytearray();reads=[];writes=[];steps=0;max_sp=0x60
    def direct(a):return ram[a] if a<128 else sfr[a]
    def write(a,v):
        assert a<128 or a in (0x81,0x82,0x83,0xd0,0xe0),hex(a)
        if a<128:ram[a]=v&255
        else:sfr[a]=v&255
        writes.append(a)
    def push(v):
        nonlocal max_sp
        sfr[0x81]+=1;ram[sfr[0x81]]=v&255;max_sp=max(max_sp,sfr[0x81])
    def pop():
        v=ram[sfr[0x81]];sfr[0x81]-=1;return v
    def ret():
        high=pop();return high*256+pop()
    push(0xff);push(0xff) # synthetic caller's return address
    for steps in range(3000000):
        if pc==0xffff:break
        if pc==tx:
            output.append(sfr[0xe0]);pc=ret();continue
        op,v,w=code[pc:pc+3];n=1;j=None
        a=sfr[0xe0];c=(sfr[0xd0]>>7)&1
        rel=lambda x,size:pc+size+(x if x<128 else x-256)
        def carry(value):write(0xd0,(sfr[0xd0]&0x7f)|(value<<7))
        if op==0x90:write(0x83,v);write(0x82,w);n=3
        elif 0x78<=op<=0x7f:write(op-0x78,v);n=2
        elif op==0x74:write(0xe0,v);n=2
        elif op==0x12:
            push((pc+3)&255);push((pc+3)>>8);n=3;j=v*256+w
        elif op==0xe5:write(0xe0,direct(v));n=2
        elif op==0xe4:write(0xe0,0)
        elif op==0x93:
            address=(((sfr[0x83]<<8)|sfr[0x82])+a)&65535
            reads.append(address);write(0xe0,code[address])
        elif op==0xa3:
            value=(((sfr[0x83]<<8)|sfr[0x82])+1)&65535
            write(0x83,value>>8);write(0x82,value&255)
        elif 0xd8<=op<=0xdf:
            n=2;reg=op-0xd8;write(reg,ram[reg]-1)
            if ram[reg]:j=rel(v,2)
        elif 0xe8<=op<=0xef:write(0xe0,ram[op-0xe8])
        elif 0xf8<=op<=0xff:write(op-0xf8,a)
        elif op==0xb4:
            n=3;carry(int(a<v))
            if a!=v:j=rel(w,3)
        elif op==0x22:j=ret()
        elif op==0xc0:push(direct(v));n=2
        elif op==0xd0:write(v,pop());n=2
        elif 0x68<=op<=0x6f:write(0xe0,a^ram[op-0x68])
        elif op==0x64:write(0xe0,a^v);n=2
        elif op==0xc3:carry(0)
        elif op==0x33:write(0xe0,((a<<1)|c)&255);carry(a>>7)
        elif op==0x50:
            n=2
            if not c:j=rel(v,2)
        else:raise AssertionError((hex(pc),hex(op)))
        pc=j if j is not None else pc+n
    else:raise AssertionError('instruction limit')
    assert reads==list(range(8192)),(len(reads),reads[-5:])
    assert bytes(code)==before
    assert sfr[0x81]==0x60 and max_sp<=0x67
    assert set(writes)<=set(range(8))|{0x82,0x83,0xd0,0xe0}
    assert bytes(output)==encode_reference(rom)
    assert decode_capture(output)==rom
    return bytes(output),steps+1,len(core),max_sp-0x60

assert binascii.crc_hqx(b'123456789',0xffff)==0x29b1
rng=random.Random(276914)
images=[bytes(rng.randrange(256) for _ in range(8192)),bytes(range(256))*32]
stats=[]
for i,rom in enumerate(images):
    capture,steps,size,stack=emulate(rom,0x9000+i*0x100,0xff00)
    recovered,report=verify_pair(capture,capture,sum(rom)&65535)
    assert recovered==rom
    stats.append({'instructions':steps,'core_bytes':size,'stack_bytes_including_caller':stack})

bad_cases=0
capture=encode_reference(images[0])
def reject(data):
    global bad_cases
    try:decode_capture(data)
    except CaptureError:bad_cases+=1;return
    raise AssertionError('Invalid capture accepted')
for start in (0,42,42*127,42*255):
    for byte in range(42):
        b=bytearray(capture);b[start+byte]^=1;reject(b)
for b in (capture[:-1],capture[1:],capture+bytes(42),capture[42:],capture[:42]+capture,
          capture[42:84]+capture[:42]+capture[84:]):reject(b)
for v in (0,255):reject(encode_reference(bytes([v])*8192))
other=bytearray(images[0]);other[0]^=1
try:verify_pair(capture,encode_reference(other),sum(images[0])&65535)
except CaptureError:bad_cases+=1
else:raise AssertionError('Two different acquisitions accepted')
try:verify_pair(capture,capture,0)
except CaptureError:bad_cases+=1
else:raise AssertionError('Wrong aggregate accepted')

with tempfile.TemporaryDirectory() as tmp:
    p=Path(tmp);(p/'a.capture').write_bytes(capture);(p/'b.capture').write_bytes(capture)
    args=[str(p/'a.capture'),str(p/'b.capture'),'--expected-sum',f'{sum(images[0])&65535:x}']
    with contextlib.redirect_stdout(io.StringIO()):
        assert main(args+['--out',str(p/'rom.dat')])==0
        assert (p/'rom.dat').read_bytes()==images[0]
        assert main(args+['--out',str(p/'rom.dat')])==1
        assert main([str(p/'a.capture'),str(p/'a.capture')])==1

result={'status':'passed','core_emulation':stats,'negative_capture_cases':bad_cases,
        'crc16_known_vector':'123456789 -> 29B1','core_reads':'exactly CODE0000..1FFF once per run',
        'code_memory_unchanged':True,'core_contains_no_MOVX_or_flash_programming':True,
        'ports_and_actuator_registers_not_written_by_core':True,'exclusive_output_and_same_capture_rejection':True,
        'hardware_validation':False,'flashable_image_included':False,
        'limits':'Synthetic internal memory, abstract TX callback; no boot, watchdog, electrical interface or MCU-specific read-access verification.'}
Path(__file__).with_name('TEST_RESULTS.json').write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
