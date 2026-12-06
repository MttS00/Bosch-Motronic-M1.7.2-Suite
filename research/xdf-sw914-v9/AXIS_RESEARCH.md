# SW914 v6 - Axis verification

## Results and scope

The 226 encoded axes in 174 v5 tables match routine 046A in the available reference ROM. No points required correction. Six of the 180 tables are indexed arrays and were not assigned physical axes.

The owner's internal ROM was unavailable at this stage. The tests validate reconstruction under the reference ROM convention. They do not establish that the installed processor runs that exact routine. The XDF gained no rpm, load percentage, angle or millisecond scales.

## Encoding

Each axis contains a RAM selector, point count N and N bytes D. For zero-based index i:

    P[i] = 256 - sum(D[i], ..., D[N-1])

The first point is 256 minus the sum of all the bytes. The first N-1 bytes are the gaps between consecutive points. The last is the upper anchor: P[N-1] = 256 - D[N-1].

For the RAM40 axis of structure 56E0, header 56EE, the seven bytes are 12, 14, 10, 12, 28, 20, 56 in decimal. The coordinates are 104, 116, 130, 140, 152, 180, 200.

The reference routine reads the selected RAM value and adds increments from the last point. Carry identifies the interval. Routine 046A returns the index, remainder and width; 0493 uses the endpoint when width is zero. Inputs below the first point and at or above the last point select the edge.

## Rows, columns and storage

In the 52 two-axis structures, the first header supplies Y rows and the second X columns. The reference convention is row-major:

    cell_address = base + row * column_count + column

This agrees with XDF addresses and dimensions. Y selects RAM3B and X selects RAM40 in the candidate injection and ignition pairs. A transform may intervene between the physical quantity and RAM, so increasing raw coordinates alone establish no physical direction.

## Pair boundaries

| Candidate family | Low-branch RAM40 axis | High-branch RAM40 axis | External threshold |
|---|---|---|---:|
| Injection, five pairs | 26,44,56,70,92,104 | 104,116,130,140,152,180,200 | 104 |
| Ignition, three pairs | 35,45,55,65,73,80 | 80,90,100,110,120,130,140,145,155 | 80 |

RAM3B axes match in each pair. The RAM40 endpoints meet at the v3 external selector thresholds. Under the reference pointer convention, values at or below the threshold select the low branch and higher values select the high branch. The two domains meet in raw RAM40. Physical load units, matching boundary cells and physical continuity require separate evidence.

## Reproduction

- Stock BIN SHA-256: `defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.
- Reference file SHA-256: `e262e6aa26ddf6c7c8aa02f636d422709309e0a08945739b84886204d1693e33`.
- 57,856 executions of the actual instructions 046A–0492: 256 inputs on 226 axes.
- An independent search validated intervals, indices, remainders, widths and the end-of-axis pointer.
- 2,699 row indexing checks, plus examination of index preparation in the two-dimensional reference routine.
- XDF labels were checked against computed points, thresholds across all eight pairs, and addresses and dimensions against headers.
- v5/v6 XML differs only in the title, descriptions and unit text. Coordinates, formulas, addresses, dimensions and checksum are unchanged.
- The DLL is byte-identical to v5 and can be reused.

AXIS_AUDIT.json and its CSV give each selector, header address, point count, increment ranges, encoded bytes and coordinates. AXIS_TEST_RESULTS.json records the v6 results. Earlier reports document previous revisions.

    python3 research/analyze_axes_v6.py --source /path/v5 --bin /path/original.BIN --reference /path/TotalCombinedROM.bin --output /path/new_audit

Use standard Python, the extracted v5 package and both BINs. The script runs offline and leaves BINs untouched. Its coverage excludes full numerical interpolation and physical conversion.

## TunerPro

Open M43B16_276_SW914_Raw_Research_v6.xdf with the stock BIN. Axis labels are static. Editing them leaves the underlying axis bytes intact. An increment editor would need to coordinate points, encoding and branch thresholds. Opening v6 in TunerPro remained unverified at release.

Next, trace the producers of RAM3B and RAM40 or compare raw values with independent diagnostic measurements.
