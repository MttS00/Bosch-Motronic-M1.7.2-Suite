"""Regressions for untimed listening, delayed ignition, STOP and GUI completion."""
import json
import queue
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from raw_capture import observe
from rom_reader_app import App
from serial_capture import receive
from test_raw_capture import Clock
from test_serial_capture import FakeSerial, ROM, encode


class Tests(unittest.TestCase):
    def test_untimed_session_waits_over_fifteen_seconds_and_saves_empty_stop(self):
        cancel = threading.Event()

        class Waiting(FakeSerial):
            reads = 0

            def read(self, size):
                self.reads += 1
                if self.reads == 400:
                    cancel.set()
                return b''

        with tempfile.TemporaryDirectory() as folder:
            destination = Path(folder) / 'waiting.serial.json'
            port = Waiting(b'')
            report = observe('TEST', destination, 9600, duration=None,
                             cancel=cancel, clock=Clock(),
                             serial_factory=lambda **kwargs: port)
            self.assertGreater(report['elapsed_duration_s'], 30)
            self.assertEqual(report['stop_reason'], 'cancelled')
            self.assertIsNone(report['requested_duration_s'])
            self.assertEqual(json.loads(destination.read_text())['byte_count'], 0)
            self.assertTrue(port.closed)

    def test_idle_timeout_only_starts_after_delayed_first_byte(self):
        class Delayed(FakeSerial):
            reads = 0

            def read(self, size):
                self.reads += 1
                if self.reads < 400:
                    return b''
                return super().read(size)

        with tempfile.TemporaryDirectory() as folder:
            report = observe('TEST', Path(folder) / 'delayed.json', 9600,
                             duration=None, idle_timeout=5, clock=Clock(),
                             serial_factory=lambda **kwargs: Delayed(b'\x05\xfd\x00\x00\xf8'))
            self.assertEqual(report['stop_reason'], 'idle_after_data')
            self.assertEqual(report['byte_count'], 5)
            self.assertGreater(report['chunks'][0]['received_after_open_s'], 30)
            self.assertGreaterEqual(report['elapsed_duration_s']
                                    - report['chunks'][0]['received_after_open_s'], 5)

    def test_stop_preserves_last_read_and_callbacks(self):
        cancel = threading.Event()
        ready = Mock()
        progress = Mock()

        class Stopping(FakeSerial):
            def read(self, size):
                cancel.set()
                return super().read(size)

        with tempfile.TemporaryDirectory() as folder:
            report = observe('TEST', Path(folder) / 'stopped.json', 9600,
                             duration=None, cancel=cancel, on_open=ready, progress=progress,
                             serial_factory=lambda **kwargs: Stopping(b'last bytes'))
            self.assertEqual(bytes.fromhex(report['data_hex']), b'last bytes')
            self.assertEqual(report['stop_reason'], 'cancelled')
            ready.assert_called_once()
            progress.assert_called_once_with(10)

    def test_bmr_completes_without_timeout_after_delayed_data(self):
        class Delayed(FakeSerial):
            reads = 0

            def read(self, size):
                self.reads += 1
                if self.reads < 400:
                    return b''
                return super().read(size)

        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / 'full.capture'
            ready = Mock()
            result = receive('TEST', output, 9600, timeout=None, on_open=ready,
                             serial_factory=lambda **kwargs: Delayed(encode(ROM)))
            self.assertEqual(result['blocks'], 256)
            self.assertEqual(output.read_bytes(), encode(ROM))
            ready.assert_called_once()

    def test_invalid_idle_timeout_creates_no_output(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'invalid.json'
            for value in (0, -1, float('inf'), float('nan')):
                with self.assertRaises(ValueError):
                    observe('TEST', path, 9600, duration=None, idle_timeout=value)
                self.assertFalse(path.exists())

    def make_app(self):
        app = App.__new__(App)
        app.root = Mock()
        app.cancel = threading.Event()
        app.busy = True
        app.closing = False
        app.stopping = False
        app.started_at = 10
        app.finished_elapsed = None
        app.received_count = 0
        app.session_raw = True
        app.stop_button = Mock()
        app.capture_button = Mock()
        app.raw_button = Mock()
        app.status = Mock()
        app.statistics = Mock()
        app.events = queue.Queue()
        app.write = Mock()
        return app

    def test_gui_close_waits_for_saved_result(self):
        app = self.make_app()
        app.close()
        self.assertTrue(app.cancel.is_set())
        self.assertTrue(app.closing)
        app.root.destroy.assert_not_called()
        app.events.put(('raw_progress', 10))
        app.events.put(('done', {'file': 'saved.json', 'error': None}))
        with patch('rom_reader_app.time.monotonic', return_value=50):
            app.poll()
        app.root.destroy.assert_called_once()
        self.assertEqual(app.received_count, 10)
        self.assertEqual(app.finished_elapsed, 40)

    def test_gui_timer_freezes_on_completion(self):
        app = self.make_app()
        app.events.put(('done', {'error': None}))
        with patch('rom_reader_app.time.monotonic', return_value=50):
            app.poll()
        first = app.statistics.set.call_args
        with patch('rom_reader_app.time.monotonic', return_value=200):
            app.poll()
        self.assertEqual(first, app.statistics.set.call_args)

    def test_gui_raw_entry_selects_untimed_and_optional_idle(self):
        app = self.make_app()
        app.busy = False
        for name, value in (('baud', '9600'), ('port', 'COM1'),
                            ('interface', 'tiny-ads'), ('parity', 'N'),
                            ('auto_stop', True), ('idle_seconds', '5')):
            field = Mock()
            field.get.return_value = value
            setattr(app, name, field)
        app.progress = {}
        worker_threads = []

        def thread_factory(target, daemon):
            thread = Mock()
            thread.target = target
            worker_threads.append(thread)
            return thread

        captured = {'byte_count': 0, 'stop_reason': 'cancelled', 'error': None,
                    'candidate_status_frames': []}
        with patch('rom_reader_app.filedialog.asksaveasfilename', return_value='test.json'), \
                patch('rom_reader_app.threading.Thread', side_effect=thread_factory), \
                patch('rom_reader_app.observe', return_value=captured) as receiver:
            app.acquire(raw=True)
            worker_threads[0].target()
            kwargs = receiver.call_args.kwargs
            self.assertIsNone(kwargs['duration'])
            self.assertEqual(kwargs['idle_timeout'], 5)
            self.assertIs(kwargs['cancel'], app.cancel)
            self.assertTrue(callable(kwargs['on_open']))


if __name__ == '__main__':
    unittest.main(verbosity=2)
