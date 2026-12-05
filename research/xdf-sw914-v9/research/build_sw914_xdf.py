"""Build a separate, raw-unit SW914 research XDF without modifying either BIN."""
from pathlib import Path
from copy import deepcopy
import contextlib, io, re, json, hashlib, csv, zlib
import xml.etree.ElementTree as E
import dis51

ROOT=Path(__file__).resolve().parent
OUT=ROOT/'output/sw914_xdf_package'
OUT.mkdir(exist_ok=True)
A=(ROOT/'upload/bmwe36compact316ori.BIN').read_bytes()
B=(ROOT/'upload/Bin ori E36.BIN').read_bytes()
assert len(A)==len(B)==32768
assert hashlib.sha256(B).hexdigest()=='defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a'
source=E.parse(ROOT/'output/M43B16_276_compatibile.xdf').getroot()

def instructions(b,start,end):
    dis51.b=b
    out=io.StringIO()
    with contextlib.redirect_stdout(out):dis51.dis(start,end)
    return [(int(s[:4],16),bytes.fromhex(s[5:14])) for s in out.getvalue().splitlines()]

# Entire homologous external selector section: instruction lengths, opcodes,
# direct operands, branch offsets and flags match. Only absolute destinations
# and calibration pointer immediates relocate.
ia=instructions(A,0x7369,0x76cf)
ib=instructions(B,0x76c4,0x7a2a)
assert len(ia)==len(ib)
dptr={};paired_bases=[]
for (pa,a),(pb,b) in zip(ia,ib):
    assert pb-pa==0x35b and len(a)==len(b) and a[0]==b[0]
    if a[0]==0x90:
        x=int.from_bytes(a[1:],'big');y=int.from_bytes(b[1:],'big')
        dptr.setdefault(x,set()).add(y)
    elif a[0] in (0x02,0x12):pass
    elif a[0]==0x75 and a[1] in (0x73,0x74,0x75,0x76):assert a[:2]==b[:2]
    else:assert a==b,(hex(pa),a.hex(),b.hex())
for k,((pa,a),(pb,b)) in enumerate(zip(ia,ib)):
    if a[:2]==b'\x75\x73':
        a2=ia[k+1][1];b2=ib[k+1][1]
        assert a2[:2]==b2[:2]==b'\x75\x74'
        paired_bases.append({'code_591':f'{pa:04X}','code_914':f'{pb:04X}',
                             'base_591':f'{a[2]*256+a2[2]:04X}',
                             'base_914':f'{b[2]*256+b2[2]:04X}'})

# Relocations are segmented because SW914 inserts six 12-row maps and four
# 16-row maps into the pointer vector. A global offset is incorrect.
ptr={};evidence={}
for p in range(0x4420,0x4574,2):
    q=p+(0x170 if p<0x4546 else 0x17c if p<0x454a else 0x184)
    x=int.from_bytes(A[p:p+2],'big');y=int.from_bytes(B[q:q+2],'big')
    assert x not in ptr or ptr[x]==y
    ptr[x]=y;evidence.setdefault(x,[]).append((p,q))

def axis(b,a):
    n=b[a+1];assert 1<=n<=32
    steps=b[a+2:a+2+n]
    pts=[256-sum(steps[i:]) for i in range(n)]
    assert all(0<=v<=255 for v in pts) and all(x<y for x,y in zip(pts,pts[1:]))
    return b[a],pts,a+2+n

def text(n,tag,value):
    e=n.find(tag)
    if e is None:e=E.SubElement(n,tag)
    e.text=str(value)

def raw_math(n):
    for m in n.findall('MATH'):n.remove(m)
    m=E.SubElement(n,'MATH',equation='X');E.SubElement(m,'VAR',id='X')

def labels(t,key,pts,signal=None):
    a=t.find(f"XDFAXIS[@id='{key}']")
    text(a,'indexcount',len(pts));text(a,'units',f'RAM{signal:02X} raw (reconstructed)' if signal is not None else 'Index')
    for e in a.findall('LABEL'):a.remove(e)
    for i,v in enumerate(pts):E.SubElement(a,'LABEL',index=str(i),value=str(v))
    raw_math(a)

root=E.parse(ROOT/'output/checksum_914_package/M43B16_276_SW914_Checksum_Only.xdf').getroot()
header=root.find('XDFHEADER')
for cat in header.findall('CATEGORY'):header.remove(cat)
categories=['01 - Engine speed limits - raw candidates','02 - Injection family - candidates',
            '03 - Spark family - candidates','04 - Signal and timing controls - research',
            '05 - ADC and thresholds - research','06 - Other maps - research',
            '07 - Additional SW914 maps - unassigned','08 - Checksum']
