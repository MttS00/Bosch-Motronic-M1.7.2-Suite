# Mappa B16 Log Viewer

An offline viewer for Mappa B16 Logger CSV files. It runs on 32-bit and 64-bit Windows with .NET Framework 4.0 or later. It works without INPA, EDIABAS or an ECU connection.

## Logger v1.2 Raw compatibility

Viewer v1.0 opens CSVs from [Logger v1.2 Raw](../logger/README.md) and plots the converted values in `value_ediabas`. The logger records the `raw_*` fields in the CSV. Open the file in a CSV editor or spreadsheet to inspect those fields.

## K-Line logger CSV

The viewer also opens the CSV files written by the [SW914 K-Line logger](../../research/extended-logging-sw914/logger-rc35/README.md). Converted channels come first, then the raw RAM bytes. A new diagnostic session is shown as a gap. Channels whose formula is not verified on the car are marked with an asterisk. A CSV can also be dropped onto the program file.

## Use

1. Copy this folder to a writable location and run `Start-LogViewer.cmd`. The launcher compiles and opens the program.
2. Select **Open CSV** or drag a CSV into the window. **Open example** loads a demonstration with simulated readings.
3. Select channels on the left. Each chart has its own vertical scale and shares the time axis.
4. Move the pointer to inspect the sample nearest the vertical marker. Scroll to zoom, drag to pan, or select **Reset view** to restore the full range.
5. For a log still being recorded, use **Reload** to read the appended rows.

The horizontal axis uses actual job completion times. Missing or failed observations create gaps. Unverified voltage values retain their original readings and are marked with an asterisk. C# sources are in `source/`.
