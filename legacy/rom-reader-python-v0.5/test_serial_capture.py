"""Transport regression tests: synthetic frames, no ECU or serial hardware."""
import binascii
import tempfile
import threading
import unittest
from pathlib import Path
from rom_capture import CaptureError, decode_capture
from serial_capture import StreamCapture, receive


ROM = bytes(range(256)) * 32


def encode(rom):
    result = bytearray()
    for offset in range(0, 8192, 32):
        body = b'\x01' + offset.to_bytes(2, 'big') + b'\x20' + rom[offset:offset + 32]
        result.extend(b'BMR1' + body + binascii.crc_hqx(body, 0xffff).to_bytes(2, 'big'))
    return bytes(result)


class FakeSerial:
    def __init__(self, data):
        self.data = data
        self.opened = False
        self.closed = False
        self.is_open = False
    def open(self):
        assert self.dtr is False and self.rts is False
        self.opened = True
        self.is_open = True
    def read(self, size):
        chunk, self.data = self.data[:size], self.data[size:]
        return chunk
    def close(self):
        self.closed = True
        self.is_open = False


class Tests(unittest.TestCase):
    def test_fragmentation_and_startup(self):
        raw = b'noiseBMR' + encode(ROM)[42:84] + encode(ROM)
        for chunk in (1, 7, 42, 256, 1024):
            stream = StreamCapture()
            for start in range(0, len(raw), chunk):
                stream.feed(raw[start:start + chunk])
            self.assertTrue(stream.complete)
            self.assertEqual(decode_capture(stream.frames), ROM)
            self.assertEqual(stream.discarded, 50)

    def test_corruption_after_start(self):
        raw = bytearray(encode(ROM))
        raw[84 + 10] ^= 1
        with self.assertRaises(CaptureError):
            StreamCapture().feed(raw)

    def test_missing_repeated_reordered(self):
        raw = encode(ROM)
        for bad in (raw[:42] + raw[84:], raw[:84] + raw[42:], raw[:42] + raw[84:126] + raw[42:84]):
            with self.assertRaises(CaptureError):
                StreamCapture().feed(bad)

    def test_noise_bound(self):
        with self.assertRaises(CaptureError):
            StreamCapture(noise_limit=10).feed(b'x' * 100)

    def test_serial_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'one.capture'
            serial = FakeSerial(encode(ROM))
            receive('TEST', out, 9600, serial_factory=lambda **kw: serial)
            self.assertTrue(serial.closed)
            self.assertEqual(out.read_bytes(), encode(ROM))
            with self.assertRaises(FileExistsError):
                receive('TEST', out, 9600)

    def test_timeout_cancel_and_corruption_leave_no_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            for mode in ('timeout', 'cancel', 'corrupt'):
                raw = bytearray(encode(ROM))
                raw[70] ^= 1
                serial = FakeSerial(raw if mode == 'corrupt' else b'')
                cancel = threading.Event()
                if mode == 'cancel':
                    cancel.set()
                out = Path(tmp) / mode
                with self.assertRaises(CaptureError):
                    receive('TEST', out, 9600, timeout=.001, cancel=cancel,
                            serial_factory=lambda **kw: serial)
                self.assertTrue(serial.closed)
                self.assertFalse(out.exists())

    def test_uniform_data_rejected(self):
        with self.assertRaises(CaptureError):
            StreamCapture().feed(encode(bytes(8192)))


if __name__ == '__main__':
    unittest.main(verbosity=2)
