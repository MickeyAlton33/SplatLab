"""Experimental one-photo surround synthesis. All unseen content is generated."""

import cv2
import numpy as np
import torch
from PIL import Image


def project(im, w, h):
    """Backproject a perspective image onto an equirectangular frame, plus a feathered mask."""
    py, px = np.indices((h, w), dtype=np.float32) + 0.5
    yaw = (px / w - 0.5) * 2 * np.pi
    lat = (py / h - 0.5) * np.pi
    # A generous field of view keeps a useful portion of the source at the front.
    focal = max(im.width / 2.55, im.height / 1.95)
    u = focal * np.tan(yaw) + im.width * 0.5
    v = focal * np.tan(lat) / np.maximum(np.cos(yaw), 0.001) + im.height * 0.5
    valid = np.minimum.reduce([u, im.width - u, v, im.height - v])
    alpha = np.clip(valid / (0.04 * min(im.size)), 0, 1) * (np.cos(yaw) > 0)
    frame = cv2.remap(
        np.asarray(im),
        u - 0.5,
        v - 0.5,
        cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )
    return frame, alpha


def blend(main, extra, alpha):
    return (
        (main * alpha[:, :, None] + extra * (1 - alpha[:, :, None]))
        .clip(0, 255)
        .astype(np.uint8)
    )


@torch.inference_mode()
def surround(im, prompt, seed, directory, device, progress):
    progress("Loading the local inpainting model")
    if device == "mps":
        torch.mps.set_per_process_memory_fraction(0.22)
    from diffusers import StableDiffusionInpaintPipeline

    pipe = StableDiffusionInpaintPipeline.from_pretrained(
        str(directory),
        variant="fp16",
        use_safetensors=True,
        local_files_only=True,
        torch_dtype=torch.float16 if device == "mps" else torch.float32,
    ).to(device)
    pipe.enable_attention_slicing(2)
    pipe.set_progress_bar_config(disable=True)
    rng = torch.Generator(device="cpu").manual_seed(seed)

    def paint(pixels, mask, steps, title):
        def step(_pipe, i, t, values):
            if i % 3 == 0:
                progress(f"{title} · {i + 1} / {steps}")
            return values

        image = Image.fromarray(pixels)
        desc = prompt.strip() or "a continuation of the same location and lighting"
        result = pipe(
            prompt="360 equirectangular panoramic photograph, "
            + desc
            + ", immersive environment, ultra wide angle, continuous horizon, detailed natural textures",
            negative_prompt="collage, panels, frames, text, split image, watermark, portrait, people, close up, fisheye border, illustration",
            image=image,
            mask_image=Image.fromarray((mask * 255).astype(np.uint8)),
            width=image.width,
            height=image.height,
            num_inference_steps=steps,
            guidance_scale=5.6 if prompt.strip() else 2.9,
            generator=rng,
            callback_on_step_end=step,
        )
        if result.nsfw_content_detected and result.nsfw_content_detected[0]:
            raise ValueError(
                "The image safety check rejected this generation. Try another image or scene description."
            )
        output = np.asarray(result.images[0])
        if output.std() < 2:
            raise ValueError("Generation produced a blank image. Try another scene.")
        return output

    h, w = 384, 768
    photo, alpha = project(im, w, h)
    canvas = blend(photo, np.full_like(photo, 127), alpha)
    generated = paint(canvas, alpha < 0.85, 22, "Imagining surroundings")
    # Move the back seam to the middle of a square and regenerate just that strip.
    band = np.roll(generated, w // 2, axis=1)[:, w // 4 : 3 * w // 4]
    span = np.abs(np.arange(h) - h / 2)
    weight = np.clip((68 - span) / 24, 0, 1)[None, :].repeat(h, axis=0)
    fill = paint(band, weight > 0.55, 14, "Joining the back seam")
    joined = np.roll(generated, w // 2, axis=1)
    joined[:, w // 4 : 3 * w // 4] = blend(fill, band, weight)
    full = cv2.resize(
        np.roll(joined, -w // 2, axis=1), (2048, 1024), interpolation=cv2.INTER_CUBIC
    )
    # The poles meet at shared points. Taper towards a single color at each end.
    for cap in (full, full[::-1]):
        k = np.linspace(0.0, 1.0, 72)[:, None, None]
        cap[:72] = cap[:72] * k + (1 - k) * cap[:20].mean(axis=(0, 1))
    photo, alpha = project(im, 2048, 1024)
    return Image.fromarray(blend(photo, full, alpha))
