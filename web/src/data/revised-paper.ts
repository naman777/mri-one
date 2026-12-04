// Display values follow revised_paper_v2.pdf. Source links use immutable GitHub revisions.
const generatorRepository = "https://github.com/naman777/counterfactual-mri-generation";
export const citedRevision = "b5a30ff6dfe2fb6444fbfc206f10886df4f50161";
const additionalRunnersRevision = "3e961527d34e41e9d7e96f7ba32a81db72869c4d";
const segmentationRevision = "f72a94c78b2ba298ccd6565d1d5cebeee7589b55";

export const researchRepository = `${generatorRepository}/tree/${citedRevision}`;
export const savedSweepOnGithub = "https://github.com/naman777/mri-one/blob/399845258c684c26d71f9f6de8e82cbe7391e24e/web/src/data/strength-sweep.json";

function file(path: string, revision = citedRevision) {
  return `${generatorRepository}/blob/${revision}/${path}`;
}

export const researchSources = {
  fieldRecords: file("reports/phase12/field_strength/field_strength_results.csv"),
  fieldSummary: file("reports/phase12/field_strength/field_strength_summary.json"),
  manufacturerRecords: file("reports/phase12/manufacturer/manufacturer_results.csv"),
  manufacturerSummary: file("reports/phase12/manufacturer/manufacturer_summary.json"),
  baselineRecords: file("reports/phase12/baselines/baseline_results.csv"),
  diffModel: file("src/models/diffusion_unet.py"),
  diffConfig: file("configs/diffusion.yaml"),
  diffWeights: file("checkpoints/diffusion/ax_t1_128/latest.pt"),
  diffTraining: file("src/training/train_diffusion.py"),
  predictorModel: file("src/models/predictor.py"),
  predictorConfig: file("configs/predictor.yaml"),
  predictorWeights: file("checkpoints/predictor/ax_t1_128/best.pt"),
  predictorTraining: file("src/training/train_predictor.py"),
  predictorSummary: file("reports/predictor/ax_t1_128/training_summary.json"),
  predictorMetrics: file("reports/predictor/ax_t1_128/test_eval/metrics.json"),
  predictorPredictions: file("reports/predictor/ax_t1_128/test_eval/predictions.csv"),
  splitReport: file("reports/preprocessing/ax_t1_128/split_sanity_report.json"),
  preprocessing: file("src/data/preprocess.py"),
  editor: file("src/inference/counterfactual_editor.py"),
  scorer: file("src/explainability/engine.py"),
  ssim: file("src/explainability/ssim_map.py"),
  evaluation: file("scripts/run_phase12_evaluation.py"),
  baselines: file("scripts/run_phase12_baselines.py"),
  sweep: file("scripts/run_phase12_ablation.py"),
  featureDistance: file("scripts/compute_fid_mmd.py", additionalRunnersRevision),
  joint: file("scripts/run_multiaxis_evaluation.py", additionalRunnersRevision),
  segmentationModel: file("src/models/segmentation_unet.py", additionalRunnersRevision),
  segmentationTraining: file("scripts/train_segmentation.py", additionalRunnersRevision),
  segmentationEvaluation: file("scripts/evaluate_segmentation_ood.py", additionalRunnersRevision),
  segmentationWeights: `${generatorRepository}/tree/${segmentationRevision}/checkpoints/segmentation`,
  requirements: file("requirements.txt"),
};

export const singleAxisRows = [
  ["Starting timestep / guidance", "100 / 3.0", "300 / 5.0"],
  ["Original predictor target hit rate", "75%", "64%"],
  ["SSIM (mean ± SD)", "0.762 ± 0.032", "0.387 ± 0.097"],
  ["Mean absolute pixel change (MAD)", "0.027", "0.069"],
  ["Mean target probability gain", "+0.759", "+0.648"],
  ["Mean normalised gain", "0.879", "0.824"],
  ["Untargeted prediction stability", "100%", "97%"],
  ["Mean CQS", "0.881", "0.727"],
  ["CADI", "21.40", "5.99"],
];

export const baselineGroups = [
  { axis: "Field strength", rows: [
    ["Conditional diffusion", "0.762", "0.027", "+0.759", "75%", "0.881", "21.40"],
    ["Histogram matching", "0.793", "0.057", "+0.293", "31%", "0.813", "1.59"],
    ["Gaussian noise", "0.742", "0.020", "+0.441", "45%", "0.808", "9.99"],
    ["Gamma correction", "0.958", "0.015", "+0.014", "1%", "0.822", "0.009"],
    ["Contrast shift", "0.993", "0.013", "+0.007", "1%", "0.832", "0.005"],
    ["Identity", "1.000", "0.000", "0.000", "1%", "0.833", "Undefined"],
  ] },
  { axis: "Manufacturer", rows: [
    ["Conditional diffusion", "0.387", "0.069", "+0.648", "64%", "0.727", "5.99"],
    ["Histogram matching", "0.774", "0.056", "≈0", "0%", "0.675", "0"],
    ["Gaussian noise", "0.742", "0.020", "+0.073", "4%", "0.613", "0.15"],
    ["Gamma correction", "0.958", "0.015", "≈0", "0%", "0.813", "0"],
    ["Contrast shift", "0.993", "0.013", "≈0", "0%", "0.831", "0"],
    ["Identity", "1.000", "0.000", "0.000", "0%", "0.833", "Undefined"],
  ] },
];

export const cqsRows = [
  ["Field strength · diffusion", "0.881", "0.940", "0.881", "0.821"],
  ["Field strength · identity", "0.833", "0.750", "1.000", "0.750"],
  ["Manufacturer · diffusion", "0.727", "0.897", "0.679", "0.606"],
  ["Manufacturer · identity", "0.833", "0.750", "1.000", "0.750"],
];
