# Mappa B16 - DME13_4 diagnostic conversions

Static analysis on 6 December 2026 of the PRG included with Logger v1.1. PRG SHA-256: `777bf36668a8fa950e41ad5d679ec17f0ca2368ee0d0ab4343e27e17addd267b`. The existing BimmerDis tool was used for disassembly. No ECU execution was performed.

## Results

The C# code copies the EDIABAS results directly. The PRG's BETRIEBSWMATRIX defines these conversions for raw byte x:

| Field | Declared source | Formula | Unit |
|---|---|---|---|
| Engine speed | RAM 003C | 10*x | rpm |
| Ignition advance ZW | RAM 0050 | 108-0.75*x | crankshaft degrees |
| Load LAST | RAM 0040 | 0.05*x | ms |
| Engine temperature | RAM 0038 | 0.65*x-32.5 | °C |
| Intake air temperature | RAM 0037 | 0.65*x-33.5 | °C |
| Battery | RAM 0036 | 0.0944*x | V |
| Throttle DKP_% | RAM 0036 | 0.00488*x | reported % |

Jobs select the row by name. With TYP=1 they multiply by FAKT_A and add FAKT_B. ORD=-- takes S2[3] and clears the high byte. For RAM, the request buffer is `06 00 01 02 AH AL`. The PRG accepts FB, FD or FE at S2[2]. This is the buffer passed to `xsend`. The complete telegram on the wire may differ.

## Limits and discrepancies

Battery voltage and throttle percentage share address 0036. For example, x=208 gives 19.6352 V and 1.01504%, both present in the CSV. This confirms numerical consistency with the PRG. Physical validation of the labels is still required. The PRG is described as DME 1.3 for M43, with a test-use note. Verify compatibility per signal.

The speed scale uses one byte, so this path represents up to 2,550 rpm without further processing. The log stays below that limit. Evidence is required to extend the scale to the engine's full speed range.

## CSV check

| Result | Samples | Consistent with an integer byte (0–255) |
|---|---:|---|
| STATUS_MOTORDREHZAHL_WERT | 25 | Yes |
| STATUS_LAST_WERT | 25 | Yes |
| STATUS_ZUENDWINKEL_WERT | 24 | Yes |
| STATUS_UBATT_WERT | 25 | Yes |
| STATUS_DKP_WERT | 25 | Yes |

Inverting the formulas yields candidate bytes that reproduce the converted values. It cannot recover captured telegrams or independently verify the PRG conversion.

## Connection to ROM research

Earlier research identifies RAM40 as the selection and interpolation input and reconstructs its producer at 654E–6568. The PRG suggests a diagnostic scale of 0.05 ms per unit. The correspondence between diagnostic address 0040 and firmware RAM40 and the scale's applicability to SW914 still require verification. Diagnostic speed uses 003C while several map axes use RAM3B. The factor of 10 and the RAM50 advance formula require separate verification before applying them to axes or ignition map cells.

The owner confirmed that engine start and stop were consistent with the active section of the CSV, about 15:04:36–15:06. No XDF scale was updated at this stage.

Next, trace the firmware RAM read service and the relationships between RAM3B/3C and RAM50, then record raw telegrams alongside the converted values. The 2-microsecond Timer 2 reference remains conditional on branch execution and hardware compatibility.
