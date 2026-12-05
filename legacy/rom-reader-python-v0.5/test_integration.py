"""Integration tests with synthetic data only; no hardware claims."""
import tempfile
import unittest
from pathlib import Path
from tiny_ads import logic, configure_receive, verify_netlist
from inspect_sw914 import code_bytes, decode, inspect
from serial_capture import receive
from test_serial_capture import FakeSerial, encode, ROM


class Tests(unittest.TestCase):
    def test_complete_logic_table(self):
        # D,T,K comparator -> L sink,K sink,PC positive output
        expected=[(0,0,0),(0,0,1),(1,0,0),(1,0,1),
                  (0,0,0),(0,0,0),(0,1,0),(0,1,0)]
        for i, values in enumerate(expected):
            self.assertEqual(tuple(map(int,logic(i&4,i&2,i&1).values())), values)

    def test_closed_profile_and_no_write(self):
        port=FakeSerial(b'')
        configure_receive(port)
        self.assertFalse(port.dtr)
        self.assertFalse(port.rts)
        self.assertFalse(port.break_condition)
        self.assertFalse(port.xonxoff or port.rtscts or port.dsrdtr)
        port.is_open=True
        with self.assertRaises(ValueError):
            configure_receive(port)

    def test_source_mismatch_rejected(self):
        with self.assertRaises(ValueError):
            verify_netlist('Net("DTR" "")\n(\nConnect("PC-4")\n)')

    def test_capture_tiny_ads_even_parity(self):
        port=FakeSerial(encode(ROM))
        settings={}
        def factory(**kwargs):
            settings.update(kwargs)
            return port
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/'test.capture'
            result=receive('TEST',out,9600,serial_factory=factory,interface='tiny-ads',parity='E')
            self.assertEqual(out.read_bytes(),encode(ROM))
            self.assertEqual(result['interface'],'tiny-ads')
            self.assertEqual(settings['parity'],'E')
            self.assertEqual(settings['bytesize'],8)
            self.assertFalse(port.break_condition)

    def test_address_model_and_no_internal_substitution(self):
        blob=bytearray(32768)
        blob[0x60e:0x611]=b'\x12\x63\x30'
        self.assertEqual(code_bytes(blob,0x860e,3),b'\x12\x63\x30')
        item,nxt=decode(blob,0x860e)
        self.assertEqual(item['instruction'],'LCALL 6330')
        self.assertEqual(item['file_offset'],'060E')
        self.assertEqual(nxt,0x8611)
        with self.assertRaises(ValueError):
            code_bytes(blob,0x60e,3)
        with self.assertRaises(ValueError):
            inspect(blob)

    def test_relative_branches(self):
        blob=bytearray(32768)
        blob[0x7526:0x7529]=b'\x30\x99\xfd'
        item,nxt=decode(blob,0x7526)
        self.assertEqual(item['target'],0x7526)
        self.assertEqual(nxt,0x7529)


if __name__=='__main__':
    unittest.main(verbosity=2)
