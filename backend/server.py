from __future__ import annotations

import os
from contextlib import asynccontextmanager
from io import BytesIO
from typing import Any

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from huggingface_hub import hf_hub_download
from PIL import Image, ImageOps
from ultralytics import YOLO

HF_REPO_ID = "ParsaVictor/tomato-ripeness-yolo26"
DETECTOR_FILENAME = "weights/detector_yolo26s_best.pt"
CLASSIFIER_FILENAME = "weights/ripeness_yolo26s-cls_best.pt"
DETECTION_CONFIDENCE = 0.25
CROP_PADDING_RATIO = 0.10

models_state: dict[str, Any] = {
    "detector": None,
    "classifier": None,
}


def load_models() -> None:
    print(f"[TomatoVision] Завантажуємо ваги з Hugging Face ({HF_REPO_ID})...")
    det_path = hf_hub_download(repo_id=HF_REPO_ID, filename=DETECTOR_FILENAME)
    cls_path = hf_hub_download(repo_id=HF_REPO_ID, filename=CLASSIFIER_FILENAME)

    models_state["detector"] = YOLO(det_path)
    models_state["classifier"] = YOLO(cls_path)
    print(
        f"[TomatoVision] Моделі готові! Класи класифікатора: {models_state['classifier'].names}"
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_models()
    yield
    models_state["detector"] = None
    models_state["classifier"] = None


app = FastAPI(
    title="TomatoVision HF YOLO Backend",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def run_yolo_pipeline(raw_bytes: bytes) -> list[dict[str, Any]]:
    det_model: YOLO | None = models_state.get("detector")
    cls_model: YOLO | None = models_state.get("classifier")
    if det_model is None or cls_model is None:
        raise HTTPException(status_code=503, detail={"error": "Model is loading", "estimated_time": 5})

    try:
        pil_img = ImageOps.exif_transpose(Image.open(BytesIO(raw_bytes))).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image payload: {exc}") from exc

    rgb = np.asarray(pil_img)
    bgr = rgb[:, :, ::-1].copy()
    height, width = bgr.shape[:2]

    det_result = det_model.predict(bgr, conf=DETECTION_CONFIDENCE, verbose=False)[0]
    if det_result.boxes is None or len(det_result.boxes) == 0:
        return []

    xyxy_list = det_result.boxes.xyxy.cpu().tolist()
    detections: list[dict[str, Any]] = []

    for x1_f, y1_f, x2_f, y2_f in xyxy_list:
        box_w = max(1.0, x2_f - x1_f)
        box_h = max(1.0, y2_f - y1_f)
        pad_x = int(round(box_w * CROP_PADDING_RATIO))
        pad_y = int(round(box_h * CROP_PADDING_RATIO))

        cx1 = max(0, int(round(x1_f)) - pad_x)
        cy1 = max(0, int(round(y1_f)) - pad_y)
        cx2 = min(width, int(round(x2_f)) + pad_x)
        cy2 = min(height, int(round(y2_f)) + pad_y)

        if cx2 <= cx1 or cy2 <= cy1:
            continue

        crop = bgr[cy1:cy2, cx1:cx2]
        cls_result = cls_model.predict(crop, imgsz=160, verbose=False)[0]
        probs = cls_result.probs
        if probs is None:
            continue

        top1_idx = int(probs.top1)
        raw_label = str(cls_model.names[top1_idx])
        cls_conf = float(probs.top1conf)

        detections.append(
            {
                "label": raw_label,
                "score": round(cls_conf, 4),
                "box": {
                    "xmin": max(0, int(round(x1_f))),
                    "ymin": max(0, int(round(y1_f))),
                    "xmax": min(width, int(round(x2_f))),
                    "ymax": min(height, int(round(y2_f))),
                },
            }
        )

    detections.sort(key=lambda item: item["score"], reverse=True)
    return detections


@app.get("/health")
async def health() -> dict[str, Any]:
    cls_model: YOLO | None = models_state.get("classifier")
    return {
        "status": "ok",
        "repo": HF_REPO_ID,
        "loaded": models_state.get("detector") is not None and cls_model is not None,
        "classes": cls_model.names if cls_model is not None else {},
    }


@app.post("/analyze")
@app.post("/models/{model_id:path}")
async def analyze_image(request: Request, model_id: str = HF_REPO_ID) -> list[dict[str, Any]]:
    _ = model_id
    raw_bytes = await request.body()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Empty image body")
    return run_yolo_pipeline(raw_bytes)
