const IMG_SIZE = 64;
const EMBED = 64;
const SCALE = 4194304;
const ROUND_BIAS = 2097152;
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_UPLOAD_DIM = 1024;
const DIRECT_UPLOAD_MAX_BYTES = 512 * 1024;
const DIRECT_UPLOAD_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const JPEG_QUALITY = 0.9;

const state = {
  meta: null,
  weights: null,
  prototypes: null,
  ready: null,
};

const varietyText = document.querySelector("#varieties");
const drop = document.querySelector(".drop");
const cameraInput = document.querySelector("#camera");
const cameraLabel = document.querySelector("#camera-label");
const fileInput = document.querySelector("#file");
const fileLabel = document.querySelector("#file-label");
const exampleButton = document.querySelector("#example");
const preview = document.querySelector("#preview");
const statusText = document.querySelector("#status");
const errorText = document.querySelector("#error");
const resultBox = document.querySelector("#result");
let busy = false;

function sinc(x) {
  if (x === 0) {
    return 1;
  }
  const z = x * Math.PI;
  return Math.sin(z) / z;
}

function lanczosFilter(x) {
  if (x >= -3 && x < 3) {
    return sinc(x) * sinc(x / 3);
  }
  return 0;
}

function clip8(value) {
  const pixel = Math.floor(value / SCALE);
  if (pixel < 0) {
    return 0;
  }
  if (pixel > 255) {
    return 255;
  }
  return pixel;
}

function precompute(inSize, outSize) {
  const scale = inSize / outSize;
  const filterscale = scale >= 1 ? scale : 1;
  const support = 3 * filterscale;
  const inv = 1 / filterscale;
  const bounds = new Int32Array(outSize * 2);
  const kernels = [];
  for (let xx = 0; xx < outSize; xx += 1) {
    const center = (xx + 0.5) * scale;
    let xmin = Math.trunc(center - support + 0.5);
    if (xmin < 0) {
      xmin = 0;
    }
    let xmax = Math.trunc(center + support + 0.5);
    if (xmax > inSize) {
      xmax = inSize;
    }
    const count = xmax - xmin;
    const kernel = new Int32Array(count);
    let weightSum = 0;
    const raw = new Float64Array(count);
    for (let x = 0; x < count; x += 1) {
      const weight = lanczosFilter((x + xmin - center + 0.5) * inv);
      raw[x] = weight;
      weightSum += weight;
    }
    if (weightSum !== 0) {
      for (let x = 0; x < count; x += 1) {
        const weight = raw[x] / weightSum;
        kernel[x] = weight < 0 ? Math.trunc(-0.5 + weight * SCALE) : Math.trunc(0.5 + weight * SCALE);
      }
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = count;
    kernels.push(kernel);
  }
  return { bounds, kernels };
}

function resampleHorizontal(src, width, height, bounds, kernels) {
  const outWidth = kernels.length;
  const out = new Uint8Array(height * outWidth * 3);
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 3;
    const destRow = y * outWidth * 3;
    for (let xx = 0; xx < outWidth; xx += 1) {
      const xmin = bounds[xx * 2];
      const count = bounds[xx * 2 + 1];
      const kernel = kernels[xx];
      const base = row + xmin * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = ROUND_BIAS;
        for (let tap = 0; tap < count; tap += 1) {
          sum += src[base + tap * 3 + channel] * kernel[tap];
        }
        out[destRow + xx * 3 + channel] = clip8(sum);
      }
    }
  }
  return out;
}

function resampleVertical(src, width, height, bounds, kernels) {
  const outHeight = kernels.length;
  const out = new Uint8Array(outHeight * width * 3);
  for (let yy = 0; yy < outHeight; yy += 1) {
    const ymin = bounds[yy * 2];
    const count = bounds[yy * 2 + 1];
    const kernel = kernels[yy];
    const destRow = yy * width * 3;
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = ROUND_BIAS;
        for (let tap = 0; tap < count; tap += 1) {
          sum += src[((ymin + tap) * width + x) * 3 + channel] * kernel[tap];
        }
        out[destRow + x * 3 + channel] = clip8(sum);
      }
    }
  }
  return out;
}

