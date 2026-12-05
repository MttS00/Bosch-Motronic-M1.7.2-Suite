import json
import tempfile
import threading
import unittest
from pathlib import Path
from raw_capture import observe,status_candidates
from test_serial_capture import FakeSerial


class Clock:
    def __init__(self):self.value=0
    def __call__(self):self.value+=.1;return self.value


class Tests(unittest.TestCase):
    def test_candidate_is_only_xor_checked(self):
        self.assertEqual(status_candidates(b'noise\x05\xfd\x00\x00\xf8')[0]['offset'],5)
        self.assertFalse(status_candidates(b'\x05\xfd\x00\x00\xf9'))
        self.assertFalse(status_candidates(b'\x05\xfd\x00\x00'))

    def test_observation_keeps_unframed_data_and_settings(self):
        with tempfile.TemporaryDirectory() as t:
            p=Path(t)/'one.json';port=FakeSerial(b'garbage\x00\xff')
            r=observe('TEST',p,9600,'E',duration=.8,clock=Clock(),serial_factory=lambda **kw:port)
            self.assertEqual(bytes.fromhex(r['data_hex']),b'garbage\x00\xff')
            self.assertEqual(json.loads(p.read_text())['byte_count'],9)
            self.assertEqual(r['stop_reason'],'duration')
            self.assertTrue(port.closed)
            self.assertFalse(port.break_condition)
            with self.assertRaises(FileExistsError):observe('TEST',p,9600)

    def test_empty_and_cancelled_are_recorded(self):
        for cancelled in (False,True):
            with tempfile.TemporaryDirectory() as t:
                e=threading.Event()
                if cancelled:e.set()
                r=observe('TEST',Path(t)/'one.json',9600,duration=.5,clock=Clock(),cancel=e,
                          serial_factory=lambda **kw:FakeSerial(b''))
                self.assertEqual(r['byte_count'],0)
                self.assertEqual(r['stop_reason'],'cancelled' if cancelled else 'duration')

    def test_read_error_retains_received_bytes(self):
        class Broken(FakeSerial):
            def read(self,size):
                if self.data:return super().read(size)
                raise OSError('test disconnection')
        with tempfile.TemporaryDirectory() as t:
            port=Broken(b'hello')
            r=observe('TEST',Path(t)/'one.json',9600,clock=Clock(),serial_factory=lambda **kw:port)
            self.assertEqual(r['stop_reason'],'serial_error')
            self.assertEqual(bytes.fromhex(r['data_hex']),b'hello')
            self.assertTrue(port.closed)

    def test_byte_limit(self):
        with tempfile.TemporaryDirectory() as t:
            r=observe('TEST',Path(t)/'one.json',9600,max_bytes=3,clock=Clock(),
                      serial_factory=lambda **kw:FakeSerial(b'abcdef'))
            self.assertEqual(r['byte_count'],3)
            self.assertEqual(r['stop_reason'],'byte_limit')


if __name__=='__main__':unittest.main(verbosity=2)
