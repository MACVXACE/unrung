<a href="https://macvxace.github.io/unrung/"><img src="assets/banner.svg" alt="Unrung: 501,783,677 patterns on eight bells, counted exactly" width="100%"></a>

[![Live interactive atlas](https://img.shields.io/badge/live-interactive_atlas-E84E1B?style=flat-square&labelColor=141413)](https://macvxace.github.io/unrung/)
[![Exact count](https://img.shields.io/badge/exact_count-501%2C783%2C677-E84E1B?style=flat-square&labelColor=141413)](PROOF.md)
[![Tests](https://img.shields.io/badge/tests-63_passing-57534E?style=flat-square&labelColor=141413)](tests/)
[![MIT License](https://img.shields.io/badge/license-MIT-57534E?style=flat-square&labelColor=141413)](LICENSE)

**[Launch the live atlas](https://macvxace.github.io/unrung/)** · **[Take the blind test](https://macvxace.github.io/unrung/#challenge)** · **[Read the formal proof](PROOF.md)**

There are exactly 501,783,677 ways to ring one standard kind of pattern on eight bells. Since 1718, ringers have rung and named 7,941 of them. This project numbers every one, so you can pick any number and hear it.

English change-ringers do not play tunes. They ring permutations: each row sounds every bell once, and between rows a bell may move by at most one place. A repeating rule for doing this is called a *method*. The Central Council of Church Bell Ringers keeps a public library of the methods that have been rung and named. The library shows what people chose. This project works out what they could have chosen, and compares the two.

## Three findings

<img src="assets/findings-summary.svg" alt="13% of possible methods and 66% of named methods have more runs and fewer turns than the middle method. Named methods score 0.80 on rows ending 5678 and 0.44 on the other five roll-ups, where 0.5 means no difference." width="100%">

1. **One row ending does most of the work.** Ringers prize *roll-ups*, rows with endings such as 5678 or 4678. Named methods score 0.80 on rows ending 5678. On the other five roll-ups they score 0.44, *below* chance, and they are below 0.5 in every period once one 1983 peal is left out (with it, the 1980s reach 0.53). Part of that is design: among possible methods of the same design the other five score 0.56, slightly above chance, against 0.78 for 5678.
2. **Named methods beat a trade-off.** More runs tend to come with a more jagged line (correlation 0.35). Only 13% of all possible methods, exactly 63,645,656, have both more runs and fewer turns than the middle method. Among named methods 66% do. Most of the smoothness goes with standard design features: once those are matched the turns score is 0.51, or 0.47 (0.47 to 0.48) without the 1983 peal, so only a small difference is left.
3. **It is not simply computers.** From before 1970 to after, both music scores rose (runs by 0.10, roll-ups by 0.08, leaving out the 1983 peal), and the lines became slightly *less* smooth compared with the space (turns up by 0.03). But the 43 methods from 1718 to 1929 already score 0.80 on runs (0.72 to 0.86), about the same as methods of the 2000s.

These are statements about methods that were *rung and named*. They do not isolate human taste. Computers were in use for generating methods well before 1988, when a Central Council report called it "well-established", and the library does not record which methods were found that way.

## The numbers

A *score* is the chance that a named method has more of something than a possible one, with ties counted half. 0.5 would mean no difference. The possible methods are counted exactly, all of them; ranges are 99% intervals.

| Measure | Score | Without one 1983 peal | Same design only |
|---|---|---|---|
| Four-bell runs, such as 5678 | 0.79 (0.77 to 0.82) | 0.78 (0.77 to 0.79) | 0.81 (0.79 to 0.83) |
| Combination roll-ups, such as 4678 | 0.72 (0.71 to 0.75) | 0.71 (0.70 to 0.72) | 0.79 (0.78 to 0.81) |
| Turns in the blue line (fewer is smoother) | 0.25 (0.20 to 0.37) | 0.20 (0.20 to 0.21) | 0.51 (0.47 to 0.59) |

"Same design" means the same number of places, 78-place changes, lead-end change and right-place structure. Every figure is in [`data/results.json`](data/results.json).

## Why eight checks are enough

The space is 8-bell methods in which the treble dodges once in each position (32 changes per lead), with a palindromic lead, a Plain Bob lead head (lead-end change 12 or 18), no more than two consecutive blows in one place, and a *true* plain course: none of its 224 rows repeats.

Truth looks like a global question, because any row could clash with any other. It is not:

1. The 224 rows are the 14 elements of the dihedral group D7 applied to the 16 rows of the first half-lead. So the course is true exactly when those 16 rows lie in different D7 cosets.
2. D7 never moves the treble, so two rows can only clash if the treble is in the same place in both. In a half-lead the treble visits each place exactly twice, two changes apart.

That leaves eight local checks. A method can be built left to right remembering only the current row and the last change, so a dynamic program counts the whole space in seconds. The same tables turn a number into a method and back, give uniform random samples, and carry the scores, which gives their exact distribution.

Richard Smith published 541,822,598 in 2015 under the looser rule used by his `methsearch`. The same code gives exactly his number under his rule. His 13-day run *listed* every method; this code counts and numbers them without listing, so the times are not a speed comparison. [PROOF.md](PROOF.md) has the proof, the recursion and the exact difference between the two rules.

## Reproduce

```
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt

python -m pytest -q                # run the tests
python scripts/build_site.py       # rebuild the page in docs/
```

To recompute every number from the source, run `python src/build_results.py` first (about a minute and a half). It downloads the library. The numbers here come from the collection dated 2026-12-22 (checksum in `data/raw/PROVENANCE.json`). If your download differs, the script warns you, named-method numbers may shift, and tests tied to that collection are skipped or may fail. The counts of possible methods will not change. Tests that need the library are skipped until you have downloaded it; the JavaScript tests need Node.

To view the page locally: `python3 -m http.server -d docs 8000`.

## Repository map

| Path | What it is |
|---|---|
| `src/unrung/core.py` | the counting program, numbering, sampling and exact score distributions |
| `src/unrung/brute.py` | an independent brute force on six bells |
| `src/build_results.py` | recomputes `data/results.json` and the map data |
| `data/` | results, map and listening-test data, the 1868 source and history quotes |
| `site/` | the page source: plain HTML, CSS and JavaScript, no libraries |
| `scripts/` | `build_site.py` assembles `docs/`; `make_assets.py` draws the pictures above |
| `docs/` | the built page that GitHub Pages serves |
| `tests/` | mathematical, data and page tests |
| `PROOF.md` | the theorem, the recursion and the two rules |

## How it was checked

- On six bells, a brute force that shares no code with the main program rings every candidate in full. Both give 15,091 regular methods, 2,338 under Smith's rule and 1,567 with a true plain course.
- On eight bells, a forward and a backward dynamic program agree on the total. They share the same group and change tables, so the stronger evidence is the match with Smith's published number.
- For all 7,941 named methods, the lead head we compute matches the one in the library.
- 300 random methods are rung out literally and checked row by row, including all three scores.
- The exact distributions agree with a random draw of 300,000 methods, and on six bells with a full listing.
- The eight-check theorem is tested on random methods, both true and false.
- The browser engine and the Python code agree on 200 sampled methods.

## Limits

- **One family only.** Asymmetric methods, irregular lead heads, longer leads and other numbers of bells are outside the count. Of the 8,506 named eight-bell treble-dodging methods, 7,941 are in scope; `data/results.json` lists why each of the others is not.
- **"True" means the plain course is true.** It says nothing about whether a good longer composition exists.
- **Named methods are not independent.** 496 of them were first rung in a single peal in Cambridge in 1983. Intervals therefore resample whole dates, and results are also reported without that peal.
- **Three measures are not all of music.** Two more were tried and set aside: entropy of the place notation, which mostly follows the number of places, and named rows such as Queens and Tittums, which are too rare in a plain course.
- **Simplicity is not a discovery.** Fewer places, few 78s and right-place structure are textbook design rules, shown as a sanity check.
- **The map's layout follows the numbering.** Named methods fall in only 473 of 4,096 equal slices of it, where an even scatter would reach 3,506.8 on average, but another numbering would draw different clusters. Its trade-off layer is estimated from the random draw.
- **Early periods have few methods.** Everything up to 1929 is pooled into one group of 43, and the 1940s have 34.

## Sources and licence

- Method names, notation and dates: [Central Council of Church Bell Ringers methods collection](https://methods.cccbr.org.uk/), copyright the Central Council. Aggregate corpus statistics derived from the CCCBR Methods Library; individual modern method names and dates are omitted pending library reuse permission. `build_site.py --mode full` makes a private build with names from your own download; do not publish it.
- Oxford Treble Bob, Kent Treble Bob, Cambridge Surprise, Superlative Surprise and London Surprise: read from the printed first leads in Henry Hubbard, [*Elements of Campanalogia*](https://archive.org/details/elementsofcampan00hubbiala), 3rd edition, 1868 (public domain).
- Definition of combination roll-ups: [John Harrison's ringing glossary](https://jaharrison.me.uk/Ringing/Glossary/C.html).
- Computer history: Central Council reports for [1973](http://www.methods.org.uk/archive/ccmr1973.htm) and [1988](http://www.methods.org.uk/archive/ccmr1988.htm).
- Richard Smith, [ringing-theory list, 30 April 2015](https://lists.ringingworld.co.uk/pipermail/ringing-theory/2015-April/025421.html), and the `methsearch` manual. Roger Bailey, [Well-Formed Surprise Major collection](https://www.ringing.info/all-surprise-major/): 131,788 methods under tighter rules.
- A web search by the Claude agents found no earlier count under the plain-course-true rule, no numbering of this space and no comparison of named methods with a uniform draw. That does not prove none exists.

The code and text in this repository are under the [MIT License](LICENSE). It does not cover the Central Council's library, which is not included here, or the quoted sources. The fonts in `site/fonts/` are Inter Tight and IBM Plex, under the SIL Open Font License.

## AI assistance

This project was built with heavy AI assistance. Claude (Anthropic) proposed the topic, derived the counting method and the proof, chose and ran the statistics, researched the history, transcribed the 1868 methods from a scan, and wrote the code, tests, page, pictures and this text. I gave the brief and the requirements, set the visual direction, and chose which of the findings the page leads with. Separate Claude agents reviewed the work and re-derived the main count with independent code.
