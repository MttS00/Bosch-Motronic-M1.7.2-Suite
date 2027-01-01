"""Read-only, offline RC40 calibration-layout and cell-isolation qualification.

No firmware file or XDF is written. Synthetic changes use private emulator
buffers only; none are calibrations for use in a real engine.
"""
import argparse
import copy
import hashlib
import json
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

from mapswitch_poc import load
from mapswitch_v02 import GROUPS, prepare
from mapswitch_v03 import watched_evaluate
from calibration_layout_v14 import (
    ROOT, REPO, XDF_SOURCE, XDF_BLOB, POINTER_START, POINTER_END,
    blocks, block_geometry, git_blob, source_definitions, plan,
    validate_source_maps, virtual_dispatcher, descriptor_xml, validate_descriptor, hx)

FAMILIES=((0x7812,0x3b5a,0x3b65,104),(0x7772,0x378d,0x379b,80))
def digest(code):
    return hashlib.sha256(code).digest()

def rc40_model(stock):
    module=REPO/"research/extended-logging-sw914"
    firmware=REPO/"firmware/sw914"
    js=("const p=require('node:path'),a=require('node:assert/strict');"
        "const m=p.resolve(process.argv[1]),s=require(p.join(m,'audit_serial')).load(process.argv[2]);"
        "const r39=require(p.join(m,'rc39_image')).patch(s),R=require(p.join(m,'rc40_image')),r40=R.patch(s);"
        "a.equal(R.LIMIT_ADDRESS,0x4457);a.equal(r39[0x4457],0x32);a.equal(r40[0x4457],0xff);"
        "a.deepEqual([...r40.keys()].filter(i=>r40[i]!==r39[i]),[0x4457]);"
        "process.stdout.write(r40);")
    data=subprocess.check_output(["node","-e",js,str(module),str(firmware)])
    assert len(data)==0xa000 and data[:0x2000]==stock[:0x2000]
    return bytearray(data+bytes(0x6000))

def local_candidate(path, stock, model):
    # Optional owner-specific check. It never writes the file and reports
    # only a generic result, not a local filename, hash or calibration dump.
    ext=Path(path).read_bytes()
    assert len(ext)==0x8000
    rom=stock[:0x2000]
    assert (sum(rom)+sum(ext[:0x1f00])+sum(ext[0x2000:]))&65535 == int.from_bytes(ext[0x1f00:0x1f02],"big")
    code=bytearray(rom+ext[0x2000:]+ext[:0x2000]+bytes(0x6000))
    expected=bytearray(model)
    # Existing owner-tested injector correction; do not generate or change it.
    expected[0x4316:0x431e]=bytes([0x62])*8
    for p in (0x9f00,0x9f01):
        expected[p]=code[p]
    assert code==expected,"local candidate is not the expected RC40 + existing injector correction"
    return code

def evaluation(code,slot,case):
    ba,entry,split,call,value,speed=case
    c=prepare(code,slot,ba,entry,split,call,value,speed)
    sig,depth,steps,hits=watched_evaluate(c,call)
    assert not hits and c.ram[0x73:0x75]==bytes.fromhex("46 98")
    return c,sig,depth,steps

def representatives(stock):
    modes={}
    for entry,split,call,threshold in FAMILIES:
        for ba in range(256):
            for value in (0,threshold+1):
                case=(ba,entry,split,call,value,100)
                c,*_=evaluation(stock,1,case)
                modes.setdefault(c.reads[3],(ba,entry,split,call,threshold,value>threshold))
    assert set(modes)==set(blocks())
    return modes

def cell_case(code,old,mode,row,col):
    _,_,offset,count=blocks()[old]
    ba,entry,split,call,threshold,high=mode
    nr,nc,xraw,yraw=block_geometry(code,old,offset,count)
    assert 0<=row<nr and 0<=col<nc
    # The first high-load breakpoint coincides with the branch boundary,
    # so use threshold+1 there. Others use the original raw breakpoints.
    value=max(threshold+1,xraw[col]) if high else min(threshold,xraw[col])
    return (ba,entry,split,call,value,yraw[row]), row*nc+col

def change_one(image,address):
    result=bytearray(image)
    result[address]=255 if image[address]<128 else 0
    assert result[address]!=image[address]
    return result

