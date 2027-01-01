"""Offline MapSwitch table-ownership and XDF descriptor contract.

The virtual dispatcher is exercised by a test CPU only. No EPROM image or
editable XDF is exported. A stock XDF must not be used on a future restructured
image; the descriptor is deliberately built and validated only in memory.
"""
import copy
import hashlib
import xml.etree.ElementTree as ET
from decimal import Decimal
from pathlib import Path

from mapswitch_poc import BASE
from mapswitch_v02 import GROUPS, HOOKS
from mapswitch_v03 import ALT_FIRST, FIRST_INDEX
from mapswitch_reuse_v03 import REUSE, KEEP, build_reuse

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parent.parent
XDF_SOURCE = REPO / "research/xdf-sw914-v30/M43B16_276_SW914_TEST_v30_Airflow.xdf"
XDF_BLOB = "c60b9b65a7864a23b6bb23e57cc32627f8115945"
GROUP_NAMES = ("Injection high load", "Injection low load",
               "Spark high load", "Spark low load")
POINTER_START = BASE + FIRST_INDEX
POINTER_END = BASE + 0x36
assert POINTER_END - POINTER_START == 32

def git_blob(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()

def word(code, address):
    return int.from_bytes(code[address:address+2], "big")

def hx(n):
    return f"{n:04X}"

def blocks():
    return {h: (index, n, offset, count) for index, (_, headers, n, offset, count)
            in enumerate(GROUPS) for h in headers}

def validate_source_maps(stock, source):
    """Conservative exact-stock table provenance, not a calibration migrator."""
    if source[:0x2000] != stock[:0x2000]:
        raise ValueError("internal ROM differs")
    if source[POINTER_START:POINTER_END] != stock[POINTER_START:POINTER_END]:
        raise ValueError("original primary pointer topology differs")
    for h, (_, n, _, _) in blocks().items():
        if source[h:h+n] != stock[h:h+n]:
            raise ValueError(f"source map block {hx(h)} is not exact stock; no silent alias")

def raw_points(delta):
    # Original 046A searches the delta sequence from the upper end.
    # Breakpoints are 256 minus each remaining suffix sum.
    points = [256 - sum(delta[i:]) for i in range(len(delta))]
    assert points and all(0 <= p < 256 for p in points)
    assert all(a < b for a, b in zip(points, points[1:]))
    return points

def block_geometry(code, header, offset, count):
    assert code[header] == 0x3B        # original raw speed operand
    rows = code[header+1]
    xaxis = header + 2 + rows
    assert code[xaxis] == 0x40          # original raw load operand
    cols = code[xaxis+1]
    assert rows * cols == count and xaxis+2+cols == header+offset
    return rows, cols, raw_points(code[xaxis+2:xaxis+2+cols]), raw_points(code[header+2:xaxis])

def cell_span(embedded):
    a = embedded.attrib
    if "mmedaddress" not in a:
        return None
    # All addressed v30 definitions use contiguous 8/16-bit storage.
    # Refuse unknown stride/width instead of guessing TunerPro semantics.
    if (a.get("mmedmajorstridebits"), a.get("mmedminorstridebits")) != ("0", "0"):
        raise ValueError("non-contiguous addressed definition")
    bits = int(a["mmedelementsizebits"], 0)
    if bits not in (8, 16):
        raise ValueError("unknown element width")
    start = int(a["mmedaddress"], 0)
    end = start + bits//8 * int(a.get("mmedrowcount", "1"), 0) * int(a.get("mmedcolcount", "1"), 0)
    if not 0 <= start < end <= 0x8000:
        raise ValueError("definition beyond EPROM")
    return start, end

def source_definitions(root, stock):
    """Locate the original 16 tables by actual cell spans, not title guesses."""
    details = {}
    seen = []
    b = blocks()
    for item in root:
        for data in item.iter("EMBEDDEDDATA"):
            span = cell_span(data)
            if span is None:
                continue
            seen.append((item, data, span))
            for h, (_, n, offset, count) in b.items():
                lo, hi = span
                if lo < h+n and h < hi:
                    if (span != (h+offset, h+offset+count) or item.tag != "XDFTABLE"
                            or h in details or item.find("XDFAXIS[@id='z']/EMBEDDEDDATA") is not data):
                        raise ValueError(f"unexpected overlapping definition for {hx(h)}")
                    details[h] = item
    if len(details) != 16 or len(seen) != 277:
        raise ValueError("unexpected stock XDF table coverage")
    for h, (_, _, offset, count) in b.items():
        item = details[h]
        rows, cols, xraw, yraw = block_geometry(stock, h, offset, count)
        z = item.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
        if (int(z.attrib["mmedrowcount"]), int(z.attrib["mmedcolcount"])) != (rows, cols):
            raise ValueError("row/column mismatch")
        if int(z.attrib["mmedelementsizebits"]) != 8:
            raise ValueError("unexpected main table element size")
        for axis, raw, scale in (("x", xraw, Decimal(20)), ("y", yraw, Decimal("0.025"))):
            node = item.find(f"XDFAXIS[@id='{axis}']")
            if node is None or any("mmedaddress" in e.attrib for e in node.iter("EMBEDDEDDATA")):
                raise ValueError("editable or missing axis")
            labels = node.findall("LABEL")
            if int(node.findtext("indexcount")) != len(raw) or len(labels) != len(raw):
                raise ValueError("axis length mismatch")
            if any(int(l.attrib["index"]) != i or Decimal(l.attrib["value"])*scale != v
                   for i, (l, v) in enumerate(zip(labels, raw))):
                raise ValueError("axis label does not match reconstructed raw breakpoint")
    # The source main map edit definitions may not include the rearranged
    # pointer words or any other addressed source definition in their blocks.
    for _, _, (lo, hi) in seen:
        if lo < POINTER_END and POINTER_START < hi:
            raise ValueError("stock XDF exposes primary pointer bytes")
    return details

def plan(stock, details):
    b = blocks()
    alias = dict(zip(REUSE, KEEP))
    result = []
    original_words = {word(stock, p): p for p in range(POINTER_START, POINTER_END, 2)}
    assert set(original_words) == set(b)
    for slot in (1, 2):
        for index, (_, headers, n, offset, count) in enumerate(GROUPS):
            targets = [h for h in headers if h not in REUSE] if slot == 1 else [REUSE[index]]
            for h in targets:
                modes = [old for old in headers if (alias.get(old, old) if slot==1 else REUSE[index]) == h]
                rows, cols, xraw, yraw = block_geometry(stock, h, offset, count)
                item = details[h]
                z = item.find("XDFAXIS[@id='z']")
                result.append({"slot": slot, "group": GROUP_NAMES[index], "header": hx(h),
                    "eprom_cell_start": hx(h+offset), "eprom_cell_end_inclusive": hx(h+offset+count-1),
                    "rows": rows, "columns": cols, "cells": count,
                    "raw_load_axis": xraw, "raw_speed_axis": yraw,
                    "source_title": item.findtext("title"),
                    "cell_units_source_candidate": z.findtext("units"),
                    "cell_equation_source_candidate": z.find("MATH").attrib["equation"],
                    "logical_original_headers": [hx(old) for old in modes],
                    "logical_original_titles": [details[old].findtext("title") for old in modes],
                    "original_pointer_entries": [hx(original_words[old]) for old in modes]})
    assert len(result)==16 and sum(r["slot"]==1 for r in result)==12
    for slot in (1,2):
        assert sorted(h for r in result if r["slot"]==slot for h in r["logical_original_headers"]) == sorted(map(hx,b))
    spans = [(int(r["eprom_cell_start"],16),int(r["eprom_cell_end_inclusive"],16)+1) for r in result]
    assert all(hi<=lo2 or hi2<=lo for i,(lo,hi) in enumerate(spans) for lo2,hi2 in spans[i+1:])
    return result

def virtual_dispatcher(stock, source):
    """Compose the isolated v0.3b dispatcher with an RC model in RAM only.

    The menu is intentionally NOT installed. No real selector is assigned;
    TestCPU intercepts the virtual gate bit. This buffer is never exportable.
    """
    validate_source_maps(stock, source)
    previous, mapping, alias, regions, _ = build_reuse(stock)
    # Remove the old disconnected v0.2 menu, so this test isolates calibration
    # ownership and does not claim integration of any input or menu state.
    for name, lo, hi in regions:
        if name == "synthetic menu (not connected)":
            previous[lo:hi] = stock[lo:hi]
    active_regions = [(name, lo, hi) for name,lo,hi in regions if name!="synthetic menu (not connected)"]
    allowed = {p for _,lo,hi in active_regions for p in range(lo,hi)}
    allowed.update(p for hook in HOOKS for p in range(hook,hook+3))
    allowed.update(range(POINTER_START,POINTER_END))
    image = bytearray(source)
    changed = {p for p,(a,b) in enumerate(zip(stock,previous)) if a!=b}
    if not changed <= allowed:
        raise ValueError("unexpected dispatcher delta")
    # Every allocated interval and hook must remain stock, not merely the
    # changed bytes. The entire current RC model is retained elsewhere.
    if any(source[p]!=stock[p] for p in allowed):
        raise ValueError("RC model conflicts with dispatcher interval")
    for p in changed:
        image[p]=previous[p]
    assert image[:0x2000]==source[:0x2000]
    for p in range(POINTER_START,POINTER_END,2):
        old=word(stock,p)
        assert word(image,p)==alias.get(old,old)
        assert word(image,ALT_FIRST+p-POINTER_START)==mapping[old]
    assert all(image[p]==source[p] for p in range(len(source)) if p not in changed)
    return image, mapping, alias, active_regions, changed

def descriptor_xml(source_root, details, rows):
    """Produce a *memory-only* prototype with cell definitions and static axes.

    No checksum widget or runtime map status is fabricated. Only the exact
    16 physical editable cell blocks appear; 12 Map1, 4 Map2.
    """
    root = ET.Element("XDFFORMAT", version=source_root.attrib["version"])
    h=ET.SubElement(root,"XDFHEADER")
    ET.SubElement(h,"flags").text="0x1"
    ET.SubElement(h,"deftitle").text="SW914 MapSwitch 0.3b - OFFLINE LAYOUT ONLY - NOT FOR STOCK BIN"
    ET.SubElement(h,"description").text="Virtual dispatcher only. Not a released calibration definition."
    for tag in ("BASEOFFSET","DEFAULTS","REGION"):
        h.append(copy.deepcopy(source_root.find(f"XDFHEADER/{tag}")))
    for slot,idx in ((1,"0x0"),(2,"0x4")):
        ET.SubElement(h,"CATEGORY",index=idx,name=f"Map {slot} - experimental cell layout")
    for i,r in enumerate(rows):
        t=copy.deepcopy(details[int(r["header"],16)])
        t.set("uniqueid",f"0x{0xa100+i:04x}")
        t.find("title").text=f"Map {r['slot']} - {r['group']} - {r['header']}"
        t.find("description").text=(
            "OFFLINE ONLY. Original logical modes: "+", ".join(r["logical_original_headers"])+
            ". "+(t.findtext("description") or ""))
        for member in t.findall("CATEGORYMEM"):
            t.remove(member)
        ET.SubElement(t,"CATEGORYMEM",index="0",category="1" if r["slot"]==1 else "5")
        root.append(t)
    # The representation is not offered as a file, and has not been opened
    # in TunerPro. Round-trip XML and semantic validation are the test scope.
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)

