# SW914 indirect RAM BA: candidate origin and evidence boundary

29 October 2026. Owner external EPROM SHA256:
`defae62c6a917e3383346219a8ac76e8f3253178429f01fb1c8768e3f2cb790a`.

## Result

The external code prepares R0=BA before calling internal CODE0B92, then
executes MOV @R0,A at CODE7611. This is a candidate whole-byte BA update,
not a proven individual-bit writer. The actual internal 0B92 implementation
is unavailable. In particular, R0 preservation cannot be established from
the visible caller. No cold/hot, transmission, full-load or other physical
mode names can yet be assigned to BA bits 1..4.

RAM BA here means the upper indirect internal-RAM address accessed with @R0.
Direct address BA and bit address BA are different address spaces.

## Visible external sequence

| CODE address | Operation | Established fact |
|---|---|---|
| 6439 | LCALL 75E7 | One visible caller of the candidate update routine |
| 76F2 | LCALL 75E7 | Another visible caller; then DPTR=4290 and RET |
| 75EA..75EF | DPTR=4431; A=24; MOVC | Reads file 4455, original byte 0C |
| 75F0..75F9 | R3=A; DPTR=9F48; direct06=6; R2=0; LCALL 0AF2 | Prepares lookup arguments; internal lookup semantics unknown |
| 75FC..7608 | Conditional DPTR rollback | If returned R2 is zero, DPTR unchanged; otherwise DPTR-=6 modulo 65536 |
| 760A..760E | R5=FF; R0=BA; LCALL 0B92 | Candidate data-return boundary |
| 7611 | MOV @R0,A | Writes returned A to returned R0, not necessarily BA without helper contract |
| 7612..7616 | R4=1; R5=2; LCALL 7683 | Uses returned R6 in an external status helper |
| 7619..761F | INC R0; R5=1; LCALL 0B92; MOV @R0,A | A subsequent indirect write, also conditional on helper register effects |

CODE7683..7691 ORs R4 into XDATA[P2:C8] if R6=0, or R5 if R6=1;
other R6 values leave that byte unchanged in this helper. This does not
establish physical fault meanings. R0 is not written by this visible helper.
The earlier internal call may affect P2 or other state; no complete execution
trace of 75E7 is claimed.

The calibration/configuration read at file4455 and the CODE9F48 lookup pointer
are evidence of a lookup path, not proof of a particular configuration mode
or table-record format. No editable constants were added for this path.
CODE9F48 maps to file1F48, outside the plugin's calibration edit window.

## Inventory scope

The accompanying JSON inventories all literal byte patterns for MOV R0,#BA
and MOV R1,#BA in the entire 32 KiB external image, using the correct mapping
of file0000..1FFF to CODE8000..9FFF. There are 25 candidates, all R0.
These are byte-pattern candidates, not an instruction-boundary or reachability
proof. A computed address, R0 increment, generic memory loop or internal-ROM
writer could escape this inventory.

Four candidates occur in the upper external CODE region: 86B6, 8E09, 8FA5,
8FD6. The sequence at 86B6 also calls internal0B92, but returns without an
immediate visible indirect store. The other three visible sequences read BA
and consume bits4/5. They do not supply the missing physical interpretation.

## Validation and limits

`test_sw914_ba_origin.py` executes the actual external rollback opcodes for
all 65536 DPTR values with zero/nonzero R2 representatives: 131072 cases.
It checks the exact call/store bytes at760A..7611 and demonstrates the
store boundary for every returned R0/A pair: 65536 cases. The latter is a
boundary model, not execution of the unavailable internal function.

The v4 build also compares every table, constant and checksum definition to
v3 after removing descriptions. Only 16 table descriptions change. Original
BINs, DLL bytes, map addresses, axes, units and cell conversions are unchanged.
This release does not add physical conversions or claim hardware validation.

The next evidence needed for the source path is the actual implementation of
internal0AF2 and0B92, or a hardware trace that establishes their inputs,
outputs and register preservation. Other external map consumers can still
be analysed independently while this boundary remains unresolved.
