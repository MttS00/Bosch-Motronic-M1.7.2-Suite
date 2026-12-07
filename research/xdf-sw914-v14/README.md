# SW914 test XDF v14

[Download the definition](M43B16_276_SW914_TEST_v14.xdf). This revision extends [v13 scale research](../xdf-sw914-v13/README.md) for Bosch 0261203276, software 1267357914.

Curves 4D68 and 4D96 read indirect RAM 9D. At 6962 the firmware selects RAM31 as a countdown, RAM9D as the counter and FF as its limit. Helper 0643 increments RAM9D when enabled and the countdown reaches zero, then reloads the countdown. The two axes show counter values 6/12/16/18 and 4/12/16/18 respectively. The elapsed time per count needs independent measurement.

Validation covered the original code bytes, decoded axis labels and XDF structure. TunerPro and vehicle tests are pending.
