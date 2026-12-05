from pathlib import Path
import json, random, struct, sys, hashlib
sys.path.insert(0,'/tmp/bmw914_tools')
import pefile
from unicorn import Uc, UC_ARCH_X86, UC_MODE_32, UC_HOOK_MEM_WRITE
from unicorn.x86_const import UC_X86_REG_ESP,UC_X86_REG_EAX

PACKAGE=Path('output/sw914_xdf_package')
pe=pefile.PE(str(PACKAGE/'BMW_M172_276_914_Checksum.dll'))
assert pe.FILE_HEADER.Machine==0x14c
assert not getattr(pe,'DIRECTORY_ENTRY_IMPORT',[])
base=pe.OPTIONAL_HEADER.ImageBase
exports={x.name.decode():base+x.address for x in pe.DIRECTORY_ENTRY_EXPORT.symbols}
assert set(exports)=={'MMCSGetChecksumPluginInfo','MMCSGetChecksumInfo','MMCSCalculateChecksum','MMCSGetLastErrorMessage'}
uc=Uc(UC_ARCH_X86,UC_MODE_32)
uc.mem_map(base,(pe.OPTIONAL_HEADER.SizeOfImage+4095)&~4095)
uc.mem_write(base,pe.get_memory_mapped_image())
DATA,STRUCT,STACK,STOP=0x02000000,0x03000000,0x04000000,0x05000000
for a,size in [(DATA,0x10000),(STRUCT,0x10000),(STACK,0x10000),(STOP,0x1000)]:uc.mem_map(a,size)
data_writes=[]
def write_hook(uc,access,address,size,value,user):
 if DATA<=address<DATA+0x10000:data_writes.append((address-DATA,size))
uc.hook_add(UC_HOOK_MEM_WRITE,write_hook)
def call(name,*args):
 sp=STACK+0x8000
 uc.mem_write(sp,struct.pack('<'+'I'*(len(args)+1),STOP,*args))
 uc.reg_write(UC_X86_REG_ESP,sp)
 uc.emu_start(exports[name],STOP,count=10000000)
 return uc.reg_read(UC_X86_REG_EAX)
uc.mem_write(STRUCT,struct.pack('<I',708)+bytes(704))
assert call('MMCSGetChecksumPluginInfo',STRUCT)==0
info=bytes(uc.mem_read(STRUCT,708))
assert struct.unpack_from('<I',info,4)[0]==1
assert struct.unpack_from('<I',info,24)[0]==1
assert info[8:24].hex()=='d9c989779001d24b9e31a10518791476'
uc.mem_write(STRUCT,struct.pack('<I',588)+bytes(584))
assert call('MMCSGetChecksumInfo',0,STRUCT)==0
assert struct.unpack('<I',uc.mem_read(STRUCT+584,4))[0]==32768
assert call('MMCSGetChecksumInfo',1,STRUCT)!=0

original=Path('upload/Bin ori E36.BIN').read_bytes()
assert hashlib.sha256(original).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
def expected(b):return (sum(b[:0x1f00])+sum(b[0x2000:])+0xb51f)&65535
def repair(b,length=None,index=0,structure_size=56):
 uc.mem_write(DATA,bytes(b))
 uc.mem_write(STRUCT,struct.pack('<14I',structure_size,index,DATA,len(b) if length is None else length,0,0x7fff,0,0x1f00,16,0,8,0,0,0))
 data_writes.clear();hr=call('MMCSCalculateChecksum',STRUCT)
 out=bytes(uc.mem_read(DATA,len(b)))
 if hr==0:
  assert data_writes==[(0x1f00,1),(0x1f01,1)],data_writes
  assert out[:0x1f00]==bytes(b[:0x1f00]) and out[0x1f02:]==bytes(b[0x1f02:])
 else:assert out==bytes(b) and not data_writes
 return hr,out

