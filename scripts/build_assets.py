"""Build native 3600x2484 Ultra-HD poster, HD figure masks, ghost image, and vector contours.

Reads:
  public/poster-source.jpg  native 3600x2484 full-resolution checklist poster

Writes:
  public/poster.jpg         3600x2484 full-resolution full-color poster (native sharpness)
  public/ghost.jpg          3600x2484 poster with every uncollected figure smoothly faded
  public/mask.png           3600x2484 lossless RGB mask (R=id_lo, G=id_hi, B=anti-aliased alpha)
  public/contours.json      smooth cubic Bezier SVG paths around every figure at 3600x2484
  public/figures.json       figure count and bounding boxes at 3600x2484
"""

import json
import shutil
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

SOURCE = "public/poster-source.jpg"
PASS1_W = 1024
PASS1_H = 706

# Horizontal row bands on the 1024x706 Pass-1 coordinate grid (Giganta spans rows 5-6 on far left)
ROW_BANDS = [
    (0, 76),
    (76, 149),
    (149, 225),
    (225, 298),
    (298, 374),
    (374, 448),
    (448, 522),
    (522, 596),
    (596, 668),
]


def fit_bg_manifold(rgb, grad):
    """Fit the 1D blue-to-white starburst background curve RGB(L) from smooth background pixels."""
    bg_px = rgb[grad < 18]
    if len(bg_px) < 1000:
        bg_px = rgb[grad < 30]
    L_bg = 0.299 * bg_px[:, 0] + 0.587 * bg_px[:, 1] + 0.114 * bg_px[:, 2]
    pr = np.polyfit(L_bg, bg_px[:, 0], 2)
    pg = np.polyfit(L_bg, bg_px[:, 1], 2)
    pb = np.polyfit(L_bg, bg_px[:, 2], 2)

    L_all = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    pred = np.stack([np.polyval(pr, L_all), np.polyval(pg, L_all), np.polyval(pb, L_all)], axis=2)
    bg_err = np.linalg.norm(rgb - pred, axis=2)
    return bg_err, L_all