// Same Lanczos resize Pillow uses, including the horizontal-or-vertical pass order.
function resizeLanczos(src, width, height, outWidth, outHeight) {
  const needHorizontal = outWidth !== width;
  const needVertical = outHeight !== height;
  const horizontalFirst = !((height - outHeight) > 0 && (height - outHeight) > (width - outWidth) * 2);
  if (horizontalFirst) {
    let vertical = null;
    if (needHorizontal || needVertical) {
      vertical = precompute(height, outHeight);
    }
    if (needHorizontal) {
      let y0 = 0;
      let y1 = height;
      if (vertical) {
        y0 = vertical.bounds[0];
        const last = outHeight - 1;
        y1 = vertical.bounds[last * 2] + vertical.bounds[last * 2 + 1];
        if (y0 !== 0) {
          for (let i = 0; i < outHeight; i += 1) {
            vertical.bounds[i * 2] -= y0;
          }
        }
      }
      const horizontal = precompute(width, outWidth);
      const cropped = src.subarray(y0 * width * 3, y1 * width * 3);
      src = resampleHorizontal(cropped, width, y1 - y0, horizontal.bounds, horizontal.kernels);
      width = outWidth;
      height = y1 - y0;
    }
    if (needVertical) {
      src = resampleVertical(src, width, height, vertical.bounds, vertical.kernels);
    }
    return src;
  }
  if (needVertical) {
    const vertical = precompute(height, outHeight);
    src = resampleVertical(src, width, height, vertical.bounds, vertical.kernels);
    height = outHeight;
  }
  if (needHorizontal) {
    const horizontal = precompute(width, outWidth);
    src = resampleHorizontal(src, width, height, horizontal.bounds, horizontal.kernels);
  }
  return src;
}

function padToSquare(pixels, width, height) {
  const side = Math.max(width, height);
  if (side === width && side === height) {
    return pixels;
  }
  const out = new Uint8Array(side * side * 3);
  out.fill(255);
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  for (let y = 0; y < height; y += 1) {
    const from = y * width * 3;
    const to = ((y + top) * side + left) * 3;
    out.set(pixels.subarray(from, from + width * 3), to);
  }
  return out;
}

function conv3(input, channels, size, weight, bias) {
  const padded = size + 2;
  const source = new Float32Array(channels * padded * padded);
  for (let channel = 0; channel < channels; channel += 1) {
    const inBase = channel * size * size;
    const outBase = channel * padded * padded;
    for (let y = 0; y < size; y += 1) {
      source.set(input.subarray(inBase + y * size, inBase + (y + 1) * size), outBase + (y + 1) * padded + 1);
    }
  }
  const outChannels = 64;
  const out = new Float32Array(outChannels * size * size);
  for (let oc = 0; oc < outChannels; oc += 1) {
    const biasValue = bias[oc];
    const weightBase = oc * channels * 9;
    const outBase = oc * size * size;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        let sum = biasValue;
        for (let channel = 0; channel < channels; channel += 1) {
          const pixel = channel * padded * padded + (y + 1) * padded + (x + 1);
          const kernel = weightBase + channel * 9;
          sum += source[pixel - padded - 1] * weight[kernel]
            + source[pixel - padded] * weight[kernel + 1]
            + source[pixel - padded + 1] * weight[kernel + 2]
            + source[pixel - 1] * weight[kernel + 3]
            + source[pixel] * weight[kernel + 4]
            + source[pixel + 1] * weight[kernel + 5]
            + source[pixel + padded - 1] * weight[kernel + 6]
            + source[pixel + padded] * weight[kernel + 7]
            + source[pixel + padded + 1] * weight[kernel + 8];
        }
        out[outBase + y * size + x] = sum;
      }
    }
  }
  return out;
}

function relu(values) {
  for (let i = 0; i < values.length; i += 1) {
    if (values[i] < 0) {
      values[i] = 0;
    }
  }
}

function maxPool(input, size) {
  const outSize = size >> 1;
  const out = new Float32Array(64 * outSize * outSize);
  for (let channel = 0; channel < 64; channel += 1) {
    const inBase = channel * size * size;
    const outBase = channel * outSize * outSize;
    for (let y = 0; y < outSize; y += 1) {
      for (let x = 0; x < outSize; x += 1) {
        const index = inBase + (y * 2) * size + x * 2;
        let best = input[index];
        const right = input[index + 1];
        const down = input[index + size];
        const downRight = input[index + size + 1];
        if (right > best) best = right;
        if (down > best) best = down;
        if (downRight > best) best = downRight;
        out[outBase + y * outSize + x] = best;
      }
    }
  }
  return out;
}

