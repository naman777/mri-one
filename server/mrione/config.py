"""Paths and settings. Everything can be overridden from server/.env or the environment."""
import os
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = SERVER_DIR.parent


def _load_dotenv() -> None:
    env = SERVER_DIR / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


API_VERSION = "1.0.0"

# Research code base with the frozen models. Read-only.
RESEARCH_ROOT = Path(_env("MRIONE_RESEARCH_ROOT", str(REPO_DIR.parent / "counterfactual-mri-generation"))).resolve()
ECHO_STATS = RESEARCH_ROOT / "data/processed/ax_t1_128/label_maps/echo_time_stats.json"
SPLITS_DIR = RESEARCH_ROOT / "data/processed/ax_t1_128/splits"
PREDICTOR_CKPT = RESEARCH_ROOT / "checkpoints/predictor/ax_t1_128/best.pt"
EDITOR_CKPT = RESEARCH_ROOT / "checkpoints/diffusion/ax_t1_128_v4/b1_20261016_01/selected_epoch_0110.pt"
JUDGE_DIR = RESEARCH_ROOT / "reports/v4_heldout_judge/b2_local_20261016_01/training"
DETECTOR_DIR = Path(_env("MRIONE_DETECTOR_DIR", str(RESEARCH_ROOT / "reports/v32_detection_demo/detector"))).resolve()

# Workspace storage: SQLite database, uploaded files, outputs and exports.
DATA_DIR = Path(_env("MRIONE_DATA_DIR", str(SERVER_DIR / "storage"))).resolve()
DB_PATH = DATA_DIR / "mrione.db"
REPLAY_DIR = Path(_env("MRIONE_REPLAY_DIR", str(DATA_DIR / "replay"))).resolve()

# Access. The web app talks to the API through its own server-side proxy, which sends
# MRIONE_WEB_TOKEN. Python, CLI and HTTP clients use a workspace token from MRIONE_TOKENS.
# Format: "workspace:token,workspace2:token2". The web token maps to the public workspace.
PUBLIC_WORKSPACE = "public"
WEB_TOKEN = _env("MRIONE_WEB_TOKEN", "dev-web-token")
TOKENS = {}
for pair in filter(None, (p.strip() for p in _env("MRIONE_TOKENS", "team:dev-team-token").split(","))):
    ws, _, tok = pair.partition(":")
    if ws and tok:
        TOKENS[tok] = ws
TOKENS[WEB_TOKEN] = PUBLIC_WORKSPACE

# Limits (per workspace).
MAX_UPLOAD_BYTES = int(_env("MRIONE_MAX_UPLOAD_MB", "30")) * 1024 * 1024
MAX_ITEMS_PER_DATASET = int(_env("MRIONE_MAX_ITEMS_PER_DATASET", "400"))
MAX_DATASETS = int(_env("MRIONE_MAX_DATASETS", "40"))
MAX_ACTIVE_JOBS = int(_env("MRIONE_MAX_ACTIVE_JOBS", "4"))
MAX_EDITS_CPU = int(_env("MRIONE_MAX_EDITS_CPU", "20"))
MAX_EDITS_GPU = int(_env("MRIONE_MAX_EDITS_GPU", "200"))
RETENTION_DAYS = int(_env("MRIONE_RETENTION_DAYS", "14"))  # public workspace uploads

# Compute.
TORCH_THREADS = int(_env("MRIONE_TORCH_THREADS", "2"))
EDIT_DEVICE = _env("MRIONE_EDIT_DEVICE", "auto")  # auto | cpu | cuda
# Optional Modal GPU worker (see modal/gpu_editor.py). Used for batches with more than
# MODAL_MIN_EDITS edits when both values are set.
MODAL_URL = _env("MRIONE_MODAL_URL", "")
MODAL_SECRET = _env("MRIONE_MODAL_SECRET", "")
MODAL_MIN_EDITS = int(_env("MRIONE_MODAL_MIN_EDITS", "4"))
# Landing-page live edit (see mrione/demo.py): fresh edits per hour, stored runs kept on disk.
DEMO_EDITS_PER_HOUR = int(_env("MRIONE_DEMO_EDITS_PER_HOUR", "60"))
DEMO_CACHE_KEEP = int(_env("MRIONE_DEMO_CACHE_KEEP", "300"))
WORKER_POLL_SECONDS = float(_env("MRIONE_WORKER_POLL_SECONDS", "1.5"))
WORKER_STALE_SECONDS = int(_env("MRIONE_WORKER_STALE_SECONDS", "90"))

PUBLIC_BASE_URL = _env("MRIONE_PUBLIC_BASE_URL", "http://localhost:3100")

for d in (DATA_DIR, DATA_DIR / "items", DATA_DIR / "outputs", DATA_DIR / "exports", REPLAY_DIR):
    d.mkdir(parents=True, exist_ok=True)
