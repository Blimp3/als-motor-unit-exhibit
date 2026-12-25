# Model numbers

Made by `python data/build.py models`. Do not edit: change the table in the model file.

**verified** = we opened the source and read the number. **abstract-only** = read in the abstract. **derived** = worked out from an abstract-only number, as described. **assumption** = our choice, no source.

## conduction

| Name | Value | Unit | What | Source | Status |
| --- | --- | --- | --- | --- | --- |
| fibreDiameter | 10.0 | um | outside width, myelin included | https://github.com/ModelDBRepository/3810 | verified |
| axonDiameter | 6.9 | um | axon width between the nodes | https://github.com/ModelDBRepository/3810 | verified |
| nodeDiameter | 3.3 | um | axon width at the node and right beside it | https://github.com/ModelDBRepository/3810 | verified |
| nodeSpacing | 1150.0 | um | node to node | https://github.com/ModelDBRepository/3810 | verified |
| nodeLength | 1.0 | um | bare gap | https://github.com/ModelDBRepository/3810 | verified |
| paranodeLength | 3.0 | um | where the myelin is anchored | https://github.com/ModelDBRepository/3810 | verified |
| juxtaparanodeLength | 46.0 | um | next stretch under the myelin | https://github.com/ModelDBRepository/3810 | verified |
| lamellae | 120 | count | myelin wraps | https://github.com/ModelDBRepository/3810 | verified |
| gapParanode | 0.002 | um | wet layer under the myelin at the anchor | https://github.com/ModelDBRepository/3810 | verified |
| gapInternode | 0.004 | um | wet layer under the rest of the myelin | https://github.com/ModelDBRepository/3810 | verified |
| resistivity | 70.0 | ohm cm | axon fluid and wet layer | https://github.com/ModelDBRepository/3810 | verified |
| membraneCapacitance | 2.0 | uF/cm2 | axon membrane | https://github.com/ModelDBRepository/3810 | verified |
| myelinCapacitance | 0.1 | uF/cm2 | one myelin membrane, two per wrap | https://github.com/ModelDBRepository/3810 | verified |
| myelinConductance | 0.001 | S/cm2 | one myelin membrane, two per wrap | https://github.com/ModelDBRepository/3810 | verified |
| leakParanode | 0.001 | S/cm2 | axon membrane at the anchor | https://github.com/ModelDBRepository/3810 | verified |
| leakInternode | 0.0001 | S/cm2 | axon membrane under the rest of the myelin | https://github.com/ModelDBRepository/3810 | verified |
| restingPotential | -80.0 | mV | also the leak reversal under the myelin | https://github.com/ModelDBRepository/3810 | verified |
| gNaFast | 3.0 | S/cm2 | fast sodium channels at the node | https://github.com/ModelDBRepository/3810 | verified |
| gNaPersistent | 0.01 | S/cm2 | persistent sodium channels at the node | https://github.com/ModelDBRepository/3810 | verified |
| gKSlow | 0.08 | S/cm2 | slow potassium channels at the node | https://github.com/ModelDBRepository/3810 | verified |
| gLeakNode | 0.007 | S/cm2 | leak at the node | https://github.com/ModelDBRepository/3810 | verified |
| eNa | 50.0 | mV | sodium reversal | https://github.com/ModelDBRepository/3810 | verified |
| eK | -90.0 | mV | potassium reversal | https://github.com/ModelDBRepository/3810 | verified |
| eLeakNode | -90.0 | mV | leak reversal at the node | https://github.com/ModelDBRepository/3810 | verified |
| temperature | 37.0 | C |  | https://github.com/ModelDBRepository/3810 | verified |
| mAlpha | 1.86, 21.4, 10.3 | 1/ms/mV, mV, mV | fast sodium opens | https://github.com/ModelDBRepository/3810 | verified |
| mBeta | 0.086, 25.7, 9.16 | 1/ms/mV, mV, mV | fast sodium closes | https://github.com/ModelDBRepository/3810 | verified |
| hAlpha | 0.062, 114.0, 11.0 | 1/ms/mV, mV, mV | fast sodium recovers | https://github.com/ModelDBRepository/3810 | verified |
| hBeta | 2.3, 31.8, 13.4 | 1/ms, mV, mV | fast sodium switches off | https://github.com/ModelDBRepository/3810 | verified |
| pAlpha | 0.01, 27.0, 10.2 | 1/ms/mV, mV, mV | persistent sodium opens | https://github.com/ModelDBRepository/3810 | verified |
| pBeta | 0.00025, 34.0, 10.0 | 1/ms/mV, mV, mV | persistent sodium closes | https://github.com/ModelDBRepository/3810 | verified |
| sAlpha | 0.3, 53.0, 5.0 | 1/ms, mV, mV | potassium opens (shift of 80 mV already added) | https://github.com/ModelDBRepository/3810 | verified |
| sBeta | 0.03, 90.0, 1.0 | 1/ms, mV, mV | potassium closes (shift of 80 mV already added) | https://github.com/ModelDBRepository/3810 | verified |
| q10 | 2.2, 2.9, 3.0 | per 10 C | m and p from 20 C, h from 20 C, s from 36 C | https://github.com/ModelDBRepository/3810 | verified |
| stimulus | 2.0, 0.1 | nA, ms | size and length of the kick | https://github.com/ModelDBRepository/3810 | verified |
| stimulusPlace | 0 | computed node | where the kick goes, at once. The source kicks node 10 of 21, after 1 ms | none | assumption |
| nodes | 21 | count | nodes in the healthy file, about 23 mm of axon | https://github.com/ModelDBRepository/3810 | verified |
| leadNodes | 3 | count | computed before the first node in the file: the kick distorts them | none | assumption |
| tailNodes | 4 | count | computed after the last node in the file: the sealed tip distorts them | none | assumption |
| lastNodeAfterDyingBack | 12 | node | where the broken axon ends, in the numbers of the file; chosen for the picture | none | assumption |
| dt | 0.0025 | ms | time step; half the step of the source file | none | assumption |
| span | 1.5 | ms | length of the run | none | assumption |