function embed(nchw) {
  const { layers, fcWeight, fcBias } = state.weights;
  let values = nchw;
  let channels = 3;
  let size = IMG_SIZE;
  for (const layer of layers) {
    values = conv3(values, channels, size, layer.weight, layer.bias);
    relu(values);
    values = maxPool(values, size);
    channels = 64;
    size >>= 1;
  }
  const pooled = new Float32Array(EMBED);
  const area = size * size;
  for (let channel = 0; channel < EMBED; channel += 1) {
    let sum = 0;
    const base = channel * area;
    for (let i = 0; i < area; i += 1) {
      sum += values[base + i];
    }
    pooled[channel] = sum / area;
  }
  const embedding = new Float32Array(EMBED);
  for (let row = 0; row < EMBED; row += 1) {
    let sum = fcBias[row];
    const base = row * EMBED;
    for (let col = 0; col < EMBED; col += 1) {
      sum += fcWeight[base + col] * pooled[col];
    }
    embedding[row] = sum;
  }
  return embedding;
}

function roundTo(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function scoreEmbedding(embedding) {
  const names = state.meta.class_names;
  const labels = state.meta.display_names;
  const prototypes = state.prototypes;
  const distances = [];
  for (let variety = 0; variety < names.length; variety += 1) {
    let sum = 0;
    const base = variety * EMBED;
    for (let i = 0; i < EMBED; i += 1) {
      const delta = prototypes[base + i] - embedding[i];
      sum += delta * delta;
    }
    distances.push(sum);
  }
  const order = distances.map((distance, index) => index).sort((a, b) => distances[a] - distances[b]);
  const weights = distances.map((distance) => Math.exp(-distance));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const ranking = order.map((index) => ({
    id: names[index],
    name: labels[index],
    distance: roundTo(distances[index], 3),
    score: roundTo(weights[index] / weightTotal, 4),
  }));
  const nearest = distances[order[0]];
  const threshold = state.meta.threshold;
  const accepted = nearest <= threshold;
  const name = labels[order[0]];
  return {
    is_apple: accepted,
    variety: accepted ? name : null,
    distance: roundTo(nearest, 3),
    threshold: roundTo(threshold, 3),
    ranking,
    message: accepted
      ? `This looks like a ${name} apple.`
      : `This is farther from every variety than the training apples are. The nearest variety is ${name}, and that call is not accepted.`,
  };
}

function prepare(imageData) {
  const { width, height, data } = imageData;
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = data[i];
    rgb[j + 1] = data[i + 1];
    rgb[j + 2] = data[i + 2];
  }
  const side = Math.max(width, height);
  const square = padToSquare(rgb, width, height);
  const resized = resizeLanczos(square, side, side, IMG_SIZE, IMG_SIZE);
  const nchw = new Float32Array(3 * IMG_SIZE * IMG_SIZE);
  const plane = IMG_SIZE * IMG_SIZE;
  for (let i = 0; i < plane; i += 1) {
    nchw[i] = resized[i * 3] / 255;
    nchw[plane + i] = resized[i * 3 + 1] / 255;
    nchw[plane * 2 + i] = resized[i * 3 + 2] / 255;
  }
  return nchw;
}

function jpegFilename(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) {
    return "photo.jpg";
  }
  const base = trimmed.replace(/\.[^.]+$/, "");
  return `${base || "photo"}.jpg`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to decode image"));
    };
    image.src = url;
  });
}

// Large phone photos are resized and saved as JPEG before scoring, same as the class page.
async function prepareUpload(file) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    return file;
  }
  let image;
  try {
    image = await loadImage(file);
  } catch {
    return file;
  }
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) {
    return file;
  }
  const fileType = (file.type || "").toLowerCase();
  if (
    DIRECT_UPLOAD_TYPES.has(fileType) &&
    file.size <= DIRECT_UPLOAD_MAX_BYTES &&
    width <= MAX_UPLOAD_DIM &&
    height <= MAX_UPLOAD_DIM
  ) {
    return file;
  }
  const scale = Math.min(1, MAX_UPLOAD_DIM / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  const blob = await new Promise((resolve) => {
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
  });
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) {
    return file;
  }
  return new File([blob], jpegFilename(file.name), { type: "image/jpeg" });
}

async function decodeFile(file) {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return image;
}

function takeFloats(view, offset, count) {
  return view.subarray(offset, offset + count);
}

