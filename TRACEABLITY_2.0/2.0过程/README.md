# Spatial Memory · TRACEABILITY 2.0

This draft turns a museum line print into a tunnel visitors can move through in a browser. It lives in `TRACEABLITY_2.0/2.0过程`.

## Open the draft

From the repository root, run:

```bash
python3 "TRACEABLITY_2.0/2.0过程/serve.py"
```

Open [the local draft](http://127.0.0.1:8901/). **Open PNG** accepts a print downloaded from the original Traceability website. **Trace images** makes a new print from two to six museum images on your computer. Both routes build the tunnel as soon as the PNG is ready.

To search the original V&A, Tate and Met catalogue from inside the draft, restore the coursework data and CLIP checkpoint as described in the [submission README](../../README.md). Use the Python environment set up for the original submission:

```bash
python3 "TRACEABLITY_2.0/2.0过程/serve.py" --catalogue
```

Open [the draft with catalogue search](http://127.0.0.1:8901/dive/). The original interface is also available at the server root. Enter a word, a movement or a feeling as the search text, then choose two to six works. The first two selected results in catalogue order receive the strongest ink. Each print lists the source titles, collection names, and available catalogue links. **Save PNG** saves the raster that drove the tunnel. Blender is optional for the original coursework workflow.

## Dive and project

- Select **Dive**, scroll, or hold the up arrow to move into the tunnel. Drag to look. **Surface** or the down arrow moves backwards.
- Select **Gesture control**, allow the camera, and stand with both shoulders and wrists visible. Reach both arms forward, or sweep them out as if swimming. Relax your arms between strokes so the next movement can propel you.
- Select **Room colour** to tint the atmospheric light and quiet traces from the median colour near the camera frame’s edges. Aim the visible edges towards the walls or furnishings.
- Select **Projection** once a print is ready. Move the pointer to the bottom-right corner to open optional **Left wall** and **Right wall** views. Move each window onto its projector display and use that window’s **Fullscreen** control. The windows share the depth, steering, and room palette in the same browser session. The source and camera controls belong to the main window. Physical coverage depends on projector placement and manual alignment.

The camera uses no microphone. The draft processes frames in the browser and sends only the scene coordinates, palette, and print-derived strokes to its local projection windows. Gesture tracking downloads a pinned [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) runtime and model the first time it is activated in a page. Manual controls and room-colour sampling work without that model.

## How the lines move from print to space

Artwork edges are sampled across the image, thinned, and traced as open strokes. Junctions interrupt a stroke, and long outlines get small gaps along their existing direction. A spatial budget spreads detail across the print. The browser reads the finished PNG, recovers the ink centrelines, and places them at successive depths on the tunnel walls. Each layer retains the lines’ positions relative to one another within that part of the print. The stronger colours come from the source artwork accents, with a colour assigned when a source is monochrome. Distant, subdued lines pick up the room palette. Depth bands recycle as the viewer advances.

Run the contour, navigation, and gesture regression checks with:

```bash
node --test "TRACEABLITY_2.0/2.0过程/tests/dive.test.mjs"
```
