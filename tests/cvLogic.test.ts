import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { mapRawLabelToRipeness } = await import(
  '../src/constants/ripenessConfig'
);
const {
  HuggingFaceInferenceService,
  parseHuggingFaceResponse,
  parseVlmChatResponse,
} = await import('../src/services/inference/huggingFaceService');
const { analyzeTomatoRgbaBuffer, classifyRgbToRipeness } = await import(
  '../src/services/inference/localCvService'
);
const { InferenceError } = await import('../src/services/inference/types');
const { formatConfidencePercent, projectBoxToContainer } = await import(
  '../src/utils/bboxGeometry'
);

test('mapRawLabelToRipeness handles all four classes and edge-case synonyms', () => {
  assert.equal(mapRawLabelToRipeness('unripe'), 'unripe');
  assert.equal(mapRawLabelToRipeness('raw'), 'unripe');
  assert.equal(mapRawLabelToRipeness('Green Tomato'), 'unripe');
  assert.equal(mapRawLabelToRipeness('immature'), 'unripe');

  assert.equal(mapRawLabelToRipeness('half-ripe'), 'half_ripe');
  assert.equal(mapRawLabelToRipeness('half_ripe'), 'half_ripe');
  assert.equal(mapRawLabelToRipeness('Semi-ripe'), 'half_ripe');
  assert.equal(mapRawLabelToRipeness('turning'), 'half_ripe');
  assert.equal(mapRawLabelToRipeness('breaker'), 'half_ripe');

  assert.equal(mapRawLabelToRipeness('ripe'), 'ripe');
  assert.equal(mapRawLabelToRipeness('Fully ripe'), 'ripe');
  assert.equal(mapRawLabelToRipeness('fully_ripened'), 'ripe');

  assert.equal(mapRawLabelToRipeness('overripe'), 'overripe');
  assert.equal(mapRawLabelToRipeness('over-ripe'), 'overripe');
  assert.equal(mapRawLabelToRipeness('rotten'), 'overripe');

  assert.equal(mapRawLabelToRipeness('background'), null);
  assert.equal(mapRawLabelToRipeness('   '), null);
});

test('parseHuggingFaceResponse parses object detection, filters confidence, and clamps boxes', () => {
  const prepared = { uri: 'file:///tomato.jpg', width: 800, height: 600 };
  const payload = [
    {
      label: 'Semi-ripe',
      score: 0.12,
      box: { xmin: 10, ymin: 10, xmax: 50, ymax: 50 },
    },
    {
      label: 'Fully ripe',
      score: 0.92,
      box: { xmin: -20, ymin: 30, xmax: 920, ymax: 640 },
    },
    {
      label: 'unripe',
      score: 0.65,
      box: { xmin: 400, ymin: 200, xmax: 520, ymax: 340 },
    },
  ];

  const result = parseHuggingFaceResponse(
    payload,
    prepared,
    'org/tomato-det',
    240
  );

  assert.equal(result.taskType, 'object-detection');
  assert.equal(result.primaryRipeness, 'ripe');
  assert.equal(result.primaryConfidence, 0.92);
  assert.equal(result.detections.length, 2);
  assert.deepEqual(result.detections[0]?.box, {
    xmin: 0,
    ymin: 30,
    xmax: 800,
    ymax: 600,
  });
});

test('parseHuggingFaceResponse parses image classification responses', () => {
  const prepared = { uri: 'file:///tomato.jpg', width: 640, height: 640 };
  const payload = [
    { label: 'ripe', score: 0.21 },
    { label: 'half_ripe', score: 0.78 },
  ];

  const result = parseHuggingFaceResponse(
    payload,
    prepared,
    'ParsaVictor/tomato-ripeness-classifier-yolo26s',
    180
  );

  assert.equal(result.taskType, 'image-classification');
  assert.equal(result.primaryRipeness, 'half_ripe');
  assert.equal(result.primaryConfidence, 0.78);
  assert.equal(result.detections.length, 2);
  assert.equal(result.detections[0]?.box, undefined);
});