def detect_foreground_1x(bgr):
    """Pass-1 foreground mask at 1024x706 for clean 231-figure row splitting."""
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32)
    gx = cv2.Sobel(rgb, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(rgb, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.sqrt((gx ** 2 + gy ** 2).sum(axis=2))

    bg_err, L_all = fit_bg_manifold(rgb, grad)
    bg_err_blur = cv2.GaussianBlur(bg_err, (7, 7), 0)

    # Suppress smooth radial starburst rays while preserving white/blue figures
    ray = (bg_err_blur < 9.5) & (L_all > 120) & (grad < 200)
    fg_raw = ((grad > 142) & ~ray) | (bg_err > 28)

    # Trim the 1px outer Sobel glow halo where color matches background
    rim = fg_raw & ~ndimage.binary_erosion(fg_raw)
    fg_raw = fg_raw & ~(rim & (bg_err < 26))

    # Include very dark figure suit interiors (e.g. Dark-Blue Superman, dark capes) adjacent to fg_raw
    # so Pass-1 row splitting always places the vertical seam in the true gap between neighbors.
    fg_raw |= (L_all < 62) & ndimage.binary_dilation(fg_raw, iterations=3)

    # Exclude title logo (top center) and footer logos/credits
    fg_raw[:68, 442:582] = False
    fg_raw[668:, :] = False

    # Fill only small interior holes (<350px) so adjacent figures never fuse across leg gaps
    holes = ndimage.binary_fill_holes(fg_raw) & ~fg_raw
    hlbl, _ = ndimage.label(holes)
    hsz = np.bincount(hlbl.ravel())
    small_holes = hsz < 350
    small_holes[0] = False
    fg = fg_raw | small_holes[hlbl]

    # Remove tiny specks
    lbl0, _ = ndimage.label(fg)
    sz0 = np.bincount(lbl0.ravel())
    keep0 = sz0 >= 20
    keep0[0] = False
    fg = keep0[lbl0]
    return fg, bg_err


def segment_row(band_mask, core_mask, y0, y1, x_offset=0):
    """Split a horizontal row band into individual figures cleanly."""
    bh, bw = band_mask.shape
    col = band_mask.sum(axis=0).astype(np.float32)
    ccol = core_mask.sum(axis=0).astype(np.float32)
    top = core_mask[: min(22, bh), :].sum(axis=0).astype(np.float32)
    upper = core_mask[: min(38, bh), :].sum(axis=0).astype(np.float32)
    mid = core_mask[min(18, bh) : min(46, bh), :].sum(axis=0).astype(np.float32)
    bot = core_mask[max(0, bh - 18) :, :].sum(axis=0).astype(np.float32)

    active = col > 0
    runs = []
    start = None
    for x in range(bw):
        if active[x] and start is None:
            start = x
        elif not active[x] and start is not None:
            if x - start >= 5:
                runs.append((start, x))
            start = None
    if start is not None and bw - start >= 5:
        runs.append((start, bw))

    final_runs = []

    def split_run(a, b):
        width = b - a
        if width < 42:
            final_runs.append((a, b))
            return
        sub_c = ccol[a:b]
        sub_top = top[a:b]
        sub_up = upper[a:b]
        sub_mid = mid[a:b]
        sub_bot = bot[a:b]
        sm = ndimage.gaussian_filter1d(sub_c, 1.5)

        best_x = None
        best_score = 1e9
        margin = 14 if width < 66 else 13
        for i in range(margin, width - margin):
            lo = max(0, i - 5)
            hi = min(width, i + 6)
            if sm[i] > sm[lo:hi].min() + 0.6:
                continue
            lpeak = sm[max(0, i - 28) : i].max()
            rpeak = sm[i + 1 : min(width, i + 29)].max()
            if lpeak < 20 or rpeak < 20:
                continue
            lup = sub_up[max(0, i - 26) : i].max()
            rup = sub_up[i + 1 : min(width, i + 27)].max()
            if lup < 10 or rup < 10:
                continue

            min_peak = min(lpeak, rpeak)
            ratio = sub_c[i] / max(min_peak, 1.0)
            t_val = sub_top[max(0, i - 1) : min(width, i + 2)].min()
            m_val = sub_mid[max(0, i - 1) : min(width, i + 2)].min()
            b_val = sub_bot[max(0, i - 1) : min(width, i + 2)].min()

            two_tall_figures = (
                lpeak >= 55
                and rpeak >= 55
                and b_val <= 1
                and ratio <= 0.66
                and (t_val <= 5 or (t_val <= 8 and sub_c[i] <= 32))
            )
            if not two_tall_figures and m_val >= 25 and sub_c[i] >= 36:
                continue
            if (i < 20 and lpeak < 48) or (width - i < 20 and rpeak < 48):
                continue

            is_cut = (
                two_tall_figures
                or (sub_c[i] <= 24 and ratio < 0.72)
                or (t_val == 0 and ratio < 0.80 and sub_c[i] < 42)
                or (b_val <= 1 and t_val <= 10 and m_val <= 24 and sub_c[i] <= 35 and ratio < 0.75)
                or (width > 66 and b_val <= 2 and m_val <= 24 and sub_c[i] <= 40)
            )
            if is_cut:
                score = sub_c[i] + 1.8 * t_val + 1.8 * b_val + 0.8 * m_val
                if score < best_score:
                    best_score = score
                    best_x = i

        if best_x is not None:
            split_run(a, a + best_x)
            split_run(a + best_x, b)
        else:
            final_runs.append((a, b))

    for a, b in runs:
        split_run(a, b)

    items = []
    for a, b in final_runs:
        sub = band_mask[:, a:b]
        area = int(sub.sum())
        if area < 70:
            continue
        items.append((x_offset + a, y0, x_offset + b, y1))
    return items


def build_labels_1x(fg):
    """Assign a clean unique ID to every figure across all 9 rows."""
    h, w = fg.shape
    core = fg & np.roll(fg, 1, axis=1) & np.roll(fg, -1, axis=1)
    labels = np.zeros((h, w), dtype=np.uint16)
    boxes = []

    slices = []
    for r_idx, (y0, y1) in enumerate(ROW_BANDS):
        if r_idx == 4:
            slices.append((0, 298, 38, 448))
        x_off = 38 if r_idx in (4, 5) else 0
        row_items = segment_row(fg[y0:y1, x_off:], core[y0:y1, x_off:], y0, y1, x_offset=x_off)
        slices.extend(row_items)

    slices.sort(key=lambda s: (s[1] // 60, s[0]))

    next_id = 1
    for x0, y0, x1, y1 in slices:
        sub = fg[y0:y1, x0:x1].copy()
        if sub.sum() < 70:
            continue
        closed = ndimage.binary_closing(sub, structure=np.ones((3, 2), dtype=bool))
        solid = ndimage.binary_fill_holes(closed)
        slbl, sn = ndimage.label(solid)
        if sn > 1:
            ssz = np.bincount(slbl.ravel())
            ssz[0] = 0
            keep = ssz >= 22
            keep[0] = False
            solid = keep[slbl]
        if solid.sum() < 70:
            continue
        region = labels[y0:y1, x0:x1]
        write = solid & (region == 0)
        region[write] = next_id
        ys, xs = np.where(region == next_id)
        if len(xs) == 0:
            continue
        boxes.append((next_id, x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1))
        next_id += 1

    orphan = fg & (labels == 0)
    if orphan.any():
        dist, (iy, ix) = ndimage.distance_transform_edt(labels == 0, return_indices=True)
        attach = orphan & (dist <= 4.0)
        labels[attach] = labels[iy[attach], ix[attach]]

    return labels, boxes


def refine_labels_hd(bgr_mid, labels_p1, boxes_p1):
    """Pass-2 HD refinement directly on the 1800x1242 HD image using a 2D starburst background plate.

    Uses eroded Pass-1 masks strictly as clean 231-figure ID seeds so every outer boundary snaps
    directly onto the razor-sharp HD figure silhouette (capes, hair, fingers, weapons, white boots,
    and detached accessories like Volcana's flame & Shining Knight's helmet).
    """
    h, w = bgr_mid.shape[:2]
    sx = w / float(PASS1_W)
    sy = h / float(PASS1_H)

    rgb = cv2.cvtColor(bgr_mid, cv2.COLOR_BGR2RGB).astype(np.float32)
    L_rgb = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    gx = cv2.Sobel(rgb, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(rgb, cv2.CV_32F, 0, 1, ksize=3)
    grad = np.sqrt((gx ** 2 + gy ** 2).sum(axis=2))
    bg_err, _ = fit_bg_manifold(rgb, grad)

    # Upscale Pass-1 labels to HD working grid (nearest preserves exact integer IDs)
    labels_up = cv2.resize(labels_p1, (w, h), interpolation=cv2.INTER_NEAREST)
    max_id = int(labels_p1.max())

    # Map each figure ID to its allowed HD vertical row band (Giganta spans rows 5-6)
    fid_yband = np.zeros((max_id + 1, 2), dtype=np.int32)
    for fid, x0, y0, x1, y1 in boxes_p1:
        if x0 < 38 and y0 >= 295 and y1 <= 450 and (y1 - y0) > 85:
            fid_yband[fid] = (int(round(296 * sy)), int(round(449 * sy)))
        else:
            cy = 0.5 * (y0 + y1)
            for ry0, ry1 in ROW_BANDS:
                if ry0 <= cy <= ry1:
                    fid_yband[fid] = (max(0, int(round((ry0 - 2) * sy))), min(h, int(round((ry1 + 2) * sy))))
                    break

    # Erode each Pass-1 silhouette slightly by 2px at HD so Pass-2 snaps outer edges directly to sharp HD pixels
    seeds = np.zeros((h, w), dtype=np.uint16)
    for fid in range(1, max_id + 1):
        ys, xs = np.where(labels_up == fid)
        if len(xs) == 0:
            continue
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        sub = labels_up[y0:y1, x0:x1] == fid
        eroded = ndimage.binary_erosion(sub, iterations=2)
        if eroded.sum() < 40:
            eroded = sub
        seeds[y0:y1, x0:x1][eroded] = fid

    dist_up, (iy_up, ix_up) = ndimage.distance_transform_edt(labels_up == 0, return_indices=True)

    # Build tight per-figure exclusion mask for 2D background inpainting (keeps starburst rays between figures intact)
    excl1 = np.zeros((h, w), dtype=bool)
    for fid in range(1, max_id + 1):
        ys, xs = np.where(labels_up == fid)
        if len(xs) == 0:
            continue
        y0, y1 = max(0, int(ys.min()) - 4), min(h, int(ys.max()) + 5)
        x0, x1 = max(0, int(xs.min()) - 4), min(w, int(xs.max()) + 5)
        sub = labels_up[y0:y1, x0:x1] == fid
        sub = ndimage.binary_dilation(sub, iterations=4)
        sub = ndimage.binary_closing(sub, structure=np.ones((17, 15)))
        sub = ndimage.binary_fill_holes(sub)
        excl1[y0:y1, x0:x1] |= sub

    # Exclude nearby non-background-hue accessories (e.g. Volcana's flame, Shining Knight's helmet)
    excl1 |= (bg_err > 22) & (dist_up <= 14.0)
    title_y = int(round(68 * sy))
    title_x0 = int(round(442 * sx))
    title_x1 = int(round(582 * sx))
    footer_y = int(round(664 * sy))
    excl1[:title_y, title_x0:title_x1] = True
    excl1[footer_y:, :] = True

    # Iteration 1: initial 2D starburst background estimate
    bg1 = cv2.inpaint(bgr_mid, excl1.astype(np.uint8) * 255, 9, cv2.INPAINT_TELEA)
    bg1 = cv2.GaussianBlur(bg1, (0, 0), 3.5)
    bg1_rgb = cv2.cvtColor(bg1, cv2.COLOR_BGR2RGB).astype(np.float32)
    L_bg1 = 0.299 * bg1_rgb[:, :, 0] + 0.587 * bg1_rgb[:, :, 1] + 0.114 * bg1_rgb[:, :, 2]
    diff1 = np.linalg.norm(rgb - bg1_rgb, axis=2)

    # Catch deep concave dark-blue bites missed in Pass 1 (Row 9 Superman & Blue-Cape Batman capes/arms)
    yy = np.arange(h)[:, None]
    missed_dark = (diff1 > 16) & (L_rgb < L_bg1 - 8) & (dist_up <= 24.0)
    very_dark_bottom = (L_rgb < 118) & (dist_up <= 26.0) & (yy > int(round(580 * sy)))
    excl2 = excl1 | ndimage.binary_dilation(missed_dark | very_dark_bottom, iterations=6)

    # Iteration 2: clean uncontaminated HD 2D starburst background plate
    bg2 = cv2.inpaint(bgr_mid, excl2.astype(np.uint8) * 255, 12, cv2.INPAINT_TELEA)
    bg2 = cv2.GaussianBlur(bg2, (0, 0), 4.0)
    bg2_rgb = cv2.cvtColor(bg2, cv2.COLOR_BGR2RGB).astype(np.float32)

    local_diff = np.linalg.norm(rgb - bg2_rgb, axis=2)
    L_bg = 0.299 * bg2_rgb[:, :, 0] + 0.587 * bg2_rgb[:, :, 1] + 0.114 * bg2_rgb[:, :, 2]
    dL = L_rgb - L_bg

    # Razor-sharp HD foreground mask directly against local 2D starburst background:
    #  - Darker / neutral-to-dark pixels vs local 2D bg (zero white outer glow or bright ray bleed)
    #  - Colored pixels diverging from both local bg and the blue-white background manifold
    #  - Crisp bright/white figure pixels (stops cleanly before soft white starburst rays)
    fg_hd = (
        ((local_diff > 20) & (dL < 8))
        | ((local_diff > 24) & (bg_err > 12))
        | (local_diff > 44)
    )
    fg_hd[:title_y, title_x0:title_x1] = False
    fg_hd[int(round(668 * sy)) :, :] = False

    # Prune any tiny edge sliver that Pass-1's straight vertical cut accidentally clipped from a neighbor
    # across a background gap (e.g. Dark-Blue Superman's elbow clipped into Red Superman's Pass-1 box):
    # intersect each seed with fg_hd and keep only its main connected core(s) (>= 22% of its largest component).
    clean_seeds = np.zeros((h, w), dtype=np.uint16)
    for fid in range(1, max_id + 1):
        ys, xs = np.where(seeds == fid)
        if len(xs) == 0:
            continue
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        sub = (seeds[y0:y1, x0:x1] == fid) & fg_hd[y0:y1, x0:x1]
        if sub.sum() < 25:
            sub = seeds[y0:y1, x0:x1] == fid
        clbl, cn = ndimage.label(sub)
        if cn > 1:
            csz = np.bincount(clbl.ravel())
            csz[0] = 0
            keep = csz >= max(30, int(csz.max() * 0.22))
            keep[0] = False
            sub = keep[clbl]
        clean_seeds[y0:y1, x0:x1][sub] = fid
    seeds = clean_seeds
    fg_hd |= seeds > 0

    # Keep components connected to Pass-1 cores OR nearby colorful accessories (Volcana's flame, helmet, etc.)
    lbl_c, _ = ndimage.label(fg_hd)
    touched = np.unique(lbl_c[seeds > 0])
    touched = touched[touched > 0]
    accessory_seed = (seeds == 0) & (bg_err > 22) & (local_diff > 30) & (dist_up <= 12.0)
    acc_ids = np.unique(lbl_c[accessory_seed])
    acc_ids = acc_ids[acc_ids > 0]
    valid_c = np.isin(lbl_c, np.union1d(touched, acc_ids))

    # Assign every HD foreground pixel WITHOUT jumping across empty background gaps:
    #  1) First grow Pass-1 seeds geodesically INSIDE fg_hd (so a neighbor can never steal an arm/cape across sky!)
    #  2) Then attach any remaining detached accessory components WHOLE (e.g. Starro, Volcana's flame, Shining Knight's helmet)
    #     to their single closest figure in the same row band so no accessory is ever cut in half.
    y_grid = np.broadcast_to(yy, (h, w))
    labels_hd = seeds.copy()
    struct3 = np.ones((3, 3), dtype=bool)
    for _ in range(60):
        frontier = valid_c & (labels_hd == 0)
        if not frontier.any():
            break
        grown = ndimage.maximum_filter(labels_hd, footprint=struct3)
        step = frontier & (grown > 0)
        if not step.any():
            break
        ok_band = (y_grid >= fid_yband[grown, 0]) & (y_grid < fid_yband[grown, 1])
        step &= ok_band
        if not step.any():
            break
        labels_hd[step] = grown[step]

    # Attach each remaining detached accessory component as a complete unit to its nearest figure
    rem = valid_c & (labels_hd == 0)
    if rem.any():
        dist_s, (iy_s, ix_s) = ndimage.distance_transform_edt(labels_hd == 0, return_indices=True)
        rlbl, rn = ndimage.label(rem)
        for cid in range(1, rn + 1):
            comp = rlbl == cid
            ys_c, xs_c = np.where(comp)
            if len(xs_c) < 12:
                continue
            d_vals = dist_s[ys_c, xs_c]
            k_min = int(np.argmin(d_vals))
            if d_vals[k_min] > 22.0:
                continue
            by, bx = int(ys_c[k_min]), int(xs_c[k_min])
            target_fid = int(labels_hd[iy_s[by, bx], ix_s[by, bx]])
            if target_fid == 0:
                continue
            cy = float(ys_c.mean())
            if fid_yband[target_fid, 0] <= cy < fid_yband[target_fid, 1]:
                labels_hd[comp] = target_fid

    # Per-figure micro-gap closing + interior hole fill (never overwrites neighboring figures)
    for fid in range(1, max_id + 1):
        ys, xs = np.where(labels_hd == fid)
        if len(xs) == 0:
            continue
        y0, y1 = max(0, int(ys.min()) - 2), min(h, int(ys.max()) + 3)
        x0, x1 = max(0, int(xs.min()) - 2), min(w, int(xs.max()) + 3)
        sub = labels_hd[y0:y1, x0:x1] == fid
        solid = ndimage.binary_fill_holes(ndimage.binary_closing(sub, structure=np.ones((5, 5))))
        fill = solid & ~sub & (labels_hd[y0:y1, x0:x1] == 0)
        labels_hd[y0:y1, x0:x1][fill] = fid

    return labels_hd, bg2


def upscale_smooth_labels(labels_mid, out_w, out_h):
    """Upscale 1800x1242 HD silhouettes to full native 3600x2484 with silky anti-aliased edges."""
    hm, wm = labels_mid.shape
    sx = out_w / float(wm)
    sy = out_h / float(hm)
    labels_full = np.zeros((out_h, out_w), dtype=np.uint16)
    alpha_full = np.zeros((out_h, out_w), dtype=np.uint8)
    best_cov = np.zeros((out_h, out_w), dtype=np.float32)

    ids = [int(i) for i in np.unique(labels_mid) if i > 0]
    for fid in ids:
        ys, xs = np.where(labels_mid == fid)
        if len(xs) == 0:
            continue
        pad = 4
        y0 = max(0, int(ys.min()) - pad)
        y1 = min(hm, int(ys.max()) + pad + 1)
        x0 = max(0, int(xs.min()) - pad)
        x1 = min(wm, int(xs.max()) + pad + 1)

        Y0, Y1 = int(round(y0 * sy)), int(round(y1 * sy))
        X0, X1 = int(round(x0 * sx)), int(round(x1 * sx))

        local = (labels_mid[y0:y1, x0:x1] == fid).astype(np.float32)
        up = cv2.resize(local, (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_CUBIC)
        soft = cv2.GaussianBlur(np.clip(up, 0.0, 1.0), (0, 0), 1.0)
        cov = np.clip((soft - 0.25) / 0.50, 0.0, 1.0)
        cov = cov * cov * (3.0 - 2.0 * cov)

        cur_best = best_cov[Y0:Y1, X0:X1]
        take = (cov > 0.04) & (cov > cur_best)
        labels_full[Y0:Y1, X0:X1][take] = fid
        cur_best[take] = cov[take]
        alpha_full[Y0:Y1, X0:X1][take] = np.round(cov[take] * 255).astype(np.uint8)

    union_up = cv2.resize((labels_mid > 0).astype(np.float32), (out_w, out_h), interpolation=cv2.INTER_CUBIC)
    union_soft = cv2.GaussianBlur(np.clip(union_up, 0.0, 1.0), (0, 0), 1.0)
    union_cov = np.clip((union_soft - 0.25) / 0.50, 0.0, 1.0)
    union_cov = union_cov * union_cov * (3.0 - 2.0 * union_cov)
    union_u8 = np.round(union_cov * 255).astype(np.uint8)

    has_label = labels_full > 0
    alpha_full[has_label] = np.maximum(alpha_full[has_label], union_u8[has_label])
    return labels_full, alpha_full, union_u8


def catmull_rom_to_bezier_path(pts):
    """Convert a closed 2D point loop into a smooth cubic Bezier SVG path string."""
    n = len(pts)
    if n < 3:
        return ""
    parts = [f"M{pts[0][0]:.1f} {pts[0][1]:.1f}"]
    tension = 6.0
    for i in range(n):
        p0 = pts[(i - 1) % n]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        p3 = pts[(i + 2) % n]
        c1x = p1[0] + (p2[0] - p0[0]) / tension
        c1y = p1[1] + (p2[1] - p0[1]) / tension
        c2x = p2[0] - (p3[0] - p1[0]) / tension
        c2y = p2[1] - (p3[1] - p1[1]) / tension
        parts.append(f"C{c1x:.1f} {c1y:.1f} {c2x:.1f} {c2y:.1f} {p2[0]:.1f} {p2[1]:.1f}")
    parts.append("Z")
    return "".join(parts)


def resample_closed_contour(pts, step=11.0):
    """Resample a closed contour at uniform arc-length intervals so Bezier tension stays perfectly even."""
    pts = np.asarray(pts, dtype=np.float32)
    closed = np.vstack([pts, pts[0:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    total_len = float(seg.sum())
    if total_len < 20:
        return pts
    count = max(16, int(round(total_len / step)))
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    targets = np.linspace(0.0, total_len, count, endpoint=False)
    out = np.empty((count, 2), dtype=np.float32)
    idx = 0
    for k, t in enumerate(targets):
        while idx < len(seg) - 1 and cum[idx + 1] < t:
            idx += 1
        span = max(seg[idx], 1e-5)
        u = (t - cum[idx]) / span
        out[k] = closed[idx] * (1.0 - u) + closed[idx + 1] * u
    for _ in range(2):
        prev_p = np.roll(out, 1, axis=0)
        next_p = np.roll(out, -1, axis=0)
        out = 0.5 * out + 0.25 * (prev_p + next_p)
    return out


def build_vector_contours(labels_mid, out_w, out_h):
    """Generate smooth die-cut outer vector paths directly from the 1800x1242 HD silhouettes scaled to 3600x2484."""
    hm, wm = labels_mid.shape
    sx = out_w / float(wm)
    sy = out_h / float(hm)
    contours_map = {}
    figures_meta = []
    ids = [int(i) for i in np.unique(labels_mid) if i > 0]

    for fid in ids:
        ys, xs = np.where(labels_mid == fid)
        if len(xs) == 0:
            continue
        pad = 22
        y0 = max(0, int(ys.min()) - pad)
        y1 = min(hm, int(ys.max()) + pad + 1)
        x0 = max(0, int(xs.min()) - pad)
        x1 = min(wm, int(xs.max()) + pad + 1)

        local = (labels_mid[y0:y1, x0:x1] == fid).astype(np.uint8)
        local = ndimage.binary_fill_holes(local).astype(np.uint8)

        dist_out = cv2.distanceTransform(1 - local, cv2.DIST_L2, 5)
        dist_in = cv2.distanceTransform(local, cv2.DIST_L2, 5)
        sdf = dist_out - dist_in
        sdf_smooth = cv2.GaussianBlur(sdf, (0, 0), 2.8)

        # Offset slightly OUTSIDE the figure (4.2px at 1800x1242 == 8.4px at 3600x2484)
        expanded = (sdf_smooth <= 4.2).astype(np.uint8)
        expanded = ndimage.binary_fill_holes(expanded).astype(np.uint8)

        found, _ = cv2.findContours(expanded, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        path_parts = []
        for cnt in found:
            if cv2.contourArea(cnt) < 60:
                continue
            pts = cnt[:, 0, :].astype(np.float32)
            pts[:, 0] = (pts[:, 0] + x0) * sx
            pts[:, 1] = (pts[:, 1] + y0) * sy
            uniform = resample_closed_contour(pts, step=11.0)
            path_parts.append(catmull_rom_to_bezier_path(uniform))

        if not path_parts:
            continue

        contours_map[str(fid)] = "".join(path_parts)
        figures_meta.append(
            {
                "id": fid,
                "x": int(round(xs.min() * sx)),
                "y": int(round(ys.min() * sy)),
                "w": int(round((xs.max() - xs.min() + 1) * sx)),
                "h": int(round((ys.max() - ys.min() + 1) * sy)),
            }
        )

    return contours_map, figures_meta


def build_ghost_full(poster_bgr, union_u8, bg_plate_mid):
    """Build the 3600x2484 uncollected ghost poster with clean 2D background plate and anti-aliased edges."""
    rgb = cv2.cvtColor(poster_bgr, cv2.COLOR_BGR2RGB).astype(np.float32)
    h, w = rgb.shape[:2]

    bg_up = cv2.resize(bg_plate_mid, (w, h), interpolation=cv2.INTER_CUBIC)
    plate = cv2.cvtColor(bg_up, cv2.COLOR_BGR2RGB).astype(np.float32)

    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    gray = np.repeat(luma[:, :, None], 3, axis=2)
    washed = rgb * 0.10 + gray * 0.90
    faded = washed * 0.30 + plate * 0.70

    cov = (union_u8.astype(np.float32) / 255.0)[..., None]
    ghost = faded * cov + rgb * (1.0 - cov)
    return Image.fromarray(np.clip(ghost, 0, 255).astype(np.uint8))


def main():
    bgr_full = cv2.imread(SOURCE)
    if bgr_full is None:
        raise SystemExit(f"Missing {SOURCE}")
    out_h, out_w = bgr_full.shape[:2]
    print(f"1/5 Loaded native master poster: {out_w}x{out_h}")

    # Pass 1 at 1024x706 to cleanly split all 231 individual figure IDs
    bgr_1x = cv2.resize(bgr_full, (PASS1_W, PASS1_H), interpolation=cv2.INTER_AREA)
    print("2/5 Pass-1 splitting across all 9 rows...")
    fg_1x, _ = detect_foreground_1x(bgr_1x)
    labels_p1, boxes_1x = build_labels_1x(fg_1x)
    print(f"    Pass-1 found {len(boxes_1x)} figures")

    # Pass 2 directly on half-resolution HD (1800x1242) for razor-sharp silhouettes
    mid_w, mid_h = out_w // 2, out_h // 2
    bgr_mid = cv2.resize(bgr_full, (mid_w, mid_h), interpolation=cv2.INTER_AREA)
    print(f"3/5 Pass-2 HD refinement at {mid_w}x{mid_h} with 2D starburst background subtraction...")
    labels_mid, bg_plate_mid = refine_labels_hd(bgr_mid, labels_p1, boxes_1x)
    print(f"    Refined {len(np.unique(labels_mid)) - 1} figures at {mid_w}x{mid_h}")

    print(f"4/5 Building full {out_w}x{out_h} masks, ghost poster, and smooth vector contours...")
    labels_full, alpha_full, union_u8 = upscale_smooth_labels(labels_mid, out_w, out_h)
    ghost = build_ghost_full(bgr_full, union_u8, bg_plate_mid)
    contours_map, figures_meta = build_vector_contours(labels_mid, out_w, out_h)

    print("5/5 Writing Ultra-HD assets...")
    # Keep the native 3600x2484 master image untouched for 100% original sharpness
    shutil.copyfile(SOURCE, "public/poster.jpg")
    ghost.save("public/ghost.jpg", quality=93, subsampling=0, optimize=True)

    # Pack full 3600x2484 labels (uint16) + alpha (uint8) into a single tiny lossless RGB PNG
    mask_rgb = np.empty((out_h, out_w, 3), dtype=np.uint8)
    mask_rgb[:, :, 0] = (labels_full & 0xFF).astype(np.uint8)
    mask_rgb[:, :, 1] = ((labels_full >> 8) & 0xFF).astype(np.uint8)
    mask_rgb[:, :, 2] = alpha_full
    Image.fromarray(mask_rgb, mode="RGB").save("public/mask.png", optimize=True)

    with open("public/contours.json", "w") as f:
        json.dump({"width": out_w, "height": out_h, "paths": contours_map}, f, separators=(",", ":"))
    with open("public/figures.json", "w") as f:
        json.dump({"width": out_w, "height": out_h, "count": len(figures_meta), "figures": figures_meta}, f)

    print(f"Done! {len(figures_meta)} figures, {len(contours_map)} vector contours at {out_w}x{out_h}")


if __name__ == "__main__":
    main()
