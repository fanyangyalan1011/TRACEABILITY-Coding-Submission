# TRACEABILITY dataset

The site uses museum material from the V&A, Tate and The Met. Catalogue
identifiers and collection links are carried into the application and into
Blender objects so the generated lines can be traced back to their sources.

| Location under `local_interface/data/` | Content |
| --- | --- |
| `images/` | Local artwork images available to the site |
| `sources/` | Original catalogue metadata and workshop-derived pose records |
| `vam-world-collection.csv` | Expanded V&A catalogue |
| `manifest.json`, `inventory.json` | Catalogue manifest and inventory |
| `image_embeddings.npy`, `embedding_ids.json`, `vam_clip/` | Derived image feature vectors and lookup indexes |
| `analysis/` | Saved artwork segmentation and contour analysis |

The local image directory is a cache as well as source material. Some expanded
V&A catalogue entries retrieve their images from the collection service on
first use. Runtime interaction logs are excluded from the submitted package.
