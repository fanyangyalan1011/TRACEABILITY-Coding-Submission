# Yangyalan Fan_Coding works

## TRACEABILITY

An interactive website by **Yangyalan Fan**. A typed expression or a gesture
retrieves related museum works. Their edges become a two-dimensional print and
a three-dimensional field of lines. A wide spiral through the field is marked
by orange arrows. The same generated scene can be explored on the website or
opened in Blender.

## Start here

- [TRACEABILITY Coding Works](TRACEABILITY_Coding_Works.ipynb) presents the
  workflow and the first-party source code in Jupyter.
- [Dataset guide](DATASET.md) explains the museum records and derived data.
- [Technical notes](Model_Notes.md) describe the models. [References](References.md)
  records the project's research sources.

## Run the website on macOS

1. Clone this repository. Download the TRACEABILITY dataset folder from the
   companion OneDrive submission and place its contents in `local_interface/data/`.
   See [Model notes](Model_Notes.md) for the local inference files.
2. Install Python 3.12. Run `Setup_Environment.command` to install the dependencies,
   then run `Start_TRACEABILITY.command`. The website opens at
   [http://127.0.0.1:8900/](http://127.0.0.1:8900/).
3. Install Blender in Applications to generate the 3D model. In Spatial Memory,
   click **Send to Blender**, then **View Memories** to follow the arrows in the
   browser, or **Download .blend** to edit the scene in Blender. Enable the bundled
   Blender MCP add-on for live viewport controls.
4. Click **Tracing Memories** to generate the 15-second video for the current print.

## Repository structure

| Location | Content |
| --- | --- |
| `TRACEABILITY_Coding_Works.ipynb` | Jupyter workflow and source listings |
| `local_interface/web/` | Website pages, styles and browser interactions |
| `local_interface/*.py` | Local server, retrieval, contour processing and Blender export |
| `local_interface/data/` | Destination for the companion OneDrive dataset |
| `local_interface/models/` | Local inference configuration and checkpoint manifest |
| `local_interface/integrations/` | Blender integration and upstream licensing |
| `local_interface/tests/` | Existing workflow checks |

The server binds to the local machine. Camera frames are processed locally.
