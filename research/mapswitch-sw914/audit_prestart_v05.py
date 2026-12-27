"""Execute original pre-start fragments with synthetic peripheral return values.

No new EEPROM image, I/O, hardware timing, or physical signal claim.
"""
import json
from pathlib import Path
from mapswitch_poc import load
from mcs51_subset import CPU
from sw914_audit import audit


def main():
    stock = load()
    assert stock[0x61b1:0x61b4] == bytes.fromhex('12 21 C0')
    assert stock[0x21c0:0x21c3] == bytes.fromhex('02 86 56')
    assert stock[0x8656:0x8659] == bytes.fromhex('02 00 7E')
    assert stock[0x0080:0x0085] == bytes.fromhex('30 2D 4B C2 2D')
    assert stock[0x0096:0x00af] == bytes.fromhex('C0 83 C0 82 90 BE 04 12 21 EA B4 B0 00 40 04 D2 44 80 02 C2 44 D0 82 D0 83')
    assert stock[0x00ce:0x00d4] == bytes.fromhex('75 68 32 30 C2 AC')
    assert stock[0x21ea:0x21ed] == bytes.fromhex('02 9D 06')
    # The internal-ROM caller is original. Stub only the external ADC return
    # in a private model; sample the real compare and release behavior.
    adc_cases = 0
    for raw in range(256):
        model = bytearray(stock)
        model[0x9d06:0x9d09] = bytes((0x74, raw, 0x22))
        for prior in (0, 1):
            c = CPU(model); c.put(0x81, 0xd5); c.dptr = 0x6ab3
            c.ram[0x39] = raw ^ 255; c.bitput(0x44, prior)
            c.run(0x0096, stop=0x00af)
            assert c.bitget(0x44) == int(raw >= 0xb0)
            assert c.ram[0x39] == raw ^ 255
            assert c.dptr == 0x6ab3 and c.get(0x81) == 0xd5
            adc_cases += 1
    c = CPU(stock); c.bitput(0x2d, 0); c.run(0x0080, stop=0x00ce)
    assert not c.xreads and not c.xwrites
    # The ISR latch is not a counter and cannot convey elapsed wall time.
    assert stock[0x001b:0x001e] == bytes.fromhex('02 20 50')
    assert stock[0x2050:0x2058] == bytes.fromhex('D5 16 02 05 16 02 26 24')
    ticks = 0
    for count in range(256):
        for bank in (0, 1):
            for previous in (0, 1):
                c = CPU(stock); c.ram[0x68] = count
                c.bitput(0x30, bank); c.bitput(0x2d, previous)
                if count == 1:
                    c.run(0x2624, stop=0x260b)
                    assert c.bitget(0x2d) == previous
                else:
                    c.run(0x2624, stop=0x265a if bank else 0x2649)
                    assert c.bitget(0x2d) == 1 and c.bitget(0x2f) == 1
                assert c.ram[0x68] == (count-1)%256
                ticks += 1
    # 6330 is not a TPS producer: the observed service path only consults
    # XDATA page 02, with a possible FA output flag write.
    service = 0
    for marker in (0x55, 0xaa):
        for count in range(256):
            c = CPU(stock); c.xdata[0x20c] = marker; c.xdata[0x20b] = count
            c.ram[0x39] = 0x29; c.run(0x6330)
            assert c.ram[0x39] == 0x29 and c.xreads[0] == 0x20c
            if marker == 0x55:
                assert c.xdata[0x20b] == (count-1)%256
                assert c.xdata[0x20c] == (0xaa if count == 1 else 0x55)
                assert c.bitget(0xfa) == int(count == 1)
            else:
                assert not c.xwrites
            service += 1
    # Counter at the observed 0013 vector has an explicit inhibit gate.
    assert stock[0x0013:0x0016] == bytes.fromhex('02 20 30')
    assert stock[0x2030:0x203e] == bytes.fromhex('D5 16 03 05 16 32 05 16 D5 17 02 05 17 32')
    counter_cases = 0
    c = CPU(stock)
    for gate in range(256):
        for count in range(256):
            c.ram[0x16:0x18] = bytes((gate, count))
            c.run(0x2030, stop=0x2035 if gate == 1 else 0x203d)
            assert c.ram[0x16] == gate
            assert c.ram[0x17] == (count if gate == 1 else 1 if count == 1 else (count-1)%256)
            counter_cases += 1
    c = CPU(stock); c.ram[0x16] = 1
    for _ in range(300):
        c.run(0x2030, stop=0x2035)
    c.run(0x1a13, stop=0x1a1b)
    assert c.ram[0xa4] == 0  # isolated counterexample, not a physical VSS simulation
    # The normal reset path clears the whole candidate lower region, including
    # IRAM39 and RPM/VSS bytes; zero here does not establish a fresh measurement.
    assert stock[0x6108:0x610e] == bytes.fromhex('78 D6 E4 F6 D8 FD')
    c = CPU(stock); c.ram[:] = bytes([0xa5])*256
    c.run(0x6108, stop=0x610e)
    assert not any(c.ram[:0xd7]) and c.ram[0xd7:] == bytes([0xa5])*41
    a = audit(stock)
    out = {
        'scope': 'Isolated original CODE fragments; synthetic ADC only; no real peripheral or timer emulation.',
        'prestart_adc': {'path': ['61B1','21C0','8656','007E','009D','21EA','9D06'],
                         'stock_threshold_hex':'B0', 'flag_bit':'44', 'adc_channel_index':4,
                         'cases':adc_cases,'iram39_updated':False,
                         'note':'Internal-ROM pre-synchronization sampling is distinct from normal ADC cache. Neither polarity nor calibration is proven on hardware.'},
        'cadence': {'vector':'001B','handler':'2050 -> 2624','set_latch':['2645','2656'],
                    'cases':ticks, 'latch_not_elapsed_counter':True,'prestart_reload_68_hex':'32',
                    'note':'Bit 2D is one bit. Observed set paths cannot establish elapsed ms or guarantee all events consumed; timer reloads and other ISR paths unqualified.'},
        'wait_service_6330': {'cases':service,'reads':['020C','020B (conditional)'],
                              'iram39_updated':False,'note':'No TPS capture in isolated service; no hook approved.'},
        'speed_counter': {'cases':counter_cases,'gate_16_equals_1_preserves_17':True,
                          'zero_after_300_gated_handler_calls':True,'qualification':'Counterexample to using A4==0 alone; physical meaning of interrupts not assumed.'},
        'reset_clear': {'code':'6108-610D','iram':'00-D6 (bank 0, R0 naturally finishes at 00)','cases':1,
                        'note':'Initialization only; not a free-memory proof.'},
        'bit_2d_references': [r for r in a['bit_operands'] if r[1]=='2D'],
        'gates': ['Confirm ADC04 raw values and sensor fault behavior physically.',
                  'Establish independent timebase and lost-event detection; do not time by 2D alone.',
                  'Establish engine-stop, crank edge, vehicle-stop validity independent of cached zero.',
                  'Prove state lifetime, interrupt safety and real usable memory before any hook.']
    }
    Path(__file__).with_name('prestart-audit-v05.json').write_text(json.dumps(out, indent=2)+'\n')
    print(f'PASS: {adc_cases} prestart ADC, {ticks} latch, {service} service, {counter_cases} counter, 1 reset; gated-zero counterexample reproduced')

if __name__ == '__main__':
    main()
