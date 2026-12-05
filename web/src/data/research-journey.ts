export const generator = "https://github.com/naman777/counterfactual-mri-generation";

const historical = "b5a30ff6dfe2fb6444fbfc206f10886df4f50161";
const research = "3e961527d34e41e9d7e96f7ba32a81db72869c4d";
const modelArchive = "f72a94c78b2ba298ccd6565d1d5cebeee7589b55";
const publishedEvidence = "5841c3eb4b675f3532171ae7b0421e1eaea36c11";
const appRevision = "dc50f4e7dde43b2515fa7ef43aa5805b5fc67000";

export type Source = { label: string; href: string };

function file(label: string, path: string, revision = research): Source {
  return { label, href: `${generator}/blob/${revision}/${path}` };
}

function report(label: string, path: string, revision = research) {
  return file(label, `reports/${path}`, revision);
}

function archive(label: string, path: string): Source {
  return { label, href: `${generator}/tree/${modelArchive}/checkpoints/${path}` };
}

function appFile(label: string, path: string): Source {
  return { label, href: `https://github.com/naman777/mri-one/blob/${appRevision}/${path}` };
}

type Milestone = { version: string; title: string; outcome: string; sources: Source[] };
type Chapter = {
  id: string;
  stop: string;
  date: string;
  title: string;
  body: string;
  decision: string;
  sources: Source[];
  milestones: Milestone[];
};

