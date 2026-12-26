# SW914 TEST v29

[Download the v29 XDF](M43B16_276_SW914_TEST_v29.xdf).

For Bosch 0261203276, software 1267357914, with a 32 KiB external EPROM. The owner reported successfully using this definition in TunerPro to configure replacement injectors on the M43B16. See the [injector configuration notes](../../docs/INJECTOR_CONFIGURATION.md) for the application details.

In **Engine Speed**, thresholds A (`0x42C3`) and B (`0x42FC`) display estimated first-gate RPM. Both scalars specify a TunerPro editor range of 0 to 7500 RPM. The stock word `0x0397` displays about 6209 RPM. The x15 period model estimates a first-gate transition between 6173 and 6250 RPM. Final inhibition also depends on downstream firmware conditions. See the [period and compare findings](../xdf-sw914-v12/PERIOD_AND_COMPARE.md).

Offline checks covered the definition structure and conversion. The TunerPro save and readback check at 7500 RPM (`0x02FA` in the model) and the physical high-speed threshold remain unverified.
