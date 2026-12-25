"""Download the Bloom checkpoint from Hugging Face for local deployment."""

from pathlib import Path


def download_model() -> Path:
    from huggingface_hub import snapshot_download

    output_dir = Path(__file__).resolve().parents[1] / "models/bloom"
    checkpoint_path = snapshot_download(repo_id="DangoSys/bloom", local_dir=output_dir)
    return Path(checkpoint_path)


def main() -> None:
    checkpoint_path = download_model()
    print(f"Downloaded DangoSys/bloom to {checkpoint_path}")


if __name__ == "__main__":
    main()
