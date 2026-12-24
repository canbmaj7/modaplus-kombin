"""Encode a single in-memory upload into the local index's 512 FP32 values."""

from io import BytesIO
from pathlib import Path
import sys
import warnings

from PIL import Image, ImageOps

FORMATS = ("JPEG", "PNG", "WEBP")
MAX_BYTES = 6 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 16_000_000


def decode(data):
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError
    with Image.open(BytesIO(data), formats=FORMATS) as image:
        w, h = image.size
        # CLIP resizes the short edge before cropping. Also bound that intermediate.
        if (image.format not in FORMATS or getattr(image, "is_animated", False)
                or w * h > Image.MAX_IMAGE_PIXELS or max(w, h) > 20 * min(w, h)):
            raise ValueError
        image.verify()
    with Image.open(BytesIO(data), formats=FORMATS) as image:
        image.load()
        return ImageOps.exif_transpose(image).convert("RGB")


def encode(image):
    import torch
    from transformers import CLIPImageProcessor, CLIPModel

    model_dir = Path(__file__).resolve().parents[4] / ".kivrim-fashionclip-local/model"
    torch.set_num_threads(4)
    processor = CLIPImageProcessor.from_pretrained(model_dir, local_files_only=True)
    model = CLIPModel.from_pretrained(model_dir, local_files_only=True, use_safetensors=True).eval()
    with torch.inference_mode():
        pixels = processor(images=[image], return_tensors="pt").pixel_values
        features = model.get_image_features(pixel_values=pixels)
        vector = torch.nn.functional.normalize(features.float(), dim=1)
        return vector.numpy().astype("<f4").tobytes()


if __name__ == "__main__":
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    try:
        upload = decode(sys.stdin.buffer.read(MAX_BYTES + 1))
    except Exception:
        sys.exit(65)
    with upload:
        sys.stdout.buffer.write(encode(upload))