for i,name in enumerate(categories):E.SubElement(header,'CATEGORY',index=hex(i),name=name)
text(header,'deftitle','BMW M43B16 - Bosch 0261203276 - SW1267357914 - Raw Research v1')
text(header,'description','SW1267357914 only, 32768 bytes. Original SHA256 defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a. Addresses and table structures checked against owner BIN. Raw cells and reconstructed raw axes; inherited function names are hypotheses. No validated RPM, load %, degrees or ms conversions. Requires BMW_M172_276_914_Checksum.dll v1.1.0 or newer for maps above 5AFF. Internal MCU ROM is unavailable. See README_EN.md and address audit.')
for c in root.findall('XDFCHECKSUM'):
    for cm in c.findall('CATEGORYMEM'):c.remove(cm)
    E.SubElement(c,'CATEGORYMEM',index='0',category='8')

seen=set();records=[];included={};uid=0x9100
def category(x):
    c=x.find('CATEGORYMEM');v=int(c.get('category','9')) if c is not None else 9
    return {1:1,2:2,3:3,4:4,5:4,6:5,7:5}.get(v,6)

def add_table(template,old_header,new_header,new_id=None,extra=False):
    global uid
    t=deepcopy(template)
    if new_id is None:new_id=hex(uid);uid+=1
    t.set('uniqueid',new_id)
    z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
    old_data=int(z.get('mmedaddress'),0)
    rows=int(z.get('mmedrowcount'));cols=int(z.get('mmedcolcount'))
    if old_data==old_header:
        data=new_header
        labels(t,'x',list(range(cols)));labels(t,'y',list(range(rows)))
        axis_report=[];kind='indexed raw array; homologous external DPTR load / contiguous matrix block'
    else:
        s,pts,p=axis(B,new_header)
        if rows>1:
            s2,pts2,data=axis(B,p)
            assert len(pts)==rows and len(pts2)==cols
            labels(t,'y',pts,s);labels(t,'x',pts2,s2)
            axis_report=[{'axis':'y','ram':f'{s:02X}','points':pts},{'axis':'x','ram':f'{s2:02X}','points':pts2}]
        else:
            data=p;assert len(pts)==cols
            labels(t,'x',pts,s);labels(t,'y',[0])
            axis_report=[{'axis':'x','ram':f'{s:02X}','points':pts}]
        kind='encoded axis structure and pointer vector'
        if not extra:
            os,op,od=axis(A,old_header)
            assert s==os and len(pts)==len(op)
            if rows>1:
                os2,op2,od=axis(A,od);assert os2==s2 and len(op2)==len(pts2)
            assert od==old_data
    assert 0x4000<=data<data+rows*cols<=0x6000
    z.set('mmedaddress',hex(data))
    old_title=template.findtext('title').split(' - ',1)[1]
    old_title=re.sub(r' - ECM (IP|IS|AP|AS)', '',old_title)
    title=(f'{new_header:04X} - Additional SW914 {rows}x{cols} map - function unassigned' if extra
           else f'{new_header:04X} - {old_title}')
    text(t,'title',title)
    for c in t.findall('CATEGORYMEM'):t.remove(c)
    E.SubElement(t,'CATEGORYMEM',index='0',category=str(7 if extra else category(template)))
    desc=(f'SW914 header {new_header:04X}, cells {data:04X}-{data+rows*cols-1:04X}; {rows} rows x {cols} columns. '
          +'Raw unsigned byte values. Axis encoding reconstructed from the reference M1.7 decoder; actual internal ROM has not been read. '
          +('Additional pointer-vector entry absent from SW591; no function attribution transferred.' if extra else
            f'Homologous SW591 structure {old_header:04X}. Original function label retained as a research hypothesis; physical scale, branch selection and actuator meaning are not established on SW914.'))
    assert len(desc)<=510;text(t,'description',desc)
    za=t.find("XDFAXIS[@id='z']")
    for tag,value in [('decimalpl','0'),('min','0'),('max','255'),('units','raw'),('outputtype','1')]:text(za,tag,value)
    raw_math(za)
    root.append(t)
    records.append({'kind':'table','source_header':None if extra else f'{old_header:04X}',
                    'header':f'{new_header:04X}','data':f'{data:04X}','end':f'{data+rows*cols-1:04X}',
                    'rows':rows,'cols':cols,'title':title,'basis':kind,'axes':axis_report,
                    'pointer_evidence':[[f'{p:04X}',f'{q:04X}'] for p,q in evidence.get(old_header,[])] if not extra else []})
    return t

for t in source.findall('XDFTABLE'):
    z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
    ad=int(z.get('mmedaddress'),0);rows=int(z.get('mmedrowcount'));cols=int(z.get('mmedcolcount'))
    key=(ad,rows,cols)
    if key in seen:continue
    seen.add(key)
    h=int(t.findtext('title')[:4],16)
    nh=ptr.get(h,h+(0x21e if h>=0x47f4 else 0x180))
    if h in (0x45b0,0x45d0):assert nh in dptr[h]
    if h==0x46f4:assert nh in dptr[h]
    add_table(t,h,nh);included[h]=t

