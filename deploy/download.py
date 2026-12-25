"""Download the Bloom checkpoint from Hugging Face for local deployment."""

from pathlib import Path

from huggingface_hub import snapshot_download


def main() -> None:
    output_dir = Path(__file__).resolve().parents[1] / "models/bloom"
    checkpoint_path = snapshot_download(repo_id="DangoSys/bloom", local_dir=output_dir)
    print(f"Downloaded DangoSys/bloom to {checkpoint_path}")


if __name__ == "__main__":
    main()
