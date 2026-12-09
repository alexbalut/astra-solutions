const MAX_BYTES = 16 * 1024 * 1024;
const MAX_UPLOAD_DIM = 1024;
const DIRECT_UPLOAD_MAX_BYTES = 512 * 1024;
const DIRECT_UPLOAD_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const JPEG_QUALITY = 0.9;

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

// Large phone photos are resized before they are sent, same as the class page.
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

async function loadVarieties() {
  try {
    const response = await fetch("/api/varieties");
    if (!response.ok) {
      return;
    }
    const body = await response.json();
    const names = (body.varieties || []).map((row) => row.name).filter(Boolean);
    if (names.length) {
      varietyText.textContent = `${names.join(", ")}.`;
    }
  } catch {
    varietyText.textContent = "the seven apple varieties in the project dataset.";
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
    const body = new FormData();
    body.append("file", prepared, prepared.name || "photo.jpg");
    const response = await fetch("/api/predict", { method: "POST", body });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const detail = payload && typeof payload.detail === "string" ? payload.detail : "The photo could not be checked.";
      showError(detail);
      return null;
    }
    showResult(payload);
    return payload;
  } catch {
    showError("Could not reach the server. Make sure it is running and try again.");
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

void loadVarieties();
