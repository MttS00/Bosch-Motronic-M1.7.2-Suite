"""Passive BMR1 serial receiver. No diagnostic requests or firmware upload."""
import argparse
import binascii
import math
import time
from pathlib import Path
from rom_capture import MAGIC, FRAME_SIZE, CAPTURE_SIZE, decode_capture, CaptureError
from tiny_ads import configure_receive


class StreamCapture:
    """Synchronize at a valid address-zero frame, then require exact sequence."""
    def __init__(self, noise_limit=65536):
        self.pending = bytearray()
        self.frames = bytearray()
        self.discarded = 0
        self.noise_limit = noise_limit

    @property
    def blocks(self):
        return len(self.frames) // FRAME_SIZE

    @property
    def complete(self):
        return len(self.frames) == CAPTURE_SIZE

    def feed(self, data):
        if self.complete:
            raise CaptureError('Capture already complete')
        self.pending.extend(data)
        while not self.complete:
            if not self.frames:
                # Startup bytes and partial first frames may precede the next run.
                while len(self.pending) >= FRAME_SIZE:
                    frame = self.pending[:FRAME_SIZE]
                    valid = (frame[:8] == MAGIC + b'\x01\x00\x00\x20' and
                             binascii.crc_hqx(frame[4:-2], 0xffff) == int.from_bytes(frame[-2:], 'big'))
                    if valid:
                        break
                    del self.pending[0]
                    self.discarded += 1
                    if self.discarded > self.noise_limit:
                        raise CaptureError('No valid start frame within noise limit')
            if len(self.pending) < FRAME_SIZE:
                return
            frame = self.pending[:FRAME_SIZE]
            offset = self.blocks * 32
            if frame[:8] != MAGIC + b'\x01' + offset.to_bytes(2, 'big') + b'\x20':
                raise CaptureError(f'Unexpected frame at {offset:04X}; repeat acquisition')
            if binascii.crc_hqx(frame[4:-2], 0xffff) != int.from_bytes(frame[-2:], 'big'):
                raise CaptureError(f'CRC error at {offset:04X}; repeat acquisition')
            self.frames.extend(frame)
            del self.pending[:FRAME_SIZE]
        decode_capture(self.frames)


def receive(port, output, baud, timeout=60.0, serial_factory=None, progress=None, cancel=None,
            interface='generic', parity='N', on_open=None):
    """One run, exclusive output; serial_factory permits testing without hardware."""
    if baud <= 0 or (timeout is not None and (timeout <= 0 or not math.isfinite(timeout))):
        raise ValueError('Baud and timeout must be positive')
    if not port.strip():
        raise ValueError('Serial port is required')
    if interface not in ('generic', 'tiny-ads') or parity not in ('N', 'E', 'O'):
        raise ValueError('Unsupported interface/parity')
    output = Path(output)
    if output.exists():
        raise FileExistsError(output)
    if serial_factory is None:
        import serial
        serial_factory = serial.Serial
    stream = StreamCapture()
    # Configure lines before open. Actual electrical behavior depends on adapter/driver.
    connection = serial_factory(port=None, baudrate=baud, timeout=0.1,
                                bytesize=8, parity=parity, stopbits=1,
                                xonxoff=False, rtscts=False, dsrdtr=False)
    try:
        if interface == 'tiny-ads':
            configure_receive(connection)
        else:
            connection.dtr = False
            connection.rts = False
        connection.port = port
        connection.open()
        if on_open:
            on_open()
        deadline = None if timeout is None else time.monotonic() + timeout
        previous = -1
        while not stream.complete:
            if cancel is not None and cancel.is_set():
                raise CaptureError('Acquisition cancelled')
            if deadline is not None and time.monotonic() >= deadline:
                raise CaptureError(f'Timeout after {stream.blocks}/256 blocks')
            stream.feed(connection.read(256))
            if progress and previous != stream.blocks:
                previous = stream.blocks
                progress(previous)
        # Validate before creating an output; no incomplete files on transport errors.
        decode_capture(stream.frames)
        with output.open('xb') as handle:
            handle.write(stream.frames)
        return {'blocks': stream.blocks, 'discarded_startup_bytes': stream.discarded,
                'interface': interface, 'parity': parity,
                'output': str(output)}
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', required=True)
    parser.add_argument('--baud', type=int, required=True, help='Verified reader baud; no assumed ECU default')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--timeout', type=float, default=60,
                        help='0 disables timeout; default 60 seconds')
    parser.add_argument('--interface', choices=('generic', 'tiny-ads'), default='generic')
    parser.add_argument('--parity', choices=('N', 'E', 'O'), default='N')
    args = parser.parse_args()
    try:
        print(receive(args.port, args.out, args.baud, None if args.timeout == 0 else args.timeout,
                      interface=args.interface, parity=args.parity))
        return 0
    except (OSError, ValueError, ImportError) as exc:
        print('ERROR:', exc)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
