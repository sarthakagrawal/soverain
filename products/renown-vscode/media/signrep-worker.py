#!/usr/bin/env python3
"""Private local SignRep feature worker.

The extension installs SignRep source and its CC BY-NC-SA checkpoint outside the
VSIX after explicit user acceptance. This worker only loads that private copy;
it never downloads data or sends video over the network.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def load_runtime(model_root: Path):
    source_roots = sorted(model_root.glob("source/SignRep-*"))
    source_root = source_roots[0] if source_roots else model_root / "source"
    sys.path.insert(0, str(source_root))

    import cv2  # type: ignore
    import numpy as np  # type: ignore
    import torch  # type: ignore
    from augmentation.video.base_video_aug import Transformation  # type: ignore
    from models.final_models.FINAL_hiera_latent_model_head_v25_active import Model  # type: ignore

    checkpoint = model_root / "ckpt.pt"
    params = {
        "ckpt_dir": None,
        "backbone_params": {"drop_path_rate": 0.1, "num_cls_tokens": 0},
        "out_dim": 768,
        "mask_ratio": 0.0,
        "init_weights": False,
        "cls_head_name": "models.head_models.dict_head_v6_FINAL_thoughtful",
        "cls_head_params": {
            "latents_params": {"hidden_dim": 512, "out_dim": 384},
            "total_frames": 16,
            "projection_params": {
                "full_body_angles": {"hidden_dim": None, "output_dim": 22 * 2},
                "full_right_angles": {"hidden_dim": None, "output_dim": 41 * 2},
                "full_left_angles": {"hidden_dim": None, "output_dim": 41 * 2},
                "body_pose": {"hidden_dim": None, "output_dim": 61 * 3},
                "right_pose": {"hidden_dim": None, "output_dim": 21 * 3},
                "left_pose": {"hidden_dim": None, "output_dim": 21 * 3},
                "body_dist": {"hidden_dim": None, "output_dim": 12 * 22 * 3},
                "right_dist": {"hidden_dim": None, "output_dim": 5 * 11 * 3},
                "left_dist": {"hidden_dim": None, "output_dim": 5 * 11 * 3},
            },
        },
    }
    model = Model(**params)
    state = torch.load(str(checkpoint), map_location="cpu")
    model.load_state_dict(state["model"] if "model" in state else state, strict=False)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    model.to(device)
    model.eval()
    return cv2, np, torch, Transformation(), model, device


def read_frames(cv2, path: Path):
    capture = cv2.VideoCapture(str(path))
    frames = []
    while capture.isOpened():
        ok, frame = capture.read()
        if not ok:
            break
        frames.append(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
    capture.release()
    if not frames:
        raise ValueError("captured clip contains no decodable video frames")
    return frames


def embedding(runtime, path: Path):
    cv2, _np, torch, transform, model, device = runtime
    frames = transform.aug_video(read_frames(cv2, path))
    indices = torch.linspace(0, frames.shape[0] - 1, 16).round().long()
    frames = frames.index_select(0, indices)
    tensor = frames.unsqueeze(0).permute(0, 2, 1, 3, 4).to(device)
    with torch.no_grad():
        result = model(tensor)
    vector = result["features"][0]
    if vector.ndim > 1:
        vector = vector.mean(dim=0)
    vector = torch.nn.functional.normalize(vector.float(), dim=0)
    return vector.detach().cpu().tolist()


def emit(value):
    sys.stdout.write(json.dumps(value, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-root", required=True, type=Path)
    args = parser.parse_args()
    runtime = load_runtime(args.model_root)
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            request_id = int(request["id"])
            if request.get("command") != "embed":
                raise ValueError("unsupported command")
            vector = embedding(runtime, Path(request["path"]))
            emit({"id": request_id, "embedding": vector})
        except Exception as error:  # the extension records the failure locally
            emit({"id": request.get("id", -1) if isinstance(request, dict) else -1, "error": str(error)})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
