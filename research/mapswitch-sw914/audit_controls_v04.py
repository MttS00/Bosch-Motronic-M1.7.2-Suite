"""SW914 control signal evidence: stock caller paths, synthetic ADC returns.

No diagnostic traffic, no real ECU access, no firmware output. Keep addresses
in distinct CODE, IRAM, XDATA and diagnostic namespaces.
"""
import json
from pathlib import Path
from mapswitch_poc import load
from sw914_audit import audit
from mcs51_subset import CPU
from menu_v04 import ACTIVE,SEQ

def main():
    assert __debug__
    stock=load()
    # Stock diagnostic title 08 maps through descriptor index 7 to state 07,
    # then state 07 goes to 0970; its ADC selector is request byte XDATA A4.
    assert stock[0x4438]==0x08
    assert stock[0x84b5:0x84be]==bytes.fromhex("74 07 93 B5 F0 06 75 33 07")
    assert stock[0x8173:0x8179]==bytes.fromhex("B4 07 03 02 09 70")
    assert stock[0x0984:0x0994]==bytes.fromhex("90 BE 00 78 A4 E2 60 04 A3 14 70 FC E0 12 21 EA")
    assert stock[0x21ea:0x21ed]==bytes.fromhex("02 9D 06")
    # DPL is ORed into the ADC selection SFR; ADC start and busy wait use
    # derivative-specific SFRs. Do not execute or assert physical semantics.
    assert stock[0x9d06:0x9d1c]==bytes.fromhex("D2 2A 74 F8 55 D8 45 82 F5 D8 75 DA 00 20 DC FD E5 D9 30 2A EB 22")
    assert stock[0x9cc7:0x9cd7]==bytes.fromhex("90 BE 01 78 36 7B 04 12 9D 06 F6 08 05 82 DB F7")
    # All four ADC returns in the normal observed call loop are distinct
    # tagged values, not actual voltage. Replace only the callee in a private
    # analysis buffer with MOV A,DPL; ADD A,#tag; RET. Exercise actual callers.
    adc_loop=diag=ram_reads=producer=0
    for tag in range(256):
        model=bytearray(stock)
        model[0x9d06:0x9d0b]=bytes((0xe5,0x82,0x24,tag,0x22))
        c=CPU(model);c.put(0x81,0xd5)
        c.run(0x9cc1,stop=0x9cd7)
        assert list(c.ram[0x36:0x3a])==[(i+tag)%256 for i in range(1,5)]
        assert c.dptr==0xbe05 and c.r(0)==0x3a and c.get(0x81)==0xd5
        adc_loop+=1
        # Diagnostic ADC handler prefix. Request index fixed to 4, response
        # is two bytes with leading zero and the tagged return. The synthetic
        # memory read is logged; real MOVX BE04 may have hardware side effects.
        c=CPU(model);c.put(0x81,0xd5);c.dptr=0x4431
        c.ram[0x7d]=0x44;c.ram[0x6d]=0x31;c.xdata[0xa4]=4
        c.run(0x0970,stop=0x080a)
        assert c.xdata[0xb4:0xb6]==bytes((0,(4+tag)%256))
        assert c.xreads==[0x00a4,0xbe04] and c.dptr==0x4431 and c.get(0x81)==0xd5
        diag+=1
        # Stock RAM-read branch at 083E accepts two-byte count and an address
        # high byte of zero. It reads via @R0; 00A4 is UPPER IRAM, not SFR A4.
        for addr in (0x36,0x39,0x3c,0xa4):
            c=CPU(stock);c.dptr=0x4431;c.xdata[0xa4:0xa7]=bytes((2,0,addr))
            c.ram[addr]=tag;c.ram[addr+1]=tag^255
            if addr>=128:c.put(addr,tag^255) # prove SFR and indirect RAM differ
            c.run(0x083e,stop=0x0860)
            assert c.xdata[0xb4:0xb6]==bytes((tag,tag^255))
            ram_reads+=1
        # Observed upper IRAM A4 producer: exchange RAM17 with zero, negate
        # it modulo 256 and store via @R1; distinct from any RPM-byte snapshot.
        c=CPU(stock);c.ram[0x17]=tag;c.put(0xa4,0x99)
        c.run(0x1a13,stop=0x1a1b)
        assert c.ram[0x17]==0 and c.ram[0xa4]==(-tag)%256 and c.get(0xa4)==0x99
        producer+=1
    assert stock[0x1a13:0x1a1b]==bytes.fromhex("79 A4 E4 C5 17 F4 04 F7")
    assert stock[0x2038:0x203e]==bytes.fromhex("D5 17 02 05 17 32")
    a=audit(stock)
    def direct(v):
        return [r for r in a["direct_ram_operands"] if int(r[1],16)==v]
    state_refs={f"{i:02X}":len(direct(i)) for i in range(ACTIVE,SEQ+1)}
    assert all(state_refs.values())
    assert not direct(0x39) # important negative control: indirect store exists
    result={
       "scope":"stock CODE caller execution with ADC peripheral return stub; addresses distinguished, no physical identity inferred",
       "logger_profile_evidence":{"throttle_voltage":"ADC index 04 (STATUS_DKP_VOLT)",
         "throttle_angle":"RAM 0036 (STATUS_DKP, conflicts with STATUS_UBATT)",
         "engine_speed":"RAM 003C (STATUS_MOTORDREHZAHL)",
         "vehicle_speed":"RAM 00A4 (STATUS_GESCHWINDIGKEIT)"},
       "adc_diagnostic_dispatch":{"stock_title_table_entry":"4438=08","state":"07","handler_code":"0970",
         "diagnostic_index_xdata":"00A4","peripheral_read_for_index_04":"BE04","adc_callee_code":"9D06",
         "response_payload_xdata":"00B4=00, 00B5=stub result","cases":diag},
       "stock_adc_loop":{"code_range":"9CC7-9CD6","tagged_caller_cases":adc_loop,
         "logical_addresses_to_iram":{"BE01":"36","BE02":"37","BE03":"38","BE04":"39"},
         "raw_tps_candidate":"IRAM 39 immediately after loop, before downstream processing",
         "direct_literal_references_to_39":len(direct(0x39)),
         "warning":"Zero direct literal refs does not mean an unused byte; indirect store verified."},
       "read_service":{"code_range":"083E-085F","addresses":["0036","0039","003C","00A4"],
         "cases":ram_reads,"upper_A4_is_indirect_iram_not_sfr":True,
         "note":"Isolated original RAM-read branch with synthetic request buffer, not a new job or on-wire validation."},
       "vehicle_speed_candidate":{"iram":"A4","writer_code":"1A13-1A1A",
         "formula":"IRAM[A4] = (-old IRAM[17]) mod 256; IRAM[17] cleared",
         "cases":producer,"timer_counter_related_code":"2038-203D",
         "note":"Timer-related producer and diagnostic label do not establish physical VSS scaling, freshness or stationary behavior."},
       "engine_scalar_direct_writers":{"3B":[r for r in direct(0x3b) if "write" in r[2]],"3C":[r for r in direct(0x3c) if "write" in r[2]]},
       "ram36_direct_writers":[r for r in direct(0x36) if "write" in r[2]],
       "synthetic_state_input_direct_ref_counts":state_refs,
       "possibility_of_real_adapter":"not yet qualified",
       "gates":["Confirm ADC04 and raw normalized endpoint measurements with stock logger and no crank.",
                "Trace freshness, faults, subsequent consumers and producer cadence of IRAM39.",
                "Confirm separate engine stop and upper IRAM A4 vehicle speed validity and cranking exclusion.",
                "Find actual scheduler and safe RAM; 60-6F are occupied. No new physical address allocated."]
    }
    Path(__file__).with_name("controls-audit-v04.json").write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()
