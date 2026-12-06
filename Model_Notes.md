# Models and translation method

**CLIP ViT-L/14** indexes 936 museum image records into normalized 768-dimensional vectors. The larger backbone replaces the earlier ViT-B/32. Existing text input, common Chinese aliases and explicit source/tag filters remain. Arbitrary English phrases are supported; preset phrases are shortcuts. Scores are cosine affinities. Eight zero-shot visual categories support filtering, with no claim of labelled ground truth.

**YOLO26n-pose** reuses the local workshop checkpoint. Each capture supplies 3–24 sampled frames; a normal six-second capture supplies about 20. In each frame the most reliable/largest detected person is chosen. Both shoulders and at least one wrist must pass confidence 0.35; at least three valid poses are needed. Wrist geometry is normalized by shoulder width, and velocity is measured relative to shoulder centre, reducing camera-distance and whole-body translation effects. One person should perform at a time.

The mapping is authored and inspectable in `Engine.motion`, not a trained emotion detector. Conditions are applied in this order:

| Observed cue | Artistic reading |
|---|---|
| Median wrist spread >2.3 shoulder widths and raised wrists >−0.5 | Release / expanding |
| Median wrist distance from shoulders <1.25 and spread <1.5 | Tenderness / protective |
| Median wrist vertical asymmetry >1 shoulder width | Longing / reaching |
| Median normalized wrist speed >1.3 per second | Tension / restless |
| Otherwise | Stillness / contained |

The corresponding descriptive text is embedded with CLIP. Up to three representative detected-person crops are also embedded and averaged. Ranking is **0.8 description cosine + 0.2 crop cosine**. The optional writing-panel phrase extends the description. The pose model detects geometry; the authored vocabulary proposes affective associations. Neither measures a participant's actual emotions. Background inside a person bounding box and clothing may still influence CLIP.

**SAM base** follows the workshop checkpoint choice and generates reusable image regions. Canny contours retain full-frame dimensions. Area/overlap checks reduce tiny and duplicate regions. Border regions are excluded from the default composition but can be selected. Masks need artistic review.

**Blender through official MCP** converts image x into world x and inverted image y into height. Horizontal thirds choose depth bands; similarity influences fragment depth offset. Selected RGBA regions become textured surfaces, and contours become 3D curves. Distance changes depth, Trace weight changes curve bevel, Drift changes fragment displacement. This spatial collage is interactive, with explicit design rules rather than inferred 3D anatomy.

Checkpoint sizes, SHA-256 values and source revision are in `local_interface/models/model_manifest.json`. The public code repository includes the model configuration and checksum manifest. Place each checkpoint at the relative path in that manifest. CLIP is available from the OpenAI model repository at the recorded revision. The segmentation and pose checkpoints are identified above. Model choice balances quality and local responsiveness; no claim is made that these are universally the best models. Raw movement is not archived, and the reference PDF is not indexed for retrieval.