# Independent execution of the actual 8051 checksum routine, with interrupts
# inactive. Internal bytes are used only for their verified aggregate sum.
internal=Path('upload/TotalCombinedROM.bin').read_bytes()[:0x2000]
assert sum(internal)&65535==0xb51f
def ecu_check(b):
 code=internal+b[0x2000:]+b[:0x2000]
 regs=[0]*8;a=0;c=0;dptr=0;pc=0x860e;bits={}
 for _ in range(800000):
  op=code[pc];v=code[pc+1];w=code[pc+2];n=1;j=None
  rel=lambda val,size:pc+size+(val if val<128 else val-256)
  if 0x78<=op<=0x7f:n=2;regs[op-0x78]=v
  elif op==0x90:n=3;dptr=(v<<8)|w
  elif op==0xe4:a=0
  elif 0xf8<=op<=0xff:regs[op-0xf8]=a
  elif op==0x93:a=code[(dptr+a)&65535]
  elif op==0x28:
   total=a+regs[0];a=total&255;c=total>>8
  elif op==0x50:
   n=2
   if not c:j=rel(v,2)
  elif op==0x09:regs[1]=(regs[1]+1)&255
  elif op==0xa3:dptr=(dptr+1)&65535
  elif op in (0x20,0x30):
   n=3;value=bits.get(v,0)
   if (op==0x20 and value) or (op==0x30 and not value):j=rel(w,3)
  elif op==0xd2:n=2;bits[v]=1
  elif op==0xc2:n=2;bits[v]=0
  elif op==0xe5:
   n=2;assert v in (0x82,0x83);a=(dptr&255) if v==0x82 else dptr>>8
  elif op==0xb5:
   n=3;assert v in (2,3);c=int(a<regs[v])
   if a!=regs[v]:j=rel(w,3)
  elif op==0x75:n=3;assert (v,w)==(0x68,0x46)
  elif op==0xc3:c=0
  elif op in (0x98,0x99):
   value=a-regs[op-0x98]-c;c=int(value<0);a=value&255
  elif op==0x70:
   n=2
   if a:j=rel(v,2)
  elif op==0x22:return bits.get(0xd5,0)==0,(regs[1]<<8)|regs[0]
  else:raise RuntimeError((hex(pc),hex(op)))
  pc=j if j is not None else pc+n
 raise RuntimeError('8051 instruction limit')


assert original==Path('upload/Bin ori E36 2.BIN').read_bytes()
assert repair(original)==(0,original)
assert ecu_check(original)==(True,0xc6a2)
for address in [0x4000,0x41b3,0x4992,0x5000,0x5920,0x5b94,0x5fc9,0x5fff]:
 b=bytearray(original);b[address]^=1
 assert not ecu_check(bytes(b))[0]
 hr,fixed=repair(b);assert hr==0 and int.from_bytes(fixed[0x1f00:0x1f02],'big')==expected(b)
 assert ecu_check(fixed)[0]
 assert repair(fixed)[1]==fixed
rng=random.Random(276914)
for _ in range(24):
 b=bytearray(original)
 for _ in range(30):b[rng.randrange(0x4000,0x6000)]=rng.randrange(256)
 hr,out=repair(b);assert hr==0 and int.from_bytes(out[0x1f00:0x1f02],'big')==expected(b)
 assert ecu_check(out)[0] and repair(out)[1]==out
for address in [0,0x1eff,0x1f02,0x2100,0x6000,0x60e,0x7fff]:
 b=bytearray(original);b[address]^=1;assert repair(b)[0]!=0
assert repair(Path('upload/bmwe36compact316ori.BIN').read_bytes())[0]!=0
for kwargs in [{'length':32767},{'length':65536},{'index':1},{'structure_size':52}]:assert repair(original,**kwargs)[0]!=0
for off in [0x1f00,0x1f01]:
 b=bytearray(original);b[off]^=255;assert repair(b)[1]==original
