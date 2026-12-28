"""The seconds of the film worth looking at before a full render: the start, middle and turning points of every scene. Prints them for hyperframes snapshot --at."""
import json
C = json.load(open("film/clock.json", encoding="utf8")); S = C["say"]; t1 = lambda x: C["take1"]["at"] + x - C["take1"]["from"]; t2 = lambda x: C["take2"]["at"] + x - C["take2"]["from"]
T = [0, 1.6, 4.5, 5.97, 7.4, 10.9, 15.5, S["n1"]["at"] + 1.2, S["n1"]["at"] + 4.2, S["n2"]["at"] + 1.6, S["n2"]["at"] + 2.5, S["n2"]["end"] - .3, C["swing"] + .55, C["swing"] + 1.15, C["sign2"] + 1, S["n3"]["end"] + .3, S["n3b"]["end"] - .1,
     C["s3"] + .35, t1(17), t1(19), t1(21.5), t1(23.5), t1(25.4), t1(28), t1(31), C["s4"] + 1, S["n4"]["at"] + 4.5, S["n4"]["end"] - .3, S["n5"]["at"] + .8, S["n5"]["at"] + 3, S["n5"]["end"] - 2.2, S["n5"]["end"] - .3,
     S["n6"]["at"] + 1.4, S["n6"]["end"] - .3, S["n6b"]["at"] + 2, S["n6b"]["end"] - .4, C["s5"] + 1.6, S["n7"]["at"] + 1.95, S["n7"]["at"] + 2.25, S["n7"]["end"], S["n8"]["at"] + 2.6, S["n8"]["at"] + 6.6, S["n8"]["at"] + 7.6, S["n8"]["end"] - .2,
     C["s6"] + 1, C["s6"] + 4, C["s7"] - .5, C["s7"] + 1.2, t2(47.5), t2(52.5), C["s8"] - .2, C["s8"] + .05, C["s8"] + .25, S["n10"]["at"] + .9, S["n10"]["at"] + 2.2, S["n10"]["at"] + 4, S["n10"]["end"] - .2, S["n11"]["at"] + .4, S["n11"]["at"] + 1, C["end"] - 1.5]
print(",".join(f"{t:.2f}" for t in T))
