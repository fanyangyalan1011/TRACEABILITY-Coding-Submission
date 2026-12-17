# TRACEABILITY · 2.0 process

This draft runs the original TRACEABILITY website with updated Print Workbench and Spatial Memory steps. The landing page, written and recorded inputs, catalogue search, and fragment tools keep the original workflow.

[Jupyter Notebook for the 2.0 revision](TRACEABILITY_2_0_Process.ipynb) · [Original coding notebook](../../TRACEABILITY_Coding_Works.ipynb)

## Run on your computer

Set up the original project's Python environment and restore the coursework dataset and model checkpoints as described in the [submission README](../../README.md). From the repository root, use that same Python environment:

```bash
python3 "TRACEABLITY_2.0/2.0过程/serve.py"
```

Open [TRACEABILITY on localhost](http://127.0.0.1:8901/). If your restored data and environment belong to a separate copy of the original submission, add `--original-interface /path/to/local_interface`. The launcher serves the draft page and scripts and reuses the original interface's catalogue and analysis endpoints.

## Follow a print into the tunnel

1. Use **Write something** or **Body Movement** to find museum works. In Body Movement, open the camera and capture a movement of your own. After the three-second countdown, six seconds of movement are captured. Related artworks appear automatically. Video import and the numbered recording samples follow the same path.
2. In **Print Workbench**, generate a print from your results. Generation immediately opens the full-page Spatial Memory view. Click a catalogue result first to use it as the lead artwork. The site fills the other places automatically, favouring distinct museums and object types, up to five readable images. Pale impressions stack beneath darker mirrored passes, with stronger accents from the first two works. A new print varies the positions and rotations of those impressions.
3. The new view displays the generated PNG at large scale. Select **Explore in 3D** to open the edge-to-edge canvas. **Options** opens the side panel for movement, view, and room settings. The browser reads the exact PNG available via **Download PNG**, extracts open ink centrelines, and layers them into a volume. Drag **Whole print** to see the stacked traces from outside. Reloading in the same tab restores the most recent completed print when local browser storage is available.
4. Use **Body controls**, or open **Options → Movement** for the manual controls. You can also focus the canvas and scroll or use the arrow keys. The camera follows an ordered chain of connected contour bands from the lower part of the lead artwork toward its upper structure. Furniture and figure images can have an extra turn along a supported horizontal contour. This is an image-contour interpretation. Visible anatomy or part labels are not required. Camera distance controls the brightness and thickness of the ink, including source contours placed along the passage. **Next fragment** guides you to an artwork used in the print. Select **Examine fragment** or press **E** nearby to see a real detail, its full image, and the museum catalogue link when available. The imagery retains the resolution of the coursework’s source files. **Record Tracing Memories** saves a short video on supported browsers.

**Body controls** use the camera inside Spatial Memory. Face forward for the initial calibration. Reach or sweep with either hand to propel yourself along the print’s passage. Relax the arm between single-hand strokes. Two-arm sweeps and alternating swimming strokes also work. Turn your head or shoulders to pan and look up or down to tilt independently of movement. Face forward to stop panning. **Recentre view** returns to the path’s forward direction and recalibrates. This is a camera-controlled browser view.

**Room colour** still samples colour near the frame edges. **Scan room** captures a local camera view and compares it with the current artwork fragment. It first looks for the same class (for example a person for a figurative sculpture or a chair for a chair). When it cannot find one, it can suggest a patch with a similar arrangement of edges, such as a shape in a picture. The framed region is a two-dimensional camera-view suggestion. **Clear scan** removes that frame and its match. If object detection cannot load, contour matching remains available.

The dive camera uses [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web). **Scan room** loads the [MediaPipe Object Detector](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector?tab=Web). The browser downloads model assets on first use. Live controls and room matching process video in the browser without a microphone. Movement capture uses the original local TRACEABILITY server to find artworks. Room scan frames are discarded when the scan is cleared or you leave the exploration view.

**Projection** fills the browser view. The controls at the bottom right open optional left- and right-wall views. Move each view to its projector display and go full screen in that window. The side views receive only the print-derived strokes, position and room palette from the main page. Physical room coverage requires suitable projectors and manual alignment.

Run the contour, navigation and gesture checks from the repository root:

```bash
node --test "TRACEABLITY_2.0/2.0过程/tests/dive.test.mjs"
```
