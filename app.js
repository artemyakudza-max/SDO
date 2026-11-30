// ===== Настройки (можно крутить без правки логики) =====
const APP_VERSION = 'v0.024'; // версия — поднимаем на +0.001 при каждом обновлении
const MAX_SIDE = 1600; // длинная сторона фото уменьшается до этого размера, px

// AI-распознавание: запрос идёт через наш прокси (Cloudflare Worker),
// модель и ключ настраиваются в worker.js
const AI_PROXY_URL = 'https://sdo.artem-yakudza.workers.dev'; // наш прокси на Cloudflare

// Виды документа для выпадающего списка.
// Должен совпадать со списком DOC_TYPES_LIST в worker.js (промпт режима 'card')
const DOC_TYPES = [
  'Письмо', 'Сопроводительное письмо', 'Запрос', 'Требование',
  'Заявление', 'Претензия', 'Обращение', 'Жалоба',
  'Постановление', 'Определение', 'Решение', 'Судебный приказ',
  'Исковое заявление', 'Апелляционная жалоба', 'Кассационная жалоба',
  'Отзыв', 'Возражения', 'Уведомление', 'Извещение', 'Предложение',
  'Отчёт', 'Мировое соглашение', 'Проект / план', 'Ответ', 'Выписка',
  'Другое…',
];
const OTHER_TYPE = 'Другое…'; // вариант списка, при котором показывается ручной ввод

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
const btnFillCard = document.getElementById('btn-fill-card');
const btnFillSpinner = document.getElementById('btn-fill-spinner');
const btnFillLabel = document.getElementById('btn-fill-label');
const cardDone = document.getElementById('card-done');

// ===== Элементы окна карточки =====
const cardDialog = document.getElementById('card-dialog');
const cardForm = document.getElementById('card-form');
const cardClose = document.getElementById('card-close');
const cardCancel = document.getElementById('card-cancel');
const cardError = document.getElementById('card-error');
const fPlace = document.getElementById('f-place');
const fType = document.getElementById('f-type');
const fTypeOther = document.getElementById('f-type-other');
const fNumber = document.getElementById('f-number');
const fDate = document.getElementById('f-date');
const fSummary = document.getElementById('f-summary');
const fCorr = document.getElementById('f-corr');
const corrOrg = document.getElementById('corr-org');
const corrPerson = document.getElementById('corr-person');
const fAddr = document.getElementById('f-addr');

let currentCanvas = null; // уменьшенное фото для распознавания

// Заполняем выпадающий список «Вид документа»
for (const t of DOC_TYPES) {
  const opt = document.createElement('option');
  opt.value = t;
  opt.textContent = t;
  fType.appendChild(opt);
}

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
  cardDone.hidden = true;

  await aiRecognize();

  stopLoading();
  resultSection.hidden = false;
  resultSection.scrollIntoView({ behavior: 'smooth' }); // само прокручиваем к тексту

  // Не письмо (шуточная фраза ИИ) — карточку не заполняем
  if (isJokeText(resultText.value)) return;

  // Сразу заполняем карточку по распознанному тексту
  await fillCard();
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
  cardDone.hidden = true;
}

// ===== Шаг 3: карточка регистрации =====

// Запрос к ИИ: заполнить карточку по тексту письма
async function fillCard() {
  const text = resultText.value.trim();
  if (!text) return;
  startCardLoading();
  try {
    const card = await aiFillCard(text);
    applyCard(card);
    cardDone.hidden = true;
    openCardDialog();
  } catch (err) {
    console.error(err); // подробности — в консоли браузера (F12)
    progressText.hidden = false;
    progressText.textContent = 'Не удалось заполнить карточку: ' + err.message;
  } finally {
    stopCardLoading();
  }
}

btnFillCard.addEventListener('click', () => fillCard());

// Запрос карточки: сайт → наш прокси на Cloudflare → OpenRouter (режим 'card')
async function aiFillCard(text) {
  const resp = await fetch(AI_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'card', text }),
  });
  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg = json && json.error ? json.error : 'HTTP ' + resp.status;
    throw new Error('Ошибка AI: ' + msg);
  }
  const content = json && json.choices && json.choices[0] && json.choices[0].message
    ? json.choices[0].message.content
    : '';
  if (!content || !content.trim()) {
    throw new Error('AI вернул пустой ответ');
  }
  return parseCardJson(content);
}

// ИИ иногда заворачивает JSON в ```json …``` — срезаем обёртку и парсим
function parseCardJson(content) {
  let s = content.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('ИИ вернул ответ не в формате JSON');
  }
  let card;
  try {
    card = JSON.parse(s.slice(start, end + 1));
  } catch {
    throw new Error('ИИ вернул повреждённый JSON');
  }
  if (typeof card !== 'object' || card === null) {
    throw new Error('ИИ вернул не объект');
  }
  return card;
}