def qualify_variant(label, stock, base, modes, rows):
    before=digest(base)
    combined,mapping,alias,regions,delta=virtual_dispatcher(stock,base)
    combined_before=digest(combined)
    results={"variant":label,"source_maps_exact_stock":True,"logical_cell_cases":0,
             "baseline_equivalence_comparisons":0,"selected_cell_read_witnesses":0,
             "single_cell_output_change_witnesses":0,"opposite_slot_isolation_checks":0,
             "cross_mode_cell_checks":0,"cross_mode_expected_changes":0,
             "auxiliary_passthrough_checks":0,"max_isolated_stack_bytes":0}
    for old,mode in sorted(modes.items()):
        _,_,offset,count=blocks()[old]
        nr,nc,*_=block_geometry(stock,old,offset,count)
        heads=[alias.get(old,old),mapping[old]]
        for row in range(nr):
            for col in range(nc):
                case,index=cell_case(stock,old,mode,row,col)
                baseline,orig_sig,depth,_=evaluation(base,1,case)
                assert baseline.reads[3]==old and old+offset+index in baseline.reads
                normal=[]
                for slot,h in enumerate(heads,1):
                    c,sig,depth,_=evaluation(combined,slot,case)
                    address=h+offset+index
                    assert c.reads[3]==h and address in c.reads
                    assert sig==orig_sig and c.a==baseline.a
                    normal.append((c,sig))
                    results["selected_cell_read_witnesses"]+=1
                    results["baseline_equivalence_comparisons"]+=1
                    results["max_isolated_stack_bytes"]=max(results["max_isolated_stack_bytes"],depth)
                for slot,h in enumerate(heads,1):
                    changed_address=h+offset+index
                    mutated=change_one(combined,changed_address)
                    c,sig,depth,_=evaluation(mutated,slot,case)
                    # Check actual returned accumulator, not merely a scratch
                    # register difference or the fact that a byte was read.
                    assert changed_address in c.reads and c.a!=normal[slot-1][0].a, (label,hx(old),slot,row,col)
                    other=3-slot
                    c2,sig2,_,_=evaluation(mutated,other,case)
                    assert changed_address not in c2.reads and sig2==normal[other-1][1]
                    results["single_cell_output_change_witnesses"]+=1
                    results["opposite_slot_isolation_checks"]+=1
                results["logical_cell_cases"]+=1
    # Cross-mode matrix: one middle cell edit in each physical block, all
    # 16 logical modes, both slots. Expected aliases are explicit, not hidden.
    for edit in rows:
        h=int(edit["header"],16)
        group,_,offset,count=blocks()[h]
        nr,nc,*_=block_geometry(stock,h,offset,count)
        ri,ci=nr//2,nc//2
        edited=h+offset+ri*nc+ci
        mutated=change_one(combined,edited)
        for old,mode in sorted(modes.items()):
            g,_,off,count2=blocks()[old]
            row2,col2=(ri,ci) if g==group else (0,0)
            case,index=cell_case(stock,old,mode,row2,col2)
            for slot,dest in ((1,alias.get(old,old)),(2,mapping[old])):
                a,sig,_,_=evaluation(combined,slot,case)
                b,sig2,_,_=evaluation(mutated,slot,case)
                expected=dest==h
                if expected:
                    assert edited in b.reads and a.a!=b.a
                    results["cross_mode_expected_changes"]+=1
                else:
                    assert edited not in b.reads and sig==sig2
                results["cross_mode_cell_checks"]+=1
    # The guarded auxiliary R2=6 paths retain original dispatcher semantics
    # after every Map2 data block is modified synthetically at once.
    changed=bytearray(combined)
    for h in set(mapping.values()):
        _,_,offset,count=blocks()[h]
        for p in range(h+offset,h+offset+count):
            changed[p]=255 if changed[p]<128 else 0
    for entry,split,call,threshold in FAMILIES:
        for ba in range(256):
            for value in (0,255):
                case=(ba,entry,split,call,value,100)
                original=prepare(base,1,*case)
                test=prepare(changed,2,*case)
                original.wr(2,6);test.wr(2,6)
                a=watched_evaluate(original,call)
                b=watched_evaluate(test,call)
                assert a[0]==b[0] and not b[3]
                assert not any(h<=p<h+blocks()[h][1] for h in mapping.values() for p in test.reads)
                results["auxiliary_passthrough_checks"]+=1
    assert digest(base)==before and digest(combined)==combined_before
    assert results["logical_cell_cases"]==1500
    assert results["baseline_equivalence_comparisons"]==3000
    assert results["single_cell_output_change_witnesses"]==3000
    assert results["opposite_slot_isolation_checks"]==3000
    assert results["cross_mode_cell_checks"]==512 and results["cross_mode_expected_changes"]==32
    assert results["auxiliary_passthrough_checks"]==1024
    results["virtual_dispatcher_delta_bytes"]=len(delta)
    results["virtual_dispatcher_regions"]=[{"name":n,"start":hx(lo),"end":hx(hi-1)}
                                          for n,lo,hi in regions]
    results["physical_RAM_qualified"]=False
    return results

def rejected(fn):
    try:
        fn()
    except (ValueError, AssertionError):
        return
    raise AssertionError("negative control was accepted")

