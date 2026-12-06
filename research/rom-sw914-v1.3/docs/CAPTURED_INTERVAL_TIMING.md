# Captured-interval timing reconstruction

Date: 2026-10-19. Reference: Bosch 0261203276, SW1267358591.
The owner's EPROM label is SW1267357914; no dump has yet confirmed compatibility.
Reference BIN SHA256: a41f3cd026788f0785fd2f603c35ed40493071d012c72f80124002b289b914ac.

## Result and limits

The available external code contains both the period-normalization block and
the final multiplication helper. Together they support a nominal offset
of X/8 selected captured intervals for parameters 57DA and 57EC.
This is a conditional reconstruction across unavailable internal calls, not
a verified end-to-end execution trace of the actual ECU.

Two provisional XDF views use `X / 8` and units `captured intervals (provisional)`.
The original raw views remain. Both views edit the same bytes.
No fixed millisecond equation or new degree conversion has been assigned.

## Provenance of the selected period

The external routine at 28D7-28E8 subtracts indirect RAMCC:CD:CE from
RAMC9:CA:CB, retaining the low two bytes in R3:R2 and checking the extended
result. Another branch at 28F0-2935 processes several differences from
the capture-history buffers and selects or adjusts the interval using
additional comparisons through 298C. These buffers belong to the timer
capture-history path previously traced at 5DEE-5E09.

Call the incoming 16-bit value `P = 256*R3 + R2`. P is a selected interval;
do not assume it always means one crank tooth or one cylinder event.
Other exceptional/re-entry branches are not fully reconstructed.

## Internal-ROM boundary

Before normalization, the routine calls internal addresses 05CB, or 054E
and 05CB, at 2B1D/2B22/2B3D. Their bytes are absent from this BIN.
The supplied separate TotalCombinedROM.bin implementations preserve R2/R3,
which is compatible with their subsequent external use, but that internal
ROM belongs to a different firmware variant. Preservation on the actual
firmware remains an assumption. Without it, P cannot be confidently tied
across the calls to the capture difference.

## Exact external normalization

For the actual pair entering 2B96, define `k=max(bit_length(P)-8,0)`.
Block 2B96-2BB3 produces mantissa M and exponent E:

- If k is 0 or 1: `M=floor(P/4)` and `E=0`.
- Otherwise: `M=floor(P/2^k)` and `E=k-2`.

The pair is then used in downstream calculations. Helpers 3652 and 3674
preserve this pair in their available implementations. Their accumulator,
B and R4 temporaries must not be confused with R2/R3.

## Exact final multiplication

At 9A37-9A4D, indirect RAM8E and RAM8F are each passed as X to helper3674.
For the pair M/E reaching that helper, its 16-bit output is:

- E=0: `ticks=floor(X*M/2)`.
- E>=1: `ticks=min(65535, X*M*2^(E-1))`.

Combined with the normalization, this approximates `X*P/8`, with integer
quantization and possible saturation. The helper result goes to RAM12:13
or RAM14:15, with low byte first.

At 2386-2390, RAM12:13 is added to captured CRC to program CC1.
At 9912-991C, RAM14:15 is added to CC1 for a subsequent compare.
This establishes relative scheduling operations, not their precise
physical start/end labels or sensor routing.

## Clock interpretation

At 5BDF, `MOV T2CON,#85h` selects timer mode with the divide-by-24
prescaler. The mask/set sequence at 5F6F-5F72 also sets this rate.
At 78F1 another path writes 01h, selecting the divide-by-12 rate instead.
Therefore a universal timer tick across all paths must not be assumed.

For the 85h mode and a 12 MHz oscillator:

`timer_frequency = 12000000/24 = 500000 Hz`

`tick = 2 us`, so `runtime_offset_us = 2*ticks`.

The Siemens manual explicitly describes this prescaler behavior:
[SAB 80515/SAB 80C515 User's Manual, section 7.5.1, printed page 87](https://www.keil.com/dd/docs/datashts/infineon/80x515_um.pdf).

The [original Elektroda report](https://www.elektroda.com/rtvforum/topic2622430.html)
associates 446NDK with 12 MHz and states that several Bosch devices were
checked. This supports the nominal clock interpretation; it is not a
measurement of the owner's board or a manufacturer specification for its
complete marking. The suffix tolerance and temperature rating are not established.

## Values and examples

| Curve | Stock raw values | Nominal interval multiples |
|---|---|---|
| 57DA | 21,18,15,12,14,15,14,11 | 2.625,2.250,1.875,1.500,1.750,1.875,1.750,1.375 |
| 57EC | 56,49,49,50,53,57,59,69 | 7.000,6.125,6.125,6.250,6.625,7.125,7.375,8.625 |

For example, if P reaching normalization is 2000 ticks, M=250 and E=1.
With X=21 the result is 5250 ticks, or 10.5 ms in the 2 us/tick mode.
With P=4000 ticks, M=250 and E=2, the same X gives 10500 ticks, or 21 ms.
These are arithmetic examples, not observed operating points or rpm assignments.

## Verification performed

A small interpreter executed the actual external instruction bytes for
all 65536 normalization inputs and 3584 multiplication cases spanning
branch, quantization and saturation boundaries. Results matched the derived
formulas. This verifies those isolated external arithmetic blocks, not
the missing internal routines, interrupt cadence or physical ECU behavior.

The XDF has 178 table entries and 29 scalars, including duplicate display
views. Existing numeric definitions were preserved. XML and unique IDs
were checked. The original BIN was not modified. This revision has not
been opened in TunerPro in this environment.

## Remaining work

- Confirm the actual internal helper implementations and exceptional paths.
- Establish capture geometry before translating fractions into degrees.
- Read SW1267357914 and compare its code, map locations and internal dependencies.
- Verify the oscillator and timer behavior on the owner's board.
- Reconstruct counter cadence separately; curve 5822 is not a direct timer value.
