# TRACEABILITY

An interactive artwork by **Yangyalan Fan**. Words or gestures retrieve related works from the V&A, Tate and The Met. The website layers their contours into a print and a three-dimensional field with a waymarked spiral passage.

## Coursework

- [Jupyter Notebook](TRACEABILITY_Coding_Works.ipynb) — workflow and source listings.
- [Website source](local_interface/) — interface, Python backend and Blender integration.
- [V&A collection scripts](data_collection/) — generate the initial sample and expand it to 10,000 records.
- [OneDrive dataset](https://liveuclac-my.sharepoint.com/:f:/g/personal/ucbvyf7_ucl_ac_uk/IgB28zBx91EITYcmIeW4k8F5AQ9rczEuLs7D3G1JEVyMm1Q?e=H2v17W) — catalogue records, images, embeddings and derived analysis.

## Run locally

1. Place the contents of the OneDrive dataset folder in `local_interface/data/`. Restore the model checkpoints to the paths listed in the [model manifest](local_interface/models/model_manifest.json).
2. On macOS, install Python 3.12 and run [Setup_Environment.command](Setup_Environment.command), followed by [Start_TRACEABILITY.command](Start_TRACEABILITY.command).
3. Install Blender to generate the 3D model. Use the bundled Blender MCP add-on for live viewport controls.

Artwork provenance is recorded in the dataset metadata. Gesture labels are authored artistic associations. Camera frames are processed locally.