def validate_descriptor(xml, rows):
    root=ET.fromstring(xml)
    tables=root.findall("XDFTABLE")
    if len(tables)!=16 or len(list(root))!=17:
        raise ValueError("unexpected draft contents")
    base=root.find("XDFHEADER/BASEOFFSET")
    region=root.find("XDFHEADER/REGION")
    if base is None or base.get("offset")!="0" or base.get("subtract")!="0":
        raise ValueError("unexpected XDF file offset")
    if region is None or int(region.get("startaddress"),0)!=0 or int(region.get("size"),0)!=0x8000:
        raise ValueError("unexpected XDF file region")
    if len({t.get("uniqueid") for t in tables})!=16:
        raise ValueError("duplicate IDs")
    for t,r in zip(tables,rows):
        z=t.find("XDFAXIS[@id='z']/EMBEDDEDDATA")
        expected=(int(r["eprom_cell_start"],16),int(r["eprom_cell_end_inclusive"],16)+1)
        if cell_span(z)!=expected:
            raise ValueError("address/span mismatch")
        if (int(z.get("mmedrowcount")),int(z.get("mmedcolcount")))!=(r["rows"],r["columns"]):
            raise ValueError("cell geometry mismatch")
        if sum("mmedaddress" in e.attrib for e in t.iter("EMBEDDEDDATA"))!=1:
            raise ValueError("unexpected editable axis")
        for axis, key, scale in (("x","raw_load_axis",Decimal(20)),("y","raw_speed_axis",Decimal("0.025"))):
            node=t.find(f"XDFAXIS[@id='{axis}']")
            labels=node.findall("LABEL")
            raw=r[key]
            if len(labels)!=len(raw) or int(node.findtext("indexcount"))!=len(raw):
                raise ValueError("draft axis length mismatch")
            if any(int(l.get("index"))!=i or Decimal(l.get("value"))*scale!=v
                   for i,(l,v) in enumerate(zip(labels,raw))):
                raise ValueError("draft axis label mismatch")
        if t.find("CATEGORYMEM").get("category")!=("1" if r["slot"]==1 else "5"):
            raise ValueError("wrong slot category")
        if t.find("XDFAXIS[@id='z']/MATH").get("equation")!=r["cell_equation_source_candidate"]:
            raise ValueError("wrong inherited equation")
    return len(tables)