export const chapters: Chapter[] = [
  {
    id: "build", stop: "Build", date: "April 2026",
    title: "Make the first edit possible",
    body: "We started with Duke breast MRI. We read the scanner metadata, isolated axial T1 series, normalised the slices and split them by patient. Then we trained a small scanner predictor and a conditional diffusion U-Net.",
    decision: "Start from an acquired slice. Add noise partway, then denoise toward the requested scanner setting while keeping echo time fixed.",
    sources: [file("DICOM preprocessing", "src/data/preprocess.py", historical), file("Counterfactual editor", "src/inference/counterfactual_editor.py", historical)],
    milestones: [
      { version: "Phases 1–4", title: "Data and split checks", outcome: "Checked for patient overlap and missing slices before training.", sources: [report("Split sanity report", "preprocessing/ax_t1_128/split_sanity_report.json", historical), file("Early phase report", "progress-reports/phase-1-to-4-report.md", historical)] },
      { version: "Phases 5–7", title: "Predictor and simple baselines", outcome: "Built a scanner classifier and conventional image transformations to compare against diffusion.", sources: [file("Predictor weights", "checkpoints/predictor/ax_t1_128/best.pt", historical), file("Training code", "src/training/train_predictor.py", historical)] },
      { version: "Phase 8", title: "Conditional denoiser", outcome: "Trained the original diffusion model and archived debug and visually selected snapshots as well.", sources: [file("Epoch-10 weights", "checkpoints/diffusion/ax_t1_128/latest.pt", historical), file("U-Net code", "src/models/diffusion_unet.py", historical), archive("Debug checkpoints", "diffusion/ax_t1_128_debug"), archive("Visually selected snapshot", "diffusion/ax_t1_128_selected")] },
    ],
  },
  {
    id: "measure", stop: "Measure", date: "May–June 2026",
    title: "Make the edit inspectable",
    body: "We put the acquired slice beside its synthetic edit and made maps of pixel change and local structural similarity. Phase 12 compared field-strength and manufacturer edits with conventional transformations and swept noise and guidance settings.",
    decision: "The original predictor gave us a reproducible score. We used the maps and baselines to see how that score moved alongside changes to the image.",
    sources: [report("Field-strength results", "phase12/field_strength/field_strength_summary.json", historical), report("Patient-bootstrap intervals", "v2_quickwins/bootstrap/bootstrap_ci.csv", publishedEvidence), file("Explainability code", "src/explainability/engine.py", historical)],
    milestones: [
      { version: "Phases 9–10", title: "First edits and explanation panels", outcome: "Built reconstruction checks, change maps, local SSIM and intensity histograms.", sources: [file("Edit report", "progress-reports/phase-9-report.md", historical), file("Explainability report", "progress-reports/phase-10-report.md", historical)] },
      { version: "Phase 12", title: "Baselines and sensitivity", outcome: "Measured field-strength edits alongside histogram matching, Gaussian noise, contrast and identity controls.", sources: [report("Baseline records", "phase12/baselines/baseline_results.csv", historical), file("Ablation runner", "scripts/run_phase12_ablation.py", historical), appFile("Revised sweep results", "web/src/data/strength-sweep.json")] },
    ],
  },
  {
    id: "audit", stop: "Challenge", date: "October 2026",
    title: "The judges disagreed",
    body: "Increasing guidance made the original predictor call more images the requested field strength. A separately trained ResNet-18 rarely agreed. A later held-out orientation-robust panel also showed a gap, and orientation checks exposed a shortcut in manufacturer recognition.",
    decision: "Every later comparison had to name its reader, include controls and account for slices from the same patient.",
    sources: [report("Independent regrade", "v2_quickwins/regrade/regrade_summary.csv", publishedEvidence), report("Regrade intervals", "v2_quickwins/bootstrap/bootstrap_ci.csv", publishedEvidence), file("Judge training code", "scripts/v2_quickwins/modal_train_judge.py")],
    milestones: [
      { version: "v2–v3", title: "Independent readers and stronger edits", outcome: "A second reader changed the interpretation of the strongest field-strength result. More noising and guidance traded similarity for recognition.", sources: [report("Quick-wins report", "v2_quickwins/README.md", publishedEvidence), file("Independent judge loader", "scripts/v2_quickwins/judge_model.py"), report("Training-cohort robust judge weights", "v2_quickwins/robust_judge/judge_resnet18_seed0.pt", modelArchive)] },
      { version: "v4", title: "Longer training and held-out judges", outcome: "Extended the model to a selected epoch-110 EMA checkpoint and checked old edits with separately held-out orientation-robust judges.", sources: [report("Held-out comparison", "v4_stats_heldout_20261016_01/epoch110_vs_epoch10_heldout.csv", publishedEvidence), file("Epoch-110 EMA weights", "checkpoints/diffusion/ax_t1_128_v4/b1_20261016_01/selected_epoch_0110.pt", modelArchive), report("Held-out robust judge weights", "v4_heldout_judge/b2_local_20261016_01/training/orientation_robust_seed0/judge_heldout_resnet18_seed0.pt", modelArchive), file("Header confound audit code", "scripts/v4_header_confounds/audit_headers.py")] },
    ],
  },
  {
    id: "iterate", stop: "Iterate", date: "16–18 November 2026",
    title: "Keep detail without losing the edit",
    body: "We tried anchoring the image, canonicalising its geometry and feeding coarse or fine source structure into the denoiser. Some runs stayed closer to the source. Finer guidance, guide dropout and modified samplers could still lose target-label recognition under the independent readers.",
    decision: "Keep ordinary classifier-free guidance as the reference. Carry forward the measured trade-offs and leave clinical anatomy preservation open.",
    sources: [report("Fine-guide study", "v10_detail/final_review_20261117_03/RESULTS.md", publishedEvidence), report("Guide dropout outcome", "v13_guide_dropout/final_review_20261118_01/RESULTS.md", publishedEvidence), report("Hybrid sampler outcome", "v19_hybrid/review_20261118_01/RESULTS.md", publishedEvidence)],
    milestones: [
      { version: "v5", title: "Anatomy anchoring", outcome: "Replayed matched edits and measured how much they moved from the source image.", sources: [report("Pilot findings", "v5_anatomy/pilot_20261116_01/figures_03/findings.md", publishedEvidence), file("Pilot code", "scripts/v5_anatomy/run_pilot.py")] },
      { version: "v6–v7", title: "Source structure and geometry", outcome: "Tested spatial guides, standardised slice orientation and audited where annotations could be matched to the active sequence.", sources: [archive("Structure adapter checkpoint", "diffusion/ax_t1_128_v6_structure"), report("Canonical geometry findings", "v7_geometry/canonical_audit_20261116_01/findings.md", publishedEvidence)] },
      { version: "v8", title: "Backbones and epoch 130", outcome: "Recovered interrupted training and compared additive and scale-shift backbones at the same epoch, then tested soft source adapters.", sources: [report("Matched backbone estimates", "v8_generator_dev/continuation_final_20261117_01_comparison/primary_estimates.csv", publishedEvidence), archive("Backbone and adapter checkpoints", "diffusion/ax_t1_128_v8_generator_dev")] },
      { version: "v9–v10", title: "Finer source guides", outcome: "Finer guides improved source correspondence. The replicated study missed the editing requirements.", sources: [report("Detail controls", "v9_detail/local_review_20261117_01/RESULTS.md", publishedEvidence), archive("Guide preflight checkpoints", "diffusion/ax_t1_128_v9_detail"), archive("Replicated guide checkpoints", "diffusion/ax_t1_128_v10_detail")] },
      { version: "v11–v12", title: "Diagnose guides and prepare runtimes", outcome: "Traced where target and same-label edits diverged, then checked that the experiment could be staged and replayed across runtimes.", sources: [report("Guide diagnosis", "v11_guide_audit/report_20261117_02/RESULTS.md", publishedEvidence), report("Colab compatibility checks", "v12_colab/local_validation_20261118_01/README.md", publishedEvidence)] },
      { version: "v13–v14", title: "Guide dropout", outcome: "Audited guide exposure and compared target edits with same-label controls. Uncertainty kept the candidate below its predeclared advancement rule.", sources: [report("Dropout audit", "v14_dropout_audit/report_20261118_01/RESULTS.md", publishedEvidence), archive("Dropout checkpoints", "diffusion/ax_t1_128_v13_guide_dropout")] },
      { version: "v15–v16", title: "Shared-residual sampler", outcome: "Replayed reference outputs and ran matched Kaggle comparisons. The sampler met its image-distance margin and missed the editing safeguards.", sources: [file("Kaggle runner", "scripts/v16_kaggle_run.py"), report("Sampler pilot", "v16_kaggle/primary_review_20261118_01/RESULTS.md", publishedEvidence)] },
      { version: "v17–v19", title: "Trace failures and switch guidance", outcome: "Followed failed edits backward through denoising. Switching back to ordinary guidance late still missed editing safeguards.", sources: [report("Sampler failure diagnosis", "v17_sampler_diagnosis/diagnosis_20261118_01/RESULTS.md", publishedEvidence), report("Reverse trajectory analysis", "v18_trajectory/analysis_20261118_02/RESULTS.md", publishedEvidence), file("Hybrid sampler code", "scripts/v19_hybrid.py")] },
      { version: "v20", title: "Try less noising", outcome: "Lower noise kept edits closer to the source and reduced target recognition. The annotation audit found no exact match for the active axial T1 series among the local segmentation files.", sources: [report("Lower-noise pilot", "v20_anatomy_preservation/laptop_20261118_01/RESULTS.md", publishedEvidence), file("Annotation audit code", "scripts/v20_annotation_audit.py")] },
    ],
  },
  {
    id: "replicate", stop: "Replicate", date: "18–28 November 2026",
    title: "Test the result on fresh patients",
    body: "We locked new Duke cases before scoring, replayed the historical decisions, and compared epoch 10 with epoch 110 on the same fresh sources and seeds. Longer training improved recognition by the held-out reader, although the original predictor still called many more target hits.",
    decision: "Report the checkpoint improvement alongside the remaining reader gap. Same-label and unconditional replays helped distinguish a directed edit from a label flip caused by denoising alone.",
    sources: [report("Fresh Duke verification", "v22_duke_replication/verification_20261119_01/RESULTS.md"), report("Paired checkpoint statistics", "v22_duke_replication/replication_20261118_02/epoch_comparison.json"), report("Matched replay controls", "v26_assessor_controls/replays_20261119_01/control_contrasts.csv")],
    milestones: [
      { version: "v21–v23", title: "Lock, replicate and check directions", outcome: "Froze the new cohort, verified the replay and checked that the assessor gap survived both directions and leave-one-patient-out analysis.", sources: [report("Cohort lock", "v21_fresh_duke/acquisition_20261118_02/lock.json"), report("Paired replication analysis", "v23_replication_analysis/analysis_20261119_01/paired_summary.csv")] },
      { version: "v24–v25", title: "Review and inspect image changes", outcome: "Checked the submission proof and compared source correspondence and feature distances against matched controls.", sources: [file("Paper claims and replay guide", "paper/CLAIMS_AND_REPLAY.md"), report("Image diagnostics", "v25_fresh_image_diagnostics/analysis_20261119_01/README.md")] },
      { version: "v26–v27", title: "Stress-test the assessors", outcome: "Used same-noise replays, a matched small CNN and real donor slices with known labels to probe what each reader responds to.", sources: [report("Assessor controls", "v26_assessor_controls/analysis_20261119_01/README.md"), report("Donor sensitivity", "v27_assessor_sensitivity/control_20261119_02/sensitivity.csv")] },
      { version: "v28–v30", title: "Scope external data and simple methods", outcome: "ACRIN 6698 did not yield a matched external cohort. We compared diffusion with histogram matching under both assessors and screened other collections for compatible series.", sources: [report("ACRIN feasibility", "v28_external_acrin/RESULTS.md"), report("Method comparison", "v29_method_assessor/contrasts.csv"), report("Later external header screen", "v30_external_screen/summary.json", publishedEvidence)] },
    ],
  },
  {
    id: "ship", stop: "Share", date: "Late November–December 2026",
    title: "Put the evidence in MRI One",
    body: "We turned saved field-strength edits into an explorable lab. In a separate held-out study, a frozen tumour detector caught more labelled tumour slices after editing and also raised more false alarms. The app exposes the entire trade-off alongside selected examples.",
    decision: "Keep the revised Phase 12 study separate from the detector study. Both are Duke research results. Validation on compatible external data and paired acquisitions remains open.",
    sources: [report("Detector cohort results", "v32_detection_demo/summary/summary.json", publishedEvidence), report("Revised-platform provenance", "v34_mri_one_revised_platform/README.md", publishedEvidence), file("Revised paper", "paper/paper.pdf")],
    milestones: [
      { version: "v31", title: "Similar-case search pilot", outcome: "Measured scanner bias and similarity in a prototype search using different-patient neighbours.", sources: [report("Search evaluation", "v31_product_search/search_eval.json", publishedEvidence), { label: "Search evaluation code", href: "https://github.com/naman777/mr-one-app/blob/2df7cd24b7e3c4f69c12262897cd8e1b91d3b20f/server/scripts/eval_search.py" }] },
      { version: "v32–v33", title: "Downstream detection and external model check", outcome: "Compared a frozen slice detector across four arms and checked a separate published detector on the acquired DCE exam of one selected case.", sources: [report("Detector protocol", "v32_detection_demo/README.md", publishedEvidence), report("External detector case", "v33_external_detector_duke431/README.md", publishedEvidence), appFile("Detection showcase builder", "server/scripts/build_detection_demo.py")] },
      { version: "v34", title: "Revised paper in the app", outcome: "Mapped saved slices, baseline rows and sweep previews to the revised Phase 12 field-strength study.", sources: [appFile("MRI One study data", "web/src/data/field-strength-study.json"), appFile("Model explorer code", "web/src/components/research/model-explorer.tsx")] },
    ],
  },
];