// Раскладываем ответ ИИ по полям окна
function applyCard(card) {
  cardForm.reset();
  fTypeOther.hidden = true;
  fTypeOther.value = '';
  fPlace.value = 'ВТБ'; // место регистрации всегда ВТБ

  // Вид документа: из списка или «Другое…» с ручным вводом
  const type = String(card.doc_type || '').trim();
  const other = String(card.doc_type_other || '').trim();
  if (type && DOC_TYPES.includes(type)) {
    fType.value = type;
  } else if (type || other) {
    fType.value = OTHER_TYPE;
    fTypeOther.value = other || (type !== 'Другое' ? type : '');
    fTypeOther.hidden = false;
  }

  fNumber.value = String(card.doc_number || '').trim();
  fDate.value = String(card.doc_date || '').trim();
  fSummary.value = String(card.summary || '').trim();
  fCorr.value = String(card.correspondent || '').trim();
  if (card.correspondent_type === 'org') corrOrg.checked = true;
  else if (card.correspondent_type === 'person') corrPerson.checked = true;
  fAddr.value = String(card.addressees || '').trim();

  // Подсветка «требует проверки»: что пометил ИИ + пустые обязательные поля
  const review = new Set(Array.isArray(card.needs_review) ? card.needs_review : []);
  markField('field-type', !(review.has('doc_type') || !fType.value));
  markField('field-number', !(review.has('doc_number') || !fNumber.value.trim()));
  markField('field-date', !(review.has('doc_date') || !fDate.value.trim()));
  markField('field-summary', !(review.has('summary') || !fSummary.value.trim()));
  markField('field-corr', !(review.has('correspondent') || !fCorr.value.trim()));
  markField('field-addr', !(review.has('addressees') || !fAddr.value.trim()));
}

// ok = true — с поля всё в порядке (подсветка снимается), false — подсветить
function markField(fieldId, ok) {
  const field = document.getElementById(fieldId);
  if (field) field.classList.toggle('needs-review', !ok);
}

// ===== Окно карточки: открытие, закрытие, валидация =====

function openCardDialog() {
  cardError.hidden = true;
  cardDialog.showModal();
  fType.focus(); // фокус на первое редактируемое поле
}

function closeCardDialog() {
  cardDialog.close();
}

cardClose.addEventListener('click', closeCardDialog);
cardCancel.addEventListener('click', closeCardDialog);

// Клик по тёмному фону вокруг окна закрывает его
cardDialog.addEventListener('click', (e) => {
  if (e.target === cardDialog) closeCardDialog();
});

// Выбор «Другое…» в виде документа показывает поле ручного ввода
fType.addEventListener('change', () => {
  fTypeOther.hidden = fType.value !== OTHER_TYPE;
  if (fTypeOther.hidden) fTypeOther.value = '';
});

// Пользователь поправил поле — подсветка «требует проверки» гаснет
for (const [id, ev] of [
  ['f-type', 'change'], ['f-type-other', 'input'], ['f-number', 'input'],
  ['f-date', 'input'], ['f-summary', 'input'], ['f-corr', 'input'],
  ['f-addr', 'input'], ['corr-org', 'change'], ['corr-person', 'change'],
]) {
  document.getElementById(id).addEventListener(ev, (e) => {
    const field = e.target.closest('.field');
    if (field) field.classList.remove('needs-review');
  });
}

// «Зарегистрировать»: проверяем обязательные поля, при успехе закрываем окно
cardForm.addEventListener('submit', (e) => {
  e.preventDefault(); // форму никуда не отправляем — управляем окном сами
  if (!validateCard()) return;
  cardDialog.close();
  cardDone.hidden = false;
  cardDone.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

// Проверка обязательных полей; false — есть незаполненные (они подсвечены)
function validateCard() {
  const problems = [];
  const check = (fieldId, ok) => {
    markField(fieldId, ok);
    if (!ok) problems.push(fieldId);
  };

  check('field-type',
    fType.value === OTHER_TYPE ? fTypeOther.value.trim() !== '' : fType.value !== '');
  check('field-number', fNumber.value.trim() !== '');
  check('field-date', isValidDate(fDate.value.trim()));
  check('field-summary', fSummary.value.trim() !== '');
  check('field-corr',
    fCorr.value.trim() !== '' && (corrOrg.checked || corrPerson.checked));
  check('field-addr', fAddr.value.trim() !== '');

  if (problems.length) {
    cardError.hidden = false;
    cardError.textContent = 'Заполните поля, выделенные красным — без них регистрация невозможна.';
    document.getElementById(problems[0]).scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  }
  cardError.hidden = true;
  return true;
}

// Дата строго в формате ДД.ММ.ГГГГ (месяц 01–12, день 01–31)
function isValidDate(s) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  return day >= 1 && day <= 31 && month >= 1 && month <= 12;
}

// Состояние «ИИ заполняет карточку»: спиннер на кнопке заполнения
function startCardLoading() {
  btnFillCard.disabled = true;
  btnFillSpinner.hidden = false;
  btnFillLabel.textContent = 'ИИ заполняет карточку…';
}

function stopCardLoading() {
  btnFillCard.disabled = false;
  btnFillSpinner.hidden = true;
  btnFillLabel.textContent = '📋 Заполнить карточку';
}

// Шуточная фраза для не-писем начинается так (промпт в worker.js)
function isJokeText(text) {
  return text.startsWith('Чувак');
}
