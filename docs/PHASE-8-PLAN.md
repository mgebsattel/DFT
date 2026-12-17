# Phase 8 plan – where your darts land (heat map and distance to target)

Status: built on 2026-12-17, including zoom-to-tap and your own aim in X01 (see ARCHITECTURE §23). Original proposal (2026-12-16): The dartboard input already records each tap's position in board mm
(`at: {x, y}` on dart events, origin at the bull, y up). Phase 6 uses those positions only for the overall
scatter fit (`fitScatter`), and the insights page shows one average offset. This phase makes the positions
visible and measurable.

## What exists and what's missing

| | Today |
|---|---|
| Positions recorded | Checkout drill, set-up drill and X01 (Board input) |
| Positions dropped | Around the Clock and Cricket: the screens pass only the segment, not `at` |
| No single darts | Bob's 27 records hits per round (0–3), not individual darts |
| Aim known | Checkout and set-up drills (the plan), X01 with hints on (the hint), worked out again when sessions are replayed |
| Aim unknown | Cricket (you choose), X01 without hints, big singles (where in the single you aimed) |
| Tap precision | On a phone the double and treble rings are about 7 px wide: too thin for an exact finger tap |

## Steps

1. **Data you can trust**
   - Store the aim on each dart event when it's thrown (`aim: 'T20'`). Then the analysis doesn't depend on
     working it out again, and it stays right if strategy settings change later.
   - Optional: a long press on the board sets a different aim ("I went for D8, not D16").
   - Keep positions in Around the Clock and Cricket. In Around the Clock the target is the aim. Bob's 27 gets
     an optional per-dart board input, where the aim is the round's double.
   - **Zoom-to-tap**: the first tap shows a magnified part of the board, the second tap sets the exact point.
     This can be switched off ("quick" = one tap, less precise).

2. **Position analysis** (pure functions in `packages/modes/src/analysis/positions.ts`, tested on their own)
   - Per dart: the offset from the aim point in mm, split three ways:
     - **left/right and up/down** (board frame), to spot a steady bias;
     - **towards/away from the bull** (radial), which decides treble or single, double or outside;
     - **along the ring** (tangential), which decides a neighbouring number.
   - Per group (target, session, dart 1/2/3 of a visit, week):
     - mean distance to the aim and median;
     - % within 10 / 20 mm;
     - **CEP**: the circle that holds half your darts;
     - **bias** (average offset, i.e. accuracy) separate from **grouping** (spread around your own average,
       i.e. precision). That says whether to move the aim point or work on the throw.
   - Comparison with your level: the distance a player with your scatter would reach, via the throw model.
   - Heat-map data: a kernel density estimate on a grid (bandwidth about 6 mm), normalised.

3. **Heat map after a game** (`components/HeatMap.tsx`; the board SVG with a canvas layer)
   - On every summary screen (drills, X01, training games): "Your darts" with
     - dots or heat, switchable;
     - a filter: all darts / per target (T20, D16, …) / dart 1, 2, 3 of the visit;
     - the **relative to aim** view: every dart drawn around one common aim point, with your scatter ellipse
       (1σ / 2σ) and the bias arrow. This is the clearest picture of how you miss.
   - The same views in Insights, across sessions with a time range, plus "this week against the last 4 weeks".

4. **Distance analysis on screen**
   - Per target: a table of mean distance, CEP, % within 20 mm, bias direction, and whether misses are
     mostly "ring" (radial) or "neighbour" (tangential).
   - Distance trend per week.
   - Suggestions, e.g. "On T19 you drift 6 mm left: aim slightly right", "Your grouping is fine, your
     average is 5 mm low: work on the release", "D16: most misses go outside the board, aim a bit
     inside the ring".

5. **Specs and checks** (phase 8 roadmap specs first, as usual)
   - Unit tests: offset maths (radial/tangential at several angles), CEP and percentages on synthetic data
     with a known spread, KDE integrating to 1, bias against grouping.
   - UI tests: summary shows the heat map, the target filter works, zoom-to-tap stores the second point.
   - Browser: at phone size with real taps; speed of the heat layer with 1,000+ darts.

## Questions to decide before starting

1. Zoom-to-tap: is one extra tap per dart fine, or should quick single taps stay the default?
2. Should you be able to correct the aim (long press), or is the plan/hint as aim enough?
3. Heat maps per session only, or also across sessions in Insights straight away?
4. Bob's 27 with per-dart board input: worth it, or leave Bob's 27 as hit counts?
