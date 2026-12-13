# Injector configuration for SW914

These settings apply to the M43B16 with Bosch Motronic M1.7.2 ECU **0 261 203 276**, firmware **1267357914 (SW914)** and the [TunerPro TEST v27 definition](../research/xdf-sw914-v27/README.md). The reference injectors are Lucas **D3762FA** (BMW **13 64 1 731 357**), listed at **180 cc/min at 3 bar**. Identify a replacement by the number stamped on it. The 318is badge covers both the M42B18 and the M44B19. [Reference injector flow](https://www.magneticlynx.com/carfor/tableifc.htm) · [Injector applications and cross-references](https://www.motormanfuelinjection.com/BMW_FUEL_INJECTORS.html)

## TunerPro settings

- **Flow scaling.** Set all eight `Initial injection packet multiplier, state 0–7` scalars at BIN offsets `0x4316–0x431D`. The conversion is `raw / 128` and the stock byte is `80` (1.0). Calculate the starting value from the stock flow divided by the replacement flow, measured at the same differential pressure with comparable test fluid, then round the raw value to the nearest integer. Controlled SW914 emulation showed that setting all eight multipliers scales the injection packet in the base, closed-throttle and direct-RPM branches.
- **Battery voltage compensation.** The curve is `4BAA - Battery voltage injection timing offset`, with four cells at `0x4BB0–0x4BB3`. The correction is additive and is applied after the minimum interval and optional doubling in the traced compare path. The displayed time assumes 2 µs per timer tick, and the battery voltage axis uses a candidate diagnostic conversion. The table stores 0.01 ms per raw count on that scale, up to 2.55 ms. [Timing and voltage scale verification](../research/xdf-sw914-v13/README.md)
- **BIN verification.** Start from the [original SW914 EPROM](../firmware/sw914/Original_SW914.bin), verify the changed bytes against the table below and recompute the [SW914 checksum](VALIDATION.md#checksum-derivation) after saving.

| Injector | Flow reference at 3 bar | All eight scalars | `4BAA` at 7.01 / 11.99 / 14.03 / 16.00 V | Status |
|---|---:|---|---|---|
| Lucas D3762FA, M43B16 reference | 180 cc/min | 1.000000 (`80`) | 2.50 / 0.85 / 0.53 / 0.45 ms (`FA 55 35 2D`) | Stock |
| Siemens 1427240, M52TUB20 | 208 cc/min | 0.867188 (`6F`) | 2.55 / 0.81 / 0.55 / 0.39 ms (`FF 51 37 27`) | Calculated candidate. Installation was deferred because it required mechanical changes. |
| Lucas D3761FA, early 318is M42B18 application | 234 cc/min | 0.765625 (`62`) | 2.50 / 0.85 / 0.53 / 0.45 ms (`FA 55 35 2D`) | Initial vehicle test completed with four injectors. |
| Bosch 0 280 150 501, M44B19 application | About 214 cc/min | 0.843750 (`6C`), flow-only estimate | Injector-specific curve unverified | Reference only. Fitment and calibration on the M43B16 are untested. |

### Siemens 1427240 (M52TUB20)

The starting multiplier uses `180 / 208`. The offset values approximate the donor MS42 curve, published for 3.5 bar, on the four existing SW914 breakpoints. The donor value at 7.01 V is about 2.73 ms and is clipped to the SW914 limit of 2.55 ms. At 8 V the resulting SW914 interpolation is about 2.20 ms, while the donor curve specifies 1.84 ms. This low-voltage interval needs particular attention during cranking. [Siemens flow data at 3 bar](https://www.injectorplanet.com/products/bmw-1427240) · [Donor offset curve](https://www.ms4x.net/wiki/Fuel_Injector_Deadtimes)

### Lucas D3761FA (318is M42B18)

The stamped Lucas code corresponds to BMW **13 64 1 739 242**. The multiplier uses `180 / 234`. The initial test retained the stock SW914 offset curve as a baseline because an injector-specific latency curve was unavailable. Starting from the original BIN, changing only the eight multiplier bytes gives checksum **`0xC5B2`**. The owner reported immediate starting and good drivability on both petrol and LPG. Cold-soak repeatability and measured mixture data were still pending at the time of the first report. [Lucas identification](https://www.injectorplanet.com/products/lucas-d3761fa-bmw-1739242) · [D3761FA flow test data](https://injector-rehab.com/knowledge-base/flow-rates/)

### Bosch 0 280 150 501 (M44B19)

The M44B19 application is catalogued with BMW **13 64 1 247 196**, an air-assisted Bosch injector. The flow estimate in the table comes from `180 / 214` and is specific to this Bosch part number. The tested Lucas D3761FA configuration above applies to the Lucas part number, even if the donor vehicle was described as a 318is. Confirm the air-assist interface and injector latency before using the Bosch configuration on an M43B16. [BMW part listing](https://shop.bmw.co.uk/product/genuine-fuel-injection-valve-injector) · [Bosch identification and flow data](https://bavarianwerke.com/product/bmw-e36-318is-318ti-compact-z3-m44-engine-genuine-bmw-parts-bosch-0280150501-bmw-13641247196/)
