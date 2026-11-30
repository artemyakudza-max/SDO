// ===== Настройки (можно крутить без правки логики) =====
const APP_VERSION = 'v0.023'; // версия — поднимаем на +1 при каждом обновлении
const MAX_SIDE = 1600; // длинная сторона фото уменьшается до этого размера, px

// AI-распознавание: запрос идёт через наш прокси (Cloudflare Worker),
// модель и ключ настраиваются в worker.js
const AI_PROXY_URL = 'https://sdo.artem-yakudza.workers.dev'; // наш прокси на Cloudflare

// Версия на главном экране — видно, что сайт обновился
document.getElementById('app-version').textContent = APP_VERSION;

// ===== Элементы страницы =====
const inputCamera = document.getElementById('input-camera');
const inputGallery = document.getElementById('input-gallery');
const captureSection = document.getElementById('capture-section');
const previewSection = document.getElementById('preview-section');
const previewImg = document.getElementById('preview-img');
const btnRetake = document.getElementById('btn-retake');
const recognizeSection = document.getElementById('recognize-section');
const btnRecognize = document.getElementById('btn-recognize');
const btnRecognizeLabel = document.getElementById('btn-recognize-label');
const btnSpinner = document.getElementById('btn-spinner');
const scanOverlay = document.getElementById('scan-overlay');
const progressText = document.getElementById('progress-text');
const resultSection = document.getElementById('result-section');
const resultText = document.getElementById('result-text');

let currentCanvas = null; // уменьшенное фото для распознавания

// ===== Шаг 1: фото =====
inputCamera.addEventListener('change', () => handleFile(inputCamera.files[0]));
inputGallery.addEventListener('change', () => handleFile(inputGallery.files[0]));

async function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    alert('Это не картинка. Выберите фото.');
    return;
  }
  try {
    currentCanvas = await fileToCanvas(file);
  } catch (err) {
    alert('Не удалось открыть фото: ' + err.message);
    return;
  }
  previewImg.src = currentCanvas.toDataURL('image/jpeg', 0.85);
  captureSection.hidden = true; // кнопки съёмки прячем — на экране только фото
  previewSection.hidden = false;
  recognizeSection.hidden = false;
  hideResult();
  previewSection.scrollIntoView({ behavior: 'smooth' });
}

// Читаем файл и уменьшаем до MAX_SIDE — так распознавание заметно быстрее
function fileToCanvas(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('файл не читается как изображение'));
    };
    img.src = url;
  });
}

btnRetake.addEventListener('click', () => {
  currentCanvas = null;
  captureSection.hidden = false;
  previewSection.hidden = true;
  recognizeSection.hidden = true;
  hideResult();
  inputCamera.value = '';
  inputGallery.value = '';
});

// ===== Шаг 2: распознавание (OCR) =====
btnRecognize.addEventListener('click', () => recognize().catch(showOcrError));

async function recognize() {
  if (!currentCanvas) return;
  startLoading();
  progressText.hidden = true; // прячем прошлую ошибку, если была
  resultSection.hidden = true;

  await aiRecognize();

  stopLoading();
  resultSection.hidden = false;
  resultSection.scrollIntoView({ behavior: 'smooth' }); // само прокручиваем к тексту
}

// AI-распознавание: сайт → наш прокси на Cloudflare → OpenRouter
async function aiRecognize() {
  if (!AI_PROXY_URL) {
    throw new Error('AI-прокси ещё не настроен: адрес Worker не прописан в app.js');
  }
  const image = currentCanvas.toDataURL('image/jpeg', 0.9);
  const resp = await fetch(AI_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image }),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg = json && json.error ? json.error : 'HTTP ' + resp.status;
    throw new Error('Ошибка AI: ' + msg);
  }
  const text = json && json.choices && json.choices[0] && json.choices[0].message
    ? json.choices[0].message.content
    : '';
  if (!text || !text.trim()) {
    throw new Error('AI вернул пустой ответ');
  }
  // Если на фото не письмо, AI сам отвечает шуточной фразой — просто показываем её
  resultText.value = text.trim();
}

function showOcrError(err) {
  console.error(err); // подробности — в консоли браузера (F12)
  stopLoading();
  progressText.hidden = false;
  progressText.textContent = 'Ошибка: ' + err.message;
}

// Состояние «идёт распознавание»: кнопка блокируется, внутри крутится спиннер,
// поверх фото ползёт линия сканирования
function startLoading() {
  btnRecognize.disabled = true;
  btnRecognize.classList.add('loading');
  btnSpinner.hidden = false;
  btnRecognizeLabel.textContent = 'Идёт распознавание…';
  scanOverlay.hidden = false;
}

function stopLoading() {
  btnRecognize.disabled = false;
  btnRecognize.classList.remove('loading');
  btnSpinner.hidden = true;
  btnRecognizeLabel.textContent = '🔍 Распознать текст';
  scanOverlay.hidden = true;
}

function hideResult() {
  resultSection.hidden = true;
  resultText.value = '';
  progressText.hidden = true;
}