for p in list(range(0x46b6,0x46c2,2))+list(range(0x46c6,0x46ce,2)):
    nh=int.from_bytes(B[p:p+2],'big')
    template=included[0x54c2 if p<0x46c2 and p%4==2 else 0x552d if p<0x46c2 else 0x5654 if p%4==2 else 0x5701]
    # Template dimensions are checked against each new encoded axis pair.
    add_table(template,int(template.findtext('title')[:4],16),nh,extra=True)
    records[-1]['pointer_evidence']=[['SW914 only',f'{p:04X}']]

seen_const=set()
for old in source.findall('XDFCONSTANT'):
    e=old.find('EMBEDDEDDATA');ad=int(e.get('mmedaddress'),0);bits=int(e.get('mmedelementsizebits'))
    if (ad,bits) in seen_const:continue
    seen_const.add((ad,bits))
    assert 0x4184<=ad<=0x4413
    new_ad=ad+0x110
    # Region relocation is corroborated by homologous selector DPTR loads;
    # each scalar retains its byte offset inside the relevant parameter block.
    t=deepcopy(old);t.set('uniqueid',hex(uid));uid+=1
    t.find('EMBEDDEDDATA').set('mmedaddress',hex(new_ad))
    old_title=old.findtext('title').split(' - ',1)[1]
    if 'Engine speed limiter' in old_title:old_title='Engine speed limiter candidate - RAW 16-bit LE'
    title=f'{new_ad:04X} - {old_title}'
    text(t,'title',title);text(t,'units','raw');text(t,'decimalpl','0');text(t,'outputtype','1');raw_math(t)
    desc=(f'SW914 raw parameter at {new_ad:04X}, {bits}-bit; homologous SW591 byte offset {ad:04X} relocated with its parameter block by 0110. '
          'Function name is an inherited research hypothesis. No RPM, voltage or time conversion is applied. '
          'The previous ECM RPM formula was not validated for SW914 and is deliberately omitted.' if bits==16 else
          f'SW914 raw byte at {new_ad:04X}; homologous SW591 parameter {ad:04X} relocated with its parameter block by 0110. Function name is an inherited research hypothesis; physical conversion is unverified.')
    text(t,'description',desc)
    for c in t.findall('CATEGORYMEM'):t.remove(c)
    E.SubElement(t,'CATEGORYMEM',index='0',category=str(1 if bits==16 else category(old)))
    root.append(t)
    records.append({'kind':'constant','source_header':f'{ad:04X}','header':f'{new_ad:04X}',
                    'data':f'{new_ad:04X}','end':f'{new_ad+bits//8-1:04X}','rows':1,'cols':1,
                    'title':title,'basis':'parameter-block offset +0110; homologous external selector section', 'axes':[],'pointer_evidence':[]})

# Keep original standalone checksums-only definition intact; this is a new file.
E.indent(root,space='  ')
payload=E.tostring(root,encoding='ascii',xml_declaration=False).replace(b'\n',b'\r\n')
path=OUT/'M43B16_276_SW914_Raw_Research_v1.xdf';path.write_bytes(payload)
parsed=E.parse(path).getroot()
assert len(parsed.findall('XDFCHECKSUM'))==1
assert all(len(x.text or '')<=510 for x in parsed.iter('description'))
assert all(m.get('equation')=='X' for x in parsed if x.tag in ('XDFTABLE','XDFCONSTANT') for m in x.iter('MATH'))
ids=[x.get('uniqueid') for x in parsed if x.get('uniqueid')];assert len(ids)==len(set(ids))
assert len(parsed.findall('XDFTABLE'))==180 and len(parsed.findall('XDFCONSTANT'))==29
assert (ROOT/'upload/Bin ori E36.BIN').read_bytes()==B
(OUT/'ADDRESS_AUDIT.json').write_text(json.dumps({'source_sha256':hashlib.sha256(A).hexdigest(),
    'owner_sha256':hashlib.sha256(B).hexdigest(),'selector_instructions_checked':len(ia),
    'selector_base_pairs':paired_bases,'records':records},indent=2)+'\n')
with (OUT/'ADDRESS_AUDIT.csv').open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['kind','SW591_header','SW914_header','SW914_cells_start','SW914_cells_end','rows','columns','title','evidence'])
    for x in records:w.writerow([x['kind'],x['source_header'],x['header'],x['data'],x['end'],x['rows'],x['cols'],x['title'],x['basis']])
crc=zlib.crc32(B[:0x1f00]+B[0x1f02:0x4000]+B[0x6000:])&0xffffffff
print(json.dumps({'tables':180,'constants':29,'checksum':1,'selector_instructions_checked':len(ia),'guard_crc_4000_5fff':f'{crc:08X}','xdf_bytes':len(payload)},indent=2))