def negative_controls(stock,src,rows,xml):
    count=0
    # Reject a one-byte source mutation anywhere in an original calibration
    # block (including header/axis) or primary pointer table before aliasing.
    offsets=[p for h,(_,n,_,_) in blocks().items() for p in range(h,h+n)]
    offsets+=list(range(POINTER_START,POINTER_END))
    for p in offsets:
        changed=bytearray(stock);changed[p]^=1
        rejected(lambda: validate_source_maps(stock,changed));count+=1
    changed=bytearray(stock);changed[0]^=1
    rejected(lambda: validate_source_maps(stock,changed));count+=1
    # Invalid source XDF span, shape, duplicate and label.
    for fault in ("span","shape","duplicate","label"):
        tree=copy.deepcopy(src);t=next(t for t in tree.findall("XDFTABLE") if t.findtext("title").startswith("57A9 -"))
        z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
        if fault=="span":z.set("mmedaddress","0x57c1")
        elif fault=="shape":z.set("mmedrowcount","7");z.set("mmedcolcount","12")
        elif fault=="duplicate":tree.append(copy.deepcopy(t))
        else:t.find("XDFAXIS[@id='x']/LABEL").set("value","0")
        rejected(lambda: source_definitions(tree,stock))
    # Draft must contain only the intended independent, contiguous cells.
    for fault in ("span","shape","duplicate_id","editable_axis","category","equation","axis_label","base_offset"):
        tree=ET.fromstring(xml);a,b=tree.findall("XDFTABLE")[:2]
        z=a.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
        if fault=="span":z.set("mmedaddress","0x57c0")
        elif fault=="shape":z.set("mmedrowcount","7");z.set("mmedcolcount","12")
        elif fault=="duplicate_id":a.set("uniqueid",b.get("uniqueid"))
        elif fault=="editable_axis":a.find("XDFAXIS[@id='x']/EMBEDDEDDATA").set("mmedaddress","0x56e4")
        elif fault=="category":a.find("CATEGORYMEM").set("category","5")
        elif fault=="equation":a.find("XDFAXIS[@id='z']/MATH").set("equation","X")
        elif fault=="axis_label":a.find("XDFAXIS[@id='y']/LABEL").set("value","0")
        else:tree.find("XDFHEADER/BASEOFFSET").set("offset","1")
        rejected(lambda: validate_descriptor(ET.tostring(tree),rows))
    for p in (0x3fe9,0x7fba,0x9d1c,0x379b):
        changed=bytearray(stock);changed[p]^=1
        rejected(lambda: virtual_dispatcher(stock,changed))
    return {"source_single_byte_rejections":count,"source_xdf_negative_controls":4,
            "draft_xdf_negative_controls":8,"dispatcher_conflict_negative_controls":4}

def main():
    assert __debug__,"run without -O"
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate",type=Path,help="optional existing local RC40 read-only candidate")
    args=parser.parse_args()
    stock=load();original=digest(stock)
    xdf=XDF_SOURCE.read_bytes();assert git_blob(xdf)==XDF_BLOB
    src=ET.fromstring(xdf)
    details=source_definitions(src,stock)
    rows=plan(stock,details)
    xml=descriptor_xml(src,details,rows)
    assert validate_descriptor(xml,rows)==16
    neg=negative_controls(stock,src,rows,xml)
    modes=representatives(stock)
    model=rc40_model(stock)
    variants=[("RC40 in-memory model",model)]
    if args.candidate:
        variants.append(("verified local injector-corrected RC40",local_candidate(args.candidate,stock,model)))
    results=[qualify_variant(label,stock,base,modes,rows) for label,base in variants]
    assert digest(stock)==original
    print(json.dumps({"scope":"isolated virtual selector and in-memory cell/XDF descriptor audit only",
        "source_xdf_git_blob":XDF_BLOB,"source_xdf_addressed_definitions":277,
        "source_main_table_count":16,"draft_cell_table_count":16,
        "draft_map1_physical_tables":12,"draft_map2_physical_tables":4,
        "draft_map1_cells":sum(r["cells"] for r in rows if r["slot"]==1),
        "draft_map2_cells":sum(r["cells"] for r in rows if r["slot"]==2),
        "logical_table_modes_per_slot":16,"main_layout":rows,
        "negative_controls":neg,"variants":results,
        "rc40_single_byte_relative_to_rc39_verified":True,
        "local_candidate_checksum_and_existing_injector_correction_verified":bool(args.candidate),
        "stock_rom_and_eprom_unchanged":True,"physical_test_performed":False,
        "flashable_image_exported":False,"xdf_exported":False,"tunerpro_ui_tested":False,
        "all_passed":True},indent=2))

if __name__=="__main__":
    main()