## junction

| Name | Value | Unit | What | Source | Status |
| --- | --- | --- | --- | --- | --- |
| packets | 25.0 | packets per pulse | human nerve ending; the source gives 20-30 | https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/ | verified |
| packetsLow | 20.0 | packets per pulse | low end of the same range, for the band | https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/ | verified |
| packetsHigh | 30.0 | packets per pulse | high end of the same range, for the band | https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/ | verified |
| endplatePeak | 40.2 | mV | rise caused by one pulse, healthy human fibres in a dish at about 19 C | https://pmc.ncbi.nlm.nih.gov/articles/PMC2646503/ | verified |
| needed | 13.5 | mV | rise needed to make the muscle fibre fire, same fibres | https://pmc.ncbi.nlm.nih.gov/articles/PMC2646503/ | verified |
| safetyLow | 2.0 | ratio | human safety factor in a review, for the band | https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/ | verified |
| rest | -85.4 | mV | resting voltage, same fibres | https://pmc.ncbi.nlm.nih.gov/articles/PMC2646503/ | verified |
| releaseSpread | 0.1 | ms | packets do not leave in one instant | none | assumption |
| clearing | 0.2 | ms | acetylcholine leaves the gap; sources say only that it is fast | none | assumption |
| channelOpen | 1.0 | ms | mean time a receptor stays open | none | assumption |
| membrane | 2.0 | ms | the muscle membrane follows with this delay | none | assumption |
| storeUsed | 0.1 | share | part of the ready packets that one pulse uses | none | assumption |
| storeRefill | 1.0 | s | time to refill the ready packets | none | assumption |
| trainRate | 3.0 | pulses per s | the clinical test rate; 42% of 626 people with ALS lost more than 10% of the response | https://pubmed.ncbi.nlm.nih.gov/38775303/ | abstract-only |
| trainLength | 10 | pulses | as drawn | none | assumption |
| failingRelease | 0.45 | share of healthy | the failing contact in the picture. Lower release in ALS is reported from biopsies of 10 people (pubmed 8105377, abstract only); this number is ours | none | assumption |
| span | 12.0 | ms | length of the run | none | assumption |
| dt | 0.01 | ms | time step | none | assumption |

## motor_unit

| Name | Value | Unit | What | Source | Status |
| --- | --- | --- | --- | --- | --- |
| kSlow | 0.032 | 1/month | loss of units; motor unit index fell 3.2% per month in 51 people with ALS | https://pubmed.ncbi.nlm.nih.gov/25935892/ | abstract-only |
| kMiddle | 0.05 | 1/month | loss of units; index fell 5.0% per month in still strong muscles of 49 people with ALS | https://pubmed.ncbi.nlm.nih.gov/28043769/ | abstract-only |
| kFast | 0.116 | 1/month | loss of units; ln 2 / 6, from units halving in 6 months early on, 123 people with ALS | https://pubmed.ncbi.nlm.nih.gov/1870632/ | derived |
| g | 2.0 | times | largest unit after rescue; full cover was reported for up to half of the neurons lost, 32 people | https://pmc.ncbi.nlm.nih.gov/articles/PMC493153/ | derived |
| gLow | 1.5 | times | for the band | none | assumption |
| gHigh | 3.0 | times | for the band; rats reach about 5 (pubmed 20519315, abstract only) | none | assumption |
| r | 2.0 | 1/month | speed of rescue; in rats most is done within about a month (pubmed 14556287, abstract only). No human time was found | none | assumption |
| rLow | 1.0 | 1/month | for the band | none | assumption |
| d | 1.0 | month | how long a silent fibre stays full size | none | assumption |
| s | 6.0 | months | speed of thinning; no human curve was found | none | assumption |
| a | 0.25 | share | size a silent fibre thins to; people keep such fibres for years (pubmed 28403681, abstract only), this size is ours | none | assumption |
| b | 3.0 | months | a rescued fibre grows back | none | assumption |
| unitsInMuscle | 100 | units | about 100 in a human hand muscle | https://pubmed.ncbi.nlm.nih.gov/8248295/ | abstract-only |
| span | 72.0 | months | length of the run | none | assumption |
| dt | 0.02 | months | time step | none | assumption |