test('parseHuggingFaceResponse throws UNRECOGNIZED_LABELS for empty or unknown labels', () => {
  const prepared = { uri: 'file:///tomato.jpg', width: 800, height: 600 };

  assert.throws(
    () => parseHuggingFaceResponse([], prepared, 'org/model', 100),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'UNRECOGNIZED_LABELS'
  );

  assert.throws(
    () =>
      parseHuggingFaceResponse(
        [{ label: 'apple', score: 0.95 }],
        prepared,
        'org/model',
        100
      ),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'UNRECOGNIZED_LABELS'
  );
});

test('HuggingFaceInferenceService retries on HTTP 503 Model is loading and succeeds on 200', async () => {
  let callCount = 0;
  const sleptMs: number[] = [];
  const progressEvents: { stage: string; attempt?: number; wait?: number }[] =
    [];

  const service = new HuggingFaceInferenceService({
    token: 'hf_test_token',
    modelId: 'org/tomato-model',
    apiStyle: 'hf-inference',
    maxRetries: 3,
    readImageBodyFn: async () => new Uint8Array([1, 2, 3]),
    sleepFn: async (ms) => {
      sleptMs.push(ms);
    },
    fetchFn: async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: 'Model org/tomato-model is currently loading',
            estimated_time: 12.2,
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify([{ label: 'rotten', score: 0.87 }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const result = await service.analyze(
    { uri: 'file:///tmp/tomato.jpg', width: 800, height: 600 },
    {
      onProgress: (event) => {
        progressEvents.push({
          stage: event.stage,
          attempt: event.attempt,
          wait: event.estimatedWaitSec,
        });
      },
    }
  );

  assert.equal(callCount, 2);
  assert.deepEqual(sleptMs, [13_000]);
  assert.ok(
    progressEvents.some(
      (event) =>
        event.stage === 'model_warming_up' &&
        event.attempt === 1 &&
        event.wait === 13
    )
  );
  assert.equal(result.primaryRipeness, 'overripe');
  assert.equal(result.primaryConfidence, 0.87);
});

test('HuggingFaceInferenceService maps 401, 404, and missing token errors cleanly', async () => {
  const noTokenService = new HuggingFaceInferenceService({
    token: '',
    modelId: 'org/tomato-model',
  });
  await assert.rejects(
    () =>
      noTokenService.analyze({ uri: 'file:///a.jpg', width: 400, height: 400 }),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'MISSING_TOKEN'
  );

  const unauthorizedService = new HuggingFaceInferenceService({
    token: 'hf_bad',
    modelId: 'org/tomato-model',
    apiStyle: 'hf-inference',
    readImageBodyFn: async () => new Uint8Array([1]),
    fetchFn: async () => new Response('Unauthorized', { status: 401 }),
  });
  await assert.rejects(
    () =>
      unauthorizedService.analyze({
        uri: 'file:///a.jpg',
        width: 400,
        height: 400,
      }),
    (err: unknown) => err instanceof InferenceError && err.code === 'UNAUTHORIZED'
  );

  const missingModelService = new HuggingFaceInferenceService({
    token: 'hf_ok',
    modelId: 'org/missing',
    apiStyle: 'hf-inference',
    readImageBodyFn: async () => new Uint8Array([1]),
    fetchFn: async () => new Response('Not Found', { status: 404 }),
  });
  await assert.rejects(
    () =>
      missingModelService.analyze({
        uri: 'file:///a.jpg',
        width: 400,
        height: 400,
      }),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'MODEL_UNAVAILABLE'
  );
});

test('projectBoxToContainer handles contain letterboxing for portrait and landscape images', () => {
  const portraitProjected = projectBoxToContainer(
    { xmin: 100, ymin: 200, xmax: 500, ymax: 600 },
    { width: 600, height: 800 },
    { width: 400, height: 400 }
  );
  assert.deepEqual(portraitProjected, {
    x: 100,
    y: 100,
    width: 200,
    height: 200,
  });

  const landscapeProjected = projectBoxToContainer(
    { xmin: 0, ymin: 0, xmax: 800, ymax: 400 },
    { width: 800, height: 400 },
    { width: 400, height: 600 }
  );
  assert.deepEqual(landscapeProjected, {
    x: 0,
    y: 200,
    width: 400,
    height: 200,
  });

  assert.equal(formatConfidencePercent(0.936), '94%');
  assert.equal(formatConfidencePercent(1.4), '100%');
});

test('parseVlmChatResponse extracts fenced JSON, scales bbox_1000, and rejects no-tomato images', () => {
  const prepared = {
    uri: 'file:///tomato.jpg',
    width: 800,
    height: 600,
    base64: 'AAAA',
  };

  const chatPayload = {
    choices: [
      {
        message: {
          content: [
            '```json',
            JSON.stringify({
              has_tomatoes: true,
              detections: [
                {
                  ripeness: 'unripe',
                  label: 'green_tomato',
                  confidence: 0.91,
                  bbox_1000: [250, 100, 750, 600],
                },
              ],
            }),
            '```',
          ].join('\n'),
        },
      },
    ],
  };

  const result = parseVlmChatResponse(
    chatPayload,
    prepared,
    'Qwen/Qwen3-VL-8B-Instruct',
    420
  );

  assert.equal(result.taskType, 'object-detection');
  assert.equal(result.primaryRipeness, 'unripe');
  assert.equal(result.primaryConfidence, 0.91);
  assert.deepEqual(result.detections[0]?.box, {
    xmin: 200,
    ymin: 60,
    xmax: 600,
    ymax: 360,
  });

  const noTomatoPayload = {
    choices: [
      {
        message: {
          content: JSON.stringify({ has_tomatoes: false, detections: [] }),
        },
      },
    ],
  };

  assert.throws(
    () =>
      parseVlmChatResponse(
        noTomatoPayload,
        prepared,
        'Qwen/Qwen3-VL-8B-Instruct',
        120
      ),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'UNRECOGNIZED_LABELS'
  );
});

test('HuggingFaceInferenceService works in router-vlm mode with 503 retry', async () => {
  let attempts = 0;
  let capturedBody = '';
  let capturedUrl = '';

  const service = new HuggingFaceInferenceService({
    token: 'hf_router_token',
    modelId: 'Qwen/Qwen3-VL-8B-Instruct',
    apiBaseUrl: 'https://router.huggingface.co/v1/chat/completions',
    sleepFn: async () => {},
    fetchFn: async (url, init) => {
      attempts += 1;
      capturedUrl = url;
      capturedBody = typeof init?.body === 'string' ? init.body : '';
      if (attempts === 1) {
        return new Response(
          JSON.stringify({ error: 'Loading', estimated_time: 4 }),
          { status: 503 }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  has_tomatoes: true,
                  detections: [
                    {
                      ripeness: 'ripe',
                      label: 'red_tomato',
                      confidence: 0.95,
                      bbox_1000: [100, 200, 900, 800],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      );
    },
  });

  const result = await service.analyze({
    uri: 'file:///tomato.jpg',
    width: 1000,
    height: 1000,
    base64: 'TESTBASE64',
  });

  assert.equal(attempts, 2);
  assert.equal(
    capturedUrl,
    'https://router.huggingface.co/v1/chat/completions'
  );
  assert.ok(capturedBody.includes('data:image/jpeg;base64,TESTBASE64'));
  assert.equal(result.primaryRipeness, 'ripe');
  assert.equal(result.primaryConfidence, 0.95);
});

function createSyntheticRgbaImage(
  width: number,
  height: number,
  bg: [number, number, number],
  tomatoBox?: {
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
    color: [number, number, number];
  }
): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const inTomato =
        tomatoBox &&
        x >= tomatoBox.xmin &&
        x < tomatoBox.xmax &&
        y >= tomatoBox.ymin &&
        y < tomatoBox.ymax;
      const [r, g, b] = inTomato ? tomatoBox.color : bg;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return data;
}

test('classifyRgbToRipeness classifies green, turning, red, overripe, and neutral pixels', () => {
  assert.equal(classifyRgbToRipeness(60, 175, 55), 'unripe');
  assert.equal(classifyRgbToRipeness(230, 150, 35), 'half_ripe');
  assert.equal(classifyRgbToRipeness(220, 35, 30), 'ripe');
  assert.equal(classifyRgbToRipeness(55, 14, 14), 'overripe');
  assert.equal(classifyRgbToRipeness(120, 130, 140), null);
  assert.equal(classifyRgbToRipeness(40, 100, 220), null);
});

test('analyzeTomatoRgbaBuffer detects synthetic tomato clusters and rejects background-only frames', () => {
  const w = 100;
  const h = 100;

  const greenRgba = createSyntheticRgbaImage(w, h, [180, 185, 195], {
    xmin: 25,
    ymin: 25,
    xmax: 75,
    ymax: 75,
    color: [65, 180, 50],
  });
  const greenResult = analyzeTomatoRgbaBuffer(greenRgba, w, h, 800, 800);
  assert.equal(greenResult.primaryRipeness, 'unripe');
  assert.ok(greenResult.primaryConfidence >= 0.8);
  assert.ok(greenResult.detections[0]?.box);
  assert.ok(greenResult.detections[0].box.xmin >= 150);
  assert.ok(greenResult.detections[0].box.xmax <= 660);

  const ripeRgba = createSyntheticRgbaImage(w, h, [200, 200, 200], {
    xmin: 30,
    ymin: 20,
    xmax: 70,
    ymax: 70,
    color: [225, 30, 28],
  });
  assert.equal(
    analyzeTomatoRgbaBuffer(ripeRgba, w, h, 800, 800).primaryRipeness,
    'ripe'
  );

  const halfRipeRgba = createSyntheticRgbaImage(w, h, [200, 200, 200], {
    xmin: 30,
    ymin: 30,
    xmax: 75,
    ymax: 75,
    color: [235, 155, 30],
  });
  assert.equal(
    analyzeTomatoRgbaBuffer(halfRipeRgba, w, h, 800, 800).primaryRipeness,
    'half_ripe'
  );

  const overripeRgba = createSyntheticRgbaImage(w, h, [200, 200, 200], {
    xmin: 30,
    ymin: 30,
    xmax: 75,
    ymax: 75,
    color: [56, 15, 15],
  });
  assert.equal(
    analyzeTomatoRgbaBuffer(overripeRgba, w, h, 800, 800).primaryRipeness,
    'overripe'
  );

  const emptyRgba = createSyntheticRgbaImage(w, h, [50, 90, 210]);
  assert.throws(
    () => analyzeTomatoRgbaBuffer(emptyRgba, w, h, 800, 800),
    (err: unknown) =>
      err instanceof InferenceError && err.code === 'UNRECOGNIZED_LABELS'
  );
});

test('HuggingFaceInferenceService allows empty token for local Python YOLO backend URL', async () => {
  let sentAuthHeader: string | undefined;
  let calledUrl = '';

  const localService = new HuggingFaceInferenceService({
    token: '',
    modelId: 'ParsaVictor/tomato-ripeness-yolo26',
    apiBaseUrl: 'http://localhost:8000/models',
    readImageBodyFn: async () => new Uint8Array([10, 20, 30]),
    fetchFn: async (url, init) => {
      calledUrl = url;
      const hdrs = init?.headers as Record<string, string> | undefined;
      sentAuthHeader = hdrs?.Authorization;
      return new Response(
        JSON.stringify([
          {
            label: 'raw',
            score: 0.91,
            box: { xmin: 50, ymin: 60, xmax: 320, ymax: 350 },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const res = await localService.analyze({
    uri: 'file:///tomato.jpg',
    width: 640,
    height: 480,
  });

  assert.equal(
    calledUrl,
    'http://localhost:8000/models/ParsaVictor/tomato-ripeness-yolo26'
  );
  assert.equal(sentAuthHeader, undefined);
  assert.equal(res.primaryRipeness, 'unripe');
  assert.equal(res.primaryConfidence, 0.91);
});
