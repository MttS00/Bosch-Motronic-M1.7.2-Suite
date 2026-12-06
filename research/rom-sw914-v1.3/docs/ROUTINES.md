# Captured routine contracts

All addresses below are **CODE addresses**, not raw external file offsets.
Tests assume register bank 0 at entry unless stated otherwise. The interpreter
models separate direct SFR and indirect RAM addressing, register banks, a stack,
and the instructions encountered; it does not model peripheral behavior or
interrupts. These are isolated software contracts, not complete ECU execution.

## 0400 — selector dispatch and interpolation

Inputs: RAM73:74 is the big-endian pointer-directory base; RAM75:76 is the
selector-list address; caller R2 is the selector index. The routine saves PSW,
B and DPTR, reads the index and increments R2 in the caller's bank, then sets
PSW.RS0 to use bank 1 when entered from bank 0.

For selector other than FF:

```text
selector = CODE[list + original_R2]
pointer_slot = directory + (selector & 0xFE)
header = big_endian_word(CODE[pointer_slot : pointer_slot+2])
two_axes = selector & 1
```

Bit address 4B is cleared. One-axis dispatch calls 046A then 0493. Two-axis
dispatch resolves the first axis (rows), then the second (columns), interpolates
along the columns in each selected row and then between those row results.
Data are row-major. The output byte is A. This is sequential integer
interpolation; do not replace it with a single floating-point bilinear formula
if bit-exact results matter.

Selector FF is a sentinel: return A=FF, set bit 4B, advance caller R2 modulo
256, restore context. It is not treated as a pointer index.

Verified restored state: B, DPTR, stack pointer and PSW bits 7..1. Accumulator
parity follows the returned A, so do not claim invariant PSW bit 0. Bank-1
working registers are scratch. The tests do not establish safe entry from all
other banks; setting RS0 is not an unconditional selection of bank 1.

Coverage: 122 one-axis map instances × 256 values; 52 two-axis instances × an
81-point grid = 35,444 full calls. The fixtures are the 174 encoded-axis maps
from the existing audit, not all 183 XDF definitions. Nine definitions outside
that set are not newly validated as encoded-axis maps. Special FF path: 16
calls covering four PSW patterns and four index boundaries.

## 046A–0492 — axis decoding

The header is `[RAM selector, point count N, N encoded steps]`.

```text
point[i] = 256 - sum(step[i:])
```

The return includes a one-based interval index R1, point count R2, residual R0,
interval width R3, and DPTR advanced past this axis. Outside the interior domain,
width is zero and the edge point is used by interpolation. All 256 byte inputs
for all 226 axis instances were checked, including all of those outputs.

## 0493–04C9 — interpolation, with arithmetic entry at 04A2

For an interior interval of width `w`, residual `x`, and adjacent cells `lo,hi`,
the independently checked formula is:

```text
q = floor(abs(hi-lo) * x / w + 0.5)
result = lo + q if hi >= lo else lo - q
```

The integer oracle implements `q = (2*abs(hi-lo)*x + w) // (2*w)`.
Ties round the magnitude of the correction upwards, not the final result
uniformly upwards. For example, 10→11 at its midpoint returns 11; 11→10 at
its midpoint returns 10. For width zero, the current edge cell is returned.

96,512 calls cover every endpoint pair at width 118 and residual 59, all
residuals for every interval width observed in the audit with ten endpoint
pairs, and all 256 edge values with width zero. Observed widths range from 1
to 118 with gaps (exact set in the JSON report). This is not exhaustive over
all endpoint × width × residual combinations. Do not extrapolate the formula
to arbitrary byte widths: exploratory synthetic widths above the observed
domain did not uniformly match it. The model and routine contract need further
study before any such generalization.

## 0B92–0BCA — three-byte majority and fallback

Under bank 0, three successive CODE bytes are copied into indirect RAM 02,03,04,
which are the active R2,R3,R4. The routine returns the repeated value when any
two agree. If all differ, it returns the caller's R5.

| Equality pattern | Returned A | R6 |
|---|---|---:|
| All three equal | That value | 3 |
| Exactly two equal | Majority value | 1 |
| All three different | Input R5 | 0 |

DPTR advances by three. R0 is preserved. R1, R2..R4, R6, A and B are working
state. There are 6,647 tested triples including every all-equal value, each
pair placement against representative alternatives, and 4,096 deterministic
all-different triples.

The external caller at 760A sets R5=FF and R0=BA, calls 0B92, then stores
A through R0 at 7611. The next helper call is preceded by R5=1 and an R0
increment. This supports a repeated-data/fallback interpretation of that
local path. It does not establish physical meanings for BA bits, source data
lifetime, or the complete 0AF2 search/caller path. In other banks indirect
RAM02..04 are not the active R2..R4, so the majority contract cannot simply be
assumed there.

## 054E–0561 — multiply a byte by a word

For input `a=A` and `word=(R7<<8)|R6`:

```text
product = a * word
R7:R6:R5 = unsigned 24-bit product
B_out = B_in
A_out = B_in
```

R4 is not modified along this path. Verified for every byte multiplier and
nine word boundary/representative values (2,304 cases). In particular, B:A is
**not** the returned product. The output is the three-register word.

## 05C8 — tail entry into bounded left shift

This entry starts with a conditional branch into 05B8, not at the start of the
separate routine at 05CB. Input A is an unsigned shift budget `k` and input
R7:R6:R5 is a 24-bit value `v`.

```text
s = min(k, 24 - bit_length(v)) if v != 0 else k
R7:R6:R5 = v << s
A = k - s
```

The loop stops when the budget is exhausted or the high bit of R7 is already
set. No high bit is shifted away. A zero value consumes the whole budget.
6,400 cases cover all budgets for nine boundary values and 4,096 deterministic
random value/budget pairs. This does not characterize entry 05A7 or 05CB.

## External 3B19–3B22 — composed numeric path

Actual external instructions call 054E, set A=R4+1 modulo 256, call 05C8,
then copy returned A to R4. For input multiplier `a`, word `w`, exponent-like
raw byte `e=R4`:

```text
p = a*w
k = (e+1) & 255
s = min(k, 24-bit_length(p)) if p != 0 else k
R7:R6:R5 = p << s
R4 = k-s
```

6,400 composed calls were executed, including e=255 wraparound. The caller at
3B6B writes R7,R6,R4 to XDATA0020,0021,0022; R5 is not one of those three
written bytes. This looks like a scaled numeric representation but the
physical timebase and actuator semantics remain open. The next investigation
is the actual 104C consumer and its timing dependencies.
