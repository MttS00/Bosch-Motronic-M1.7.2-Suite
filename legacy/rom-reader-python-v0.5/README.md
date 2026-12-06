# Historical Python receiver v0.5

This preserved source is **not the working ADS extractor**. Use [the current guide](../../docs/SETUP_AND_EXTRACTION.md) for the successful method.

The earlier prototype supports a synthetic 8051 MOVC/CRC core, BMR1 block reception, raw serial observation, optional silence termination and a Tkinter GUI. A complete BMR1 transmitter integrated into ECU firmware was not delivered or validated. Sparse raw bytes observed with the original firmware are not a ROM dump.

The historical manifest records the original prototype package. See the [root manifest](../../FILE_MANIFEST.json) for the current English interface. Their `hardware_validation=false` statements refer to this prototype, not to the later ADS reader. Original Italian guides and exact release ZIPs are in the private archive.

Offline test examples, from this directory:

```sh
python -m unittest test_serial_capture test_integration test_raw_capture test_session_stop
python test_reader.py
```

GUI/serial use additionally requires Tkinter and the dependencies in requirements.txt. Do not program a speculative reader BIN based solely on these sources; no such hardware-ready firmware is part of this package.
