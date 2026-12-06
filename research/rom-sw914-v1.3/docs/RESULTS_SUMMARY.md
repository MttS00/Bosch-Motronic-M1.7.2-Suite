# Mappa B16 - Internal ROM research results

5 December 2026.

## Version 1.1

- Identified and executed the direct reader at 12F4 in block 12EF. XDATA0020–0022 contributes to RAM57–59.
- Verified multiplication at 0562 and signed shifts at 05A7, including truncation and edge cases.
- Verified a RAM57–59 use at 3140 and later isolated saturation, complement and addition fragments on SFR pairs C4:C5 and C6:C7.
- Corrected the initial investigation. Prefix 104C instead reads XDATA0043–004A. Nearby calls alone did not establish direct consumption.

The interpreter ran **712,833 firmware fragment cases** and **16 interpreter tests**, including the previous tests. Interrupts, running counters and peripherals remain outside the model.

## Version 1.0 results

1. Confirmed all 226 axes against captured ROM instructions with 57,856 cases, one for each possible input on each axis.
2. Verified integer interpolation and correction rounding in 96,512 cases. On descending segments, half steps round toward the lower result.
3. Executed full routine 0400 for 174 encoded-axis maps in 35,444 calls. Two-dimensional maps use successive interpolations with intermediate rounding.
4. Confirmed the 16 selector associations across eight map pairs in 1,024 calls using external code and internal ROM. Raw thresholds remain 104 and 80 for the candidate families.
5. Reconstructed 0B92. With register bank 0, it reads three bytes, selects a value repeated at least twice and otherwise uses R5. This establishes one step of the RAM BA write path. Bit meanings remain open.
6. Reconstructed 054E and 05C8 and verified their composition at external 3B19. The first multiplies a byte by a word. The second left-shifts the 24-bit result within a budget and stops at the high bit. 05C8 enters the loop, while 05CB is the routine entry.
7. Confirmed the original BIN checksum C6A2 with the captured ROM.

## Open questions at this stage

Physical units such as rpm, load percentage, ignition angle and injection duration require signal and timing reconstruction. The injection and ignition family names are candidate assignments. Fragment tests run in an interpreter without interrupts or peripherals.

The existing XDF was unchanged at this stage. The release contained reproducible research sources, JSON results and formulas. Priorities included the branches and corrections from 314C to 323B, the selection of published values versus current registers, and hardware counter configuration before assigning a timing scale.

## Version 1.2 - Continuous path

Verified 314C–3252 end to end: optional correction from 4770, two saturated adjustments, a calibration minimum, optional doubling and publication of RAM5B:5C. The coefficient at DPTR+35 multiplied by 25 is a minimum.

16,864 new cases bring the total to 729,697 firmware cases and 18 interpreter tests. The stored mode and RAM5A counter updates are documented. Scheduling, interrupts and the hardware timing scale remained open. XDF and dumps were unchanged.

## Version 1.3 and test XDF

Connected the continuous 3140–3252 path in 12,216 new cases, for a total of 741,913 firmware cases. TEST v10 contains 185 tables and 47 constants. Earlier values and addresses are preserved, with two raw arrays at 4770/4780 added. The [XDF test guide](XDF_TEST_GUIDE.md) documents the procedure and stock values. TunerPro and ECU behavior were still awaiting verification.
