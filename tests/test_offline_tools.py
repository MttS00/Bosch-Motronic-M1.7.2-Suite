"""Failure-boundary tests; the real capture is checked separately, outside Git."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "tools" / (name + ".py"))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

patcher = module("patch_api32")
verifier = module("verify_artifacts")

class OfflineTools(unittest.TestCase):
    def test_wrong_dll_is_rejected(self):
        with self.assertRaises(ValueError):
            patcher.patch(bytes(843776))

    def test_short_capture_is_rejected(self):
        with self.assertRaises(ValueError):
            verifier.verify(b"\x02\x03", b"\x02\x03")

    def test_changed_second_pass_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "differ"):
            verifier.verify(bytes(8192), bytes(8191) + b"\x01")

    def test_identical_unrelated_captures_are_not_authenticated(self):
        with self.assertRaisesRegex(ValueError, "not this project's"):
            verifier.verify(bytes(8192), bytes(8192))

if __name__ == "__main__":
    unittest.main()
