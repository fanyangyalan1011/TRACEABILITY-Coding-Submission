# TRACEABILITY · 2.0 process

This draft runs the original TRACEABILITY website with updated Print Workbench and Spatial Memory steps. The landing page, written and recorded inputs, catalogue search, and fragment tools keep the original workflow.

## Run on your computer

Set up the original project's Python environment and restore the coursework dataset and model checkpoints as described in the [submission README](../../README.md). From the repository root, use that same Python environment:

```bash
python3 "TRACEABLITY_2.0/2.0过程/serve.py"
```

Open [TRACEABILITY on localhost](http://127.0.0.1:8901/). If your restored data and environment belong to a separate copy of the original submission, add `--original-interface /path/to/local_interface`. The launcher serves the draft page and scripts and reuses the original interface's catalogue and analysis endpoints.

## Follow a print into the tunnel

1. Use **Write something** or **Move something** to find museum works.
2. In **Print Workbench**, generate a print from your results. Generation immediately opens the full-page Spatial Memory view. Click a catalogue result first to use it as the lead artwork. The site fills the other places automatically, favouring distinct museums and object types, up to five readable images. Pale impressions stack beneath darker mirrored passes, with stronger accents from the first two works. A new print varies the positions and rotations of those impressions.
3. The new view displays the generated PNG at large scale. Select **Explore in 3D**. The browser reads the exact PNG available via **Download PNG**, extracts open ink centrelines, and layers them into a volume. Drag **Whole print** to see the stacked traces from outside. Reloading in the same tab restores the most recent completed print when local browser storage is available.
4. Select **Dive**, or focus the canvas and scroll or use the arrow keys. The camera follows an ordered chain of connected contour bands from the lower part of the lead artwork toward its upper structure. Furniture and figure images can have an extra turn along a supported horizontal contour. This is an image-contour interpretation. Visible anatomy or part labels are not required. Camera distance controls the brightness and thickness of the ink, including source contours placed along the passage. **Next fragment** guides you to an artwork used in the print. Select **Examine fragment** or press **E** nearby to see a real detail, its full image, and the museum catalogue link when available. The imagery retains the resolution of the coursework’s source files. **Record Tracing Memories** saves a short video on supported browsers.

**Gesture control** uses both arms. Face the camera with shoulders and hands visible. Extend both arms forward or sweep both arms apart, then return them to a relaxed position before the next stroke. The browser downloads the pinned [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) runtime and model when gesture control is first enabled.

**Room colour** samples the outer edges of the camera frame and blends the resulting colour into the background and quieter traces. The spatial camera uses no microphone and processes frames in the browser.

**Projection** fills the browser view. The controls at the bottom right open optional left- and right-wall views. Move each view to its projector display and go full screen in that window. The side views receive only the print-derived strokes, position and room palette from the main page. Physical room coverage requires suitable projectors and manual alignment.

Run the contour, navigation and gesture checks from the repository root:

```bash
node --test "TRACEABLITY_2.0/2.0过程/tests/dive.test.mjs"
```
