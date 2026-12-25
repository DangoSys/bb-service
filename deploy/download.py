"""Download the Bloom checkpoint from Hugging Face for local deployment."""

import argparse
from pathlib import Path

DEFAULT_REPO_ID = "DangoSys/bloom"
DEFAULT_MODEL_DIR = Path(__file__).resolve().parents[1] / "models/bloom"


def download_model(output_dir: Path = DEFAULT_MODEL_DIR) -> Path:
    from huggingface_hub import snapshot_download

    checkpoint_path = snapshot_download(
        repo_id=DEFAULT_REPO_ID,
        local_dir=output_dir,
    )
    return Path(checkpoint_path)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_MODEL_DIR,
        help="Local destination directory for the downloaded checkpoint",
    )
    args = parser.parse_args()
    checkpoint_path = download_model(args.output_dir)
    print(f"Downloaded {DEFAULT_REPO_ID} to {checkpoint_path}")


if __name__ == "__main__":
    main()
