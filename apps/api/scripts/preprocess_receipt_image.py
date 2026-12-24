#!/usr/bin/env python3
"""Prepares a photo of a receipt for OCR: only the paper, straight, evenly lit."""
import sys

from PIL import Image, ImageChops, ImageFilter, ImageOps

MIN_WIDTH = 1400
MAX_WIDTH = 2200


def crop_to_paper(image):
    """Cuts away a darker table around the paper, so its edge isn't read as letters."""
    small = image.copy()
    small.thumbnail((400, 400))
    small = small.filter(ImageFilter.MedianFilter(5))
    dark, light = percentile(small, 0.05), percentile(small, 0.90)
    if light - dark < 60:
        return image
    limit = (dark + light) / 2
    mask = small.point(lambda value: 255 if value > limit else 0)
    columns = bright_span(pixels(mask.resize((mask.width, 1), Image.Resampling.BOX)))
    if columns is None:
        return image
    strip = mask.crop((columns[0], 0, columns[1] + 1, mask.height))
    rows = bright_span(pixels(strip.resize((1, mask.height), Image.Resampling.BOX)))
    if rows is None:
        return image
    scale_x, scale_y = image.width / small.width, image.height / small.height
    box = (int(columns[0] * scale_x), int(rows[0] * scale_y), int((columns[1] + 1) * scale_x), int((rows[1] + 1) * scale_y))
    # A small bright patch isn't the receipt
    if (box[2] - box[0]) * (box[3] - box[1]) < image.width * image.height * 0.12:
        return image
    return image.crop(box)


def pixels(image):
    return list(image.get_flattened_data() if hasattr(image, "get_flattened_data") else image.getdata())


def percentile(image, share):
    histogram = image.histogram()
    target, seen = sum(histogram) * share, 0
    for value, count in enumerate(histogram):
        seen += count
        if seen >= target:
            return value
    return 255


def bright_span(values):
    """First and last position with at least half as much paper as the line with the most."""
    most = max(values)
    bright = [index for index, value in enumerate(values) if value >= most / 2] if most else []
    return (bright[0], bright[-1]) if bright else None


def even_light(image):
    """Removes shadows: each pixel is compared with the paper's brightness around it."""
    small = image.resize((max(1, image.width // 8), max(1, image.height // 8)), Image.Resampling.BOX)
    paper = small.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(6))
    paper = paper.resize(image.size, Image.Resampling.BILINEAR)
    return ImageOps.autocontrast(ImageOps.invert(ImageChops.subtract(paper, image)), cutoff=1)


def skew_angle(image):
    """The rotation, in degrees, that makes the lines of text most distinct from the gaps."""
    # The middle only, where there is text rather than table
    image = image.crop((image.width // 5, image.height // 8, image.width * 4 // 5, image.height * 7 // 8))
    small = image.copy()
    small.thumbnail((600, 1200))
    ink = ImageOps.invert(small)

    def sharpness(angle):
        rows = pixels(ink.rotate(angle, resample=Image.Resampling.BILINEAR).resize((1, ink.height), Image.Resampling.BOX))
        return sum((a - b) ** 2 for a, b in zip(rows, rows[1:]))

    best = max(range(-8, 9), key=sharpness)
    best = max((best + step / 4 for step in range(-3, 4)), key=sharpness)
    return best if sharpness(best) > sharpness(0) * 1.05 else 0


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: preprocess_receipt_image.py <input> <output>", file=sys.stderr)
        return 2

    source_path, output_path = sys.argv[1], sys.argv[2]
    with Image.open(source_path) as source:
        image = ImageOps.grayscale(ImageOps.exif_transpose(source))

    # Straighten first: cropping a tilted receipt cuts the start of its lines
    angle = skew_angle(image)
    if angle:
        image = image.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=percentile(image, 0.02))
    image = crop_to_paper(image)
    width = min(max(image.width, MIN_WIDTH), MAX_WIDTH)
    if width != image.width:
        image = image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS)
    image = even_light(image)
    image.save(output_path, format="PNG", dpi=(300, 300))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
