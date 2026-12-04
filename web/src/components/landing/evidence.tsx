import study from "@/data/field-strength-study.json";

const percent = (value: number) => `${Math.round(value * 100)}%`;
const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(3)}`;

const methods = [
  ["Conditional diffusion", study],
  ["Histogram matching", study.baselines.histogram_matching],
  ["Gaussian noise", study.baselines.gaussian_noise],
  ["Gamma correction", study.baselines.gamma],
  ["Contrast shift", study.baselines.contrast_shift],
  ["Identity", study.baselines.identity],
] as const;

export function Evidence() {
  return (
    <section id="evidence" className="landing-section evidence-section">
      <div className="landing-wrap">
        <div className="section-heading">
          <h2>Field-strength results</h2>
          <p className="section-description">
            The revised study evaluated edits from {study.count} Duke test slices across {study.patients} patients.
            Each edit requested the opposite field strength at t = {study.timestep} with guidance w = {study.guidance}.
          </p>
        </div>
        <dl className="study-headlines">
          <div>
            <dt>Original predictor hit rate</dt>
            <dd><strong>{percent(study.hits / study.count)}</strong><span>{study.hits} of {study.count} edits · 95% patient bootstrap CI {study.ci.map(percent).join("–")}</span></dd>
          </div>
          <div>
            <dt>Mean structural similarity</dt>
            <dd><strong>{study.ssim.toFixed(3)}</strong><span>SSIM ± {study.ssimSd.toFixed(3)} standard deviation</span></dd>
          </div>
          <div>
            <dt>Mean Counterfactual Quality Score</dt>
            <dd><strong>{study.cqs.toFixed(3)}</strong><span>CQS combines similarity, target gain and stability</span></dd>
          </div>
          <div>
            <dt>Control Axis Difficulty Index</dt>
            <dd><strong>{study.cadi?.toFixed(2)}</strong><span>CADI relates target response to pixel change</span></dd>
          </div>
        </dl>

        <div className="study-context">
          <dl>
            <div><dt>Mean target probability gain</dt><dd>{signed(study.gain)}</dd></div>
            <div><dt>Mean absolute pixel change</dt><dd>{study.mad.toFixed(3)}</dd></div>
            <div><dt>Untargeted stability</dt><dd>{percent(study.stability)}</dd></div>
            <div><dt>Source feature distances</dt><dd>Fréchet {study.frechet.toFixed(3)} · MMD {study.mmd.toFixed(4)}</dd></div>
          </dl>
          <p>The original predictor reached {(100 * study.acquiredAccuracy).toFixed(1)}% field-strength accuracy on {study.acquiredCount} acquired test slices. The edit scores describe the predictor’s response and image similarity in this Duke cohort. Lesion fidelity remains unverified.</p>
        </div>

        <div className="study-comparison">
          <h3>How diffusion compares with conventional edits</h3>
          <div className="study-table-scroll" role="region" aria-label="Field-strength baseline comparison" tabIndex={0}>
            <table className="study-table">
              <thead><tr>{["Method", "SSIM", "MAD", "Target gain", "Predictor hit", "CQS", "CADI"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {methods.map(([name, values]) => (
                  <tr key={name}>
                    <th scope="row">{name}</th>
                    <td>{values.ssim.toFixed(3)}</td><td>{values.mad.toFixed(3)}</td><td>{signed(values.gain)}</td>
                    <td>{percent(values.hits / study.count)}</td><td>{values.cqs.toFixed(3)}</td>
                    <td>{values.cadi === null ? "—" : values.cadi.toFixed(values.cadi < .01 ? 3 : 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Gaussian noise alone yielded a 45% original-predictor hit rate. Identity has zero pixel change, so its CADI is undefined.</p>
          <details>
            <summary>How CQS and CADI work</summary>
            <p>CQS averages SSIM, normalised target gain and untargeted stability. CADI multiplies the original predictor’s hit rate by mean target gain, then divides by mean absolute pixel change.</p>
            <div className="study-table-scroll" role="region" aria-label="CQS component ablation" tabIndex={0}>
              <table className="study-table">
                <thead><tr>{["Method", "Full CQS", "Without SSIM", "Without gain", "Without stability"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{([["Conditional diffusion", study], ["Identity", study.baselines.identity]] as const).map(([label, values]) => {
                  const terms = [values.ssim, (values.gain + 1) / 2, study.stability];
                  return <tr key={label}><th scope="row">{label}</th><td>{values.cqs.toFixed(3)}</td>{terms.map((term, i) => <td key={i}>{((3 * values.cqs - term) / 2).toFixed(3)}</td>)}</tr>;
                })}</tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>Duke cohort and patient splits</summary>
            <p>{study.cohort.slices.toLocaleString("en-US")} axial T1 slices from {study.cohort.patients} patients. The cohort includes {study.cohort.acquired15.toLocaleString("en-US")} slices acquired at 1.5 T and {study.cohort.acquired30.toLocaleString("en-US")} at 3.0 T.</p>
            <table className="study-table">
              <thead><tr><th scope="col">Split</th><th scope="col">Patients</th><th scope="col">Slices</th></tr></thead>
              <tbody>{study.cohort.splits.map((s) => <tr key={s.name}><th scope="row">{s.name}</th><td>{s.patients}</td><td>{s.slices.toLocaleString("en-US")}</td></tr>)}</tbody>
            </table>
          </details>
          <p className="study-source">Source · Kundra et al., <cite>Counterfactual breast MRI generation</cite>, revised manuscript, Tables 1, 3, 4 and 6.</p>
        </div>
      </div>
    </section>
  );
}