for field,value in [(4,1),(5,0x7ffe),(7,0x2000),(8,8),(9,1),(10,16),(11,1)]:
 uc.mem_write(DATA,original)
 args=[56,0,DATA,32768,0,0x7fff,0,0x1f00,16,0,8,0,0,0];args[field]=value
 uc.mem_write(STRUCT,struct.pack('<14I',*args));data_writes.clear()
 assert call('MMCSCalculateChecksum',STRUCT)==0
 assert data_writes==[(0x1f00,1),(0x1f01,1)] and bytes(uc.mem_read(DATA,32768))==original
uc.mem_write(DATA,original)
uc.mem_write(STRUCT,struct.pack('<14I',56,0,DATA,32768,0,0,0,0,0,0,0,0,0,0))
assert call('MMCSCalculateChecksum',STRUCT)==0 and bytes(uc.mem_read(DATA,32768))==original
assert call('MMCSCalculateChecksum',0)!=0
assert call('MMCSGetChecksumPluginInfo',0)!=0
assert call('MMCSGetLastErrorMessage',STRUCT,256)==0
assert bytes(uc.mem_read(STRUCT,256)).split(b'\0')[0]
import xml.etree.ElementTree as ET
xdf=ET.parse(PACKAGE/'M43B16_276_SW914_Raw_Research_v1.xdf').getroot()
assert len(xdf.findall('XDFCHECKSUM'))==1
assert len(xdf.findall('XDFTABLE'))==180 and len(xdf.findall('XDFCONSTANT'))==29
assert xdf.find('.//pluginmoduleid').text=='7789c9d9-0190-4bd2-9e31-a10518791476'
# Mutate first and last cells of every XDF object in one image.
all_maps=bytearray(original)
for item in xdf:
 if item.tag not in ('XDFTABLE','XDFCONSTANT'):continue
 e=item.find("XDFAXIS[@id='z']/EMBEDDEDDATA") if item.tag=='XDFTABLE' else item.find('EMBEDDEDDATA')
 start=int(e.get('mmedaddress'),0)
 length=int(e.get('mmedrowcount','1'))*int(e.get('mmedcolcount','1'))*int(e.get('mmedelementsizebits'))//8
 assert 0x4000<=start<=start+length-1<0x6000
 for address in set((start,start+length-1)):all_maps[address]^=1
hr,mapped=repair(all_maps)
assert hr==0 and ecu_check(mapped)[0]
assert int.from_bytes(mapped[0x1f00:0x1f02],'big')==expected(all_maps)
# The user-provided TunerPro result must also remain byte-for-byte unchanged.
owner_saved=Path('upload/BMW_914_test_salvataggio - Piccola modifica - checksum.bin').read_bytes()
assert repair(owner_saved)==(0,owner_saved)

assert hashlib.sha256(Path('upload/Bin ori E36.BIN').read_bytes()).hexdigest()==hashlib.sha256(original).hexdigest()
report={'status':'passed','profile':'SW1267357914','profile_sha256':hashlib.sha256(original).hexdigest(),'guard_crc32':'06A84D98','permitted_edit_window':'4000..5FFF', 'dll_machine':'PE32 i386','dll_imports':[], 'exports':sorted(exports),'stored_and_calculated':'C6A2','routine_code_address':'860E','internal_rom_aggregate':'B51F inferred, not directly read', 'original_unchanged':True,'single_byte_cases':8,'random_30_byte_cases':24,'8051_execution_checked_for_all_accepted_cases':True,'idempotency':True,'wrong_profile_code_and_arguments_rejected_without_writes':True,'optional_xdf_hint_variations_accepted':7,'plugin_version':'1.1.0','checksum_bytes_only_written':True,'xdf':'180 raw tables, 29 raw constants, 1 checksum','validation_limit':'DLL x86 code and ABI executed under Unicorn. 8051 routine interpreted with a surrogate internal ROM matching the inferred aggregate; interrupts inactive. v1.0.1 was tested in TunerPro by the owner (54D9:21->50 and checksum C6A2->C6D1). v1.1.0 has no new GUI or vehicle test.'}
(PACKAGE/'TEST_RESULTS.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