function loadWeights(buffer) {
  const data = new Float32Array(buffer);
  let offset = 0;
  const layers = [];
  const shapes = [
    [64, 3],
    [64, 64],
    [64, 64],
    [64, 64],
  ];
  for (const [outChannels, inChannels] of shapes) {
    const weightCount = outChannels * inChannels * 9;
    layers.push({
      weight: takeFloats(data, offset, weightCount),
      bias: takeFloats(data, offset + weightCount, outChannels),
    });
    offset += weightCount + outChannels;
  }
  state.weights = {
    layers,
    fcWeight: takeFloats(data, offset, EMBED * EMBED),
    fcBias: takeFloats(data, offset + EMBED * EMBED, EMBED),
  };
}

async function loadModel() {
  const [metaResponse, encoderResponse, prototypeResponse] = await Promise.all([
    fetch("model/meta.json"),
    fetch("model/encoder.bin"),
    fetch("model/prototypes.bin"),
  ]);
  if (!metaResponse.ok || !encoderResponse.ok || !prototypeResponse.ok) {
    throw new Error("The model files could not be loaded.");
  }
  state.meta = await metaResponse.json();
  loadWeights(await encoderResponse.arrayBuffer());
  state.prototypes = new Float32Array(await prototypeResponse.arrayBuffer());
  varietyText.textContent = `${state.meta.display_names.join(", ")}.`;
}

function clearResult() {
  errorText.hidden = true;
  errorText.textContent = "";
  resultBox.hidden = true;
  resultBox.innerHTML = "";
}

function showError(message) {
  statusText.hidden = true;
  errorText.hidden = false;
  errorText.textContent = message;
  resultBox.hidden = true;
}

function showResult(found) {
  statusText.hidden = true;
  const title = found.is_apple ? found.variety : "Not one of the seven varieties";
  const rows = found.ranking.map((row) => `
    <li>
      <span class="name">${row.name}</span>
      <span class="track"><span class="fill" style="width:${row.score * 100}%"></span></span>
      <span class="score">${row.score}</span>
    </li>`).join("");
  resultBox.hidden = false;
  resultBox.innerHTML = `
    <h2>${title}</h2>
    <p>${found.message}</p>
    <p class="distance">Nearest distance ${found.distance}. A photo is accepted at or below ${found.threshold}.</p>
    <ol>${rows}</ol>`;
}

function setBusy(isBusy) {
  busy = isBusy;
  cameraInput.disabled = isBusy;
  fileInput.disabled = isBusy;
  exampleButton.disabled = isBusy;
  cameraLabel.classList.toggle("disabled", isBusy);
  fileLabel.classList.toggle("disabled", isBusy);
  exampleButton.classList.toggle("disabled", isBusy);
  statusText.hidden = !isBusy;
  if (isBusy) {
    statusText.textContent = "Checking the photo.";
  }
}

async function useFile(file) {
  if (busy) {
    return null;
  }
  clearResult();
  if (!file || file.size === 0) {
    showError("The file is empty.");
    return null;
  }
  if (file.type && !file.type.toLowerCase().startsWith("image/")) {
    showError("Upload a JPEG, PNG, or WebP image.");
    return null;
  }
  setBusy(true);
  try {
    await state.ready;
    const prepared = await prepareUpload(file);
    if (prepared.size > MAX_BYTES) {
      showError("The image is larger than 16 MB.");
      return null;
    }
    if (preview.src) {
      URL.revokeObjectURL(preview.src);
    }
    preview.hidden = false;
    preview.src = URL.createObjectURL(prepared);
    const image = await decodeFile(prepared);
    const found = scoreEmbedding(embed(prepare(image)));
    showResult(found);
    return found;
  } catch {
    showError("That file could not be read as an image.");
    return null;
  } finally {
    setBusy(false);
  }
}

drop.addEventListener("dragover", (event) => {
  event.preventDefault();
});

drop.addEventListener("drop", (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  if (file) {
    void useFile(file);
  }
});

function onPick(event) {
  const input = event.target;
  const file = input.files?.[0];
  input.value = "";
  if (file) {
    void useFile(file);
  }
}

cameraInput.addEventListener("change", onPick);
fileInput.addEventListener("change", onPick);

exampleButton.addEventListener("click", async () => {
  const response = await fetch("examples/braeburn.jpg");
  const blob = await response.blob();
  const file = new File([blob], "braeburn.jpg", { type: "image/jpeg" });
  void useFile(file);
});

state.ready = loadModel().catch(() => {
  varietyText.textContent = "the seven apple varieties in the project dataset.";
  showError("The model files could not be loaded.");
});
