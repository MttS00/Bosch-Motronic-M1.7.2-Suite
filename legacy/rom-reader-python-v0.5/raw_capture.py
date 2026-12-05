"""Receive-only serial observation. Records bytes, not a decoded ROM dump."""
import argparse
import hashlib
import json
import math
import time
from pathlib import Path
from tiny_ads import configure_receive


def status_candidates(data):
    """Candidate 05 FD p0 p1 XOR frames; matching does not establish origin."""
    result=[]
    for offset in range(max(0,len(data)-4)):
        frame=data[offset:offset+5]
        if frame[:2]!=b'\x05\xfd':
            continue
        total=0
        for byte in frame:
            total ^= byte
        if total==0:
            result.append({'offset':offset,'hex':frame.hex(' '),
                           'ram28_candidate':frame[2],'ram29_candidate':frame[3]})
    return result


def observe(port, output, baud, parity='N', duration=15.0, serial_factory=None,
            cancel=None, progress=None, clock=time.monotonic, max_bytes=1048576,
            idle_timeout=None, on_open=None):
    """Receive until STOP, optional duration, or silence after the first byte.

    Pass duration=None for an untimed session. Existing timed callers retain
    the 15-second default. idle_timeout is a silence heuristic for raw bytes.
    """
    if not port.strip() or baud <= 0 or parity not in ('N', 'E', 'O'):
        raise ValueError('Port, positive baud and parity N/E/O required')
    for value in (duration, idle_timeout):
        if value is not None and (not math.isfinite(value) or value <= 0):
            raise ValueError('Configured time limits must be positive and finite')
    if max_bytes <= 0:
        raise ValueError('Byte limit must be positive')
    output = Path(output)
    if output.exists():
        raise FileExistsError(output)
    if serial_factory is None:
        import serial
        serial_factory = serial.Serial
    connection = serial_factory(port=None, baudrate=baud, bytesize=8, parity=parity,
                                stopbits=1, timeout=0.1, xonxoff=False,
                                rtscts=False, dsrdtr=False)
    chunks = []
    data = bytearray()
    reason = 'duration'
    error = None
    last_received = None
    try:
        configure_receive(connection)
        connection.port = port
        connection.open()
        start = clock()
        if on_open:
            on_open()
        try:
            while True:
                now = clock()
                if cancel is not None and cancel.is_set():
                    reason = 'cancelled'
                    break
                if duration is not None and now - start >= duration:
                    break
                if (idle_timeout is not None and last_received is not None
                        and now - last_received >= idle_timeout):
                    reason = 'idle_after_data'
                    break
                if len(data) >= max_bytes:
                    reason = 'byte_limit'
                    break
                try:
                    chunk = connection.read(min(256, max_bytes - len(data)))
                except OSError as exc:
                    reason = 'serial_error'
                    error = str(exc)
                    break
                if chunk:
                    last_received = clock()
                    chunks.append({'received_after_open_s': round(last_received - start, 6),
                                   'offset': len(data), 'size': len(chunk)})
                    data.extend(chunk)
                    if progress:
                        progress(len(data))
        except KeyboardInterrupt:
            reason = 'cancelled'
        elapsed = clock() - start
    finally:
        connection.close()
    report = {
        'format': 'BMW-RAW-SERIAL-1', 'port': port, 'baud': baud, 'parity': parity,
        'requested_duration_s': duration, 'idle_timeout_s': idle_timeout,
        'elapsed_duration_s': round(elapsed, 6),
        'interface': 'tiny-ads-rx', 'stop_reason': reason, 'error': error,
        'byte_count': len(data), 'data_hex': data.hex(' '),
        'sha256': hashlib.sha256(data).hexdigest(), 'chunks': chunks,
        'candidate_status_frames': status_candidates(data),
        'limitations': 'Raw serial observation. Idle termination is a silence heuristic. '
                      'Times are PC delivery times. Hardware/profile compatibility remains unverified.'}
    with output.open('x', encoding='utf-8') as handle:
        json.dump(report, handle, indent=2)
        handle.write('\n')
    return report


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--port',required=True)
    p.add_argument('--baud',type=int,required=True)
    p.add_argument('--parity',choices=('N','E','O'),default='N')
    p.add_argument('--seconds', type=float, default=0,
                   help='0 listens until Ctrl+C; a positive number sets a duration')
    p.add_argument('--idle-seconds', type=float,
                   help='Stop after this silence interval, starting after the first byte')
    p.add_argument('--out',type=Path,required=True)
    a=p.parse_args()
    try:
        r=observe(a.port,a.out,a.baud,a.parity,
                  None if a.seconds == 0 else a.seconds, idle_timeout=a.idle_seconds)
        print(json.dumps({k:r[k] for k in ('byte_count','stop_reason','candidate_status_frames')},indent=2))
        return 1 if r['error'] else 0
    except (OSError,ValueError,ImportError) as exc:
        print('ERROR:',exc);return 1


if __name__=='__main__':
    raise SystemExit(main())
