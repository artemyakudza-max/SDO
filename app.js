// ===== Настройки (можно крутить без правки логики) =====
const APP_VERSION = 'v0.037'; // версия — поднимаем на +0.001 при каждом обновлении
const MAX_SIDE = 1600; // длинная сторона фото уменьшается до этого размера, px
const MAX_PAGES = 10; // сколько страниц одного документа можно распознать за раз
const CONFIRM_FAKE_MS = 2000; // заглушка: сколько «идёт регистрация» перед ошибкой подключения, мс

// AI-распознавание: запрос идёт через наш прокси (Cloudflare Worker),
// модель и ключ настраиваются в worker.js
const AI_PROXY_URL = 'https://sdo.artem-yakudza.workers.dev'; // наш прокси на Cloudflare

// Виды документа для выпадающего списка.
// Должен совпадать со списком DOC_TYPES_LIST в worker.js (промпт)
const DOC_TYPES = [
  'Письмо', 'Запрос', 'Требование', 'Заявление', 'Уведомление',
  'Постановление', 'Определение', 'Решение', 'Исполнительный лист',
  'Судебный приказ', 'Отчет', 'Апелляционная жалоба', 'Кассационная жалоба',
  'Исковое заявление', 'Ходатайство', 'Возражение', 'Предложение',
  'Отзыв', 'Положение', 'Извещение', 'Обращение клиента',
  'Мировое соглашение', 'Другое…',
];
const OTHER_TYPE = 'Другое…'; // вариант списка, при котором показывается ручной ввод
const DEFAULT_ADDRESSEE = 'Костин А.Л.'; // всегда в поле «Адресаты», поле нередактируемое

// Версия на главном экране — видно, что сайт обновился
document.getElementById('app-version').textContent = APP_VERSION;

// ===== Элементы страницы =====
const inputCamera = document.getElementById('input-camera');
const inputGallery = document.getElementById('input-gallery');
const captureSection = document.getElementById('capture-section');
const previewSection = document.getElementById('preview-section');
const pagesGrid = document.getElementById('pages-grid');
const pagesActions = document.getElementById('pages-actions');
const btnRetake = document.getElementById('btn-retake');
const previewTitle = document.getElementById('preview-title');
const photoWrap = document.getElementById('photo-wrap');
const btnRecognize = document.getElementById('btn-recognize');
const btnRecognizeLabel = document.getElementById('btn-recognize-label');
const btnSpinner = document.getElementById('btn-spinner');
const scanOverlay = document.getElementById('scan-overlay');
const progressText = document.getElementById('progress-text');
const resultText = document.getElementById('result-text');
const btnContinue = document.getElementById('btn-continue');

// ===== Элементы окна карточки =====
const cardDialog = document.getElementById('card-dialog');
const cardForm = document.getElementById('card-form');
const btnConfirm = document.getElementById('btn-confirm');
const btnCardBack = document.getElementById('btn-card-back');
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
const fMarks = document.getElementById('f-marks');
const fPackage = document.getElementById('f-package');
const fAuthor = document.getElementById('f-author');
const fAddress = document.getElementById('f-address');
const fRecipient = document.getElementById('f-recipient');
const fSheets = document.getElementById('f-sheets');
const fAttachments = document.getElementById('f-attachments');
const cardStatus = document.getElementById('card-status');
const confirmSpinner = document.getElementById('confirm-spinner');
const btnConfirmLabel = document.getElementById('btn-confirm-label');

let pages = []; // страницы документа: уменьшенные фото для распознавания

// Заполняем выпадающий список «Вид документа» (первый пункт — пустой)
const optEmpty = document.createElement('option');
optEmpty.value = '';
optEmpty.textContent = '— выберите вид —';
fType.appendChild(optEmpty);
for (const t of DOC_TYPES) {
  const opt = document.createElement('option');
  opt.value = t;
  opt.textContent = t;
  fType.appendChild(opt);
}

// ===== Шаг 1: фото (можно несколько страниц одного документа) =====
inputCamera.addEventListener('change', () => handleFiles(inputCamera.files));
inputGallery.addEventListener('change', () => handleFiles(inputGallery.files));

// Добавляем выбранные фото к страницам документа
async function handleFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
  if (!files.length) {
    alert('Это не картинки. Выберите фото.');
    return;
  }
  const room = MAX_PAGES - pages.length;
  if (room <= 0) {
    alert('Можно не больше ' + MAX_PAGES + ' страниц за раз.');
    return;
  }
  if (files.length > room) {
    alert('Страниц больше ' + MAX_PAGES + ' — добавлены только первые ' + room + '.');
  }
  try {
    for (const file of files.slice(0, room)) {
      pages.push(await fileToCanvas(file));
    }
  } catch (err) {
    alert('Не удалось открыть фото: ' + err.message);
  }
  if (!pages.length) return;
  captureSection.hidden = true; // кнопки съёмки прячем — на экране страницы
  previewSection.hidden = false;
  renderPages();
  showPhotoState();
  hideResult();
  inputCamera.value = ''; // сбрасываем, чтобы можно было выбрать тот же файл снова
  inputGallery.value = '';
  previewSection.scrollIntoView({ behavior: 'smooth' });
}

// Рисуем миниатюры страниц: номер в углу и крестик «убрать»
function renderPages() {
  pagesGrid.innerHTML = '';
  pagesGrid.classList.toggle('multi', pages.length > 1);
  pages.forEach((canvas, i) => {
    const thumb = document.createElement('div');
    thumb.className = 'page-thumb';
    const img = document.createElement('img');
    img.src = canvas.toDataURL('image/jpeg', 0.85);
    img.alt = 'Страница ' + (i + 1);
    const num = document.createElement('span');
    num.className = 'page-num';
    num.textContent = String(i + 1);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'page-del';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Убрать страницу ' + (i + 1));
    del.addEventListener('click', () => removePage(i));
    thumb.append(img, num, del);
    pagesGrid.appendChild(thumb);
  });
}

// Убираем страницу; если страниц не осталось — возврат к съёмке
function removePage(i) {
  pages.splice(i, 1);
  if (!pages.length) {
    resetToCapture();
    return;
  }
  renderPages();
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

// Сброс к экрану съёмки (кнопка «Начать заново»): убираем все страницы
function resetToCapture() {
  pages = [];
  pagesGrid.innerHTML = '';
  captureSection.hidden = false;
  previewSection.hidden = true;
  hideResult();
  inputCamera.value = '';
  inputGallery.value = '';
}

btnRetake.addEventListener('click', resetToCapture);

// ===== Состояния окна превью: фото ↔ распознанный текст =====

// Состояние «фото выбраны, ещё не распознаны»
function showPhotoState() {
  previewTitle.textContent = pages.length > 1 ? 'Фото — ' + pages.length + ' стр.' : 'Фото';
  photoWrap.hidden = false;
  pagesActions.hidden = false;
  resultText.hidden = true;
  btnRecognize.hidden = false;
  btnContinue.hidden = true;
}

// Состояние «текст распознан»: текст показывается на месте фото
function showTextState() {
  previewTitle.textContent = 'Распознанный текст';
  photoWrap.hidden = true;
  pagesActions.hidden = true; // после распознавания добавлять страницы некуда
  resultText.hidden = false;
  btnRecognize.hidden = true;
  btnContinue.hidden = false;
}

// ===== Шаг 2: распознавание + карточка одним запросом =====
btnRecognize.addEventListener('click', () => recognize());

async function recognize() {
  if (!pages.length) return;
  startLoading();
  progressText.hidden = true; // прячем прошлую ошибку, если была

  try {
    const card = await aiRecognize(); // заполняет resultText, возвращает карточку
    stopLoading();

    // card === null — на фото не письмо: карточку не открываем
    if (card) {
      showTextState(); // текст вместо фото
      applyCard(card);
      openCardDialog();
    } else {
      showOcrError(new Error('Похоже, на фото нет письма. Попробуйте другое фото.'));
    }
  } catch (err) {
    stopLoading();
    showOcrError(err);
  }
}

// AI-распознавание: сайт → наш прокси на Cloudflare → OpenRouter.
// Один запрос: ИИ возвращает текст письма и сразу заполненную карточку.
async function aiRecognize() {
  if (!AI_PROXY_URL) {
    throw new Error('AI-прокси ещё не настроен: адрес Worker не прописан в app.js');
  }
  // Все страницы одним запросом: ИИ читает их как один документ по порядку.
  // image (первая страница) — запасной вариант, пока старый воркер не обновлён в Cloudflare
  const images = pages.map((c) => c.toDataURL('image/jpeg', 0.9));
  const resp = await fetch(AI_PROXY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ images, image: images[0] }),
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

  // Ответ должен быть JSON вида {text, card}; иначе — старый воркер или сбой ИИ
  const parsed = parseAiResponse(content);
  if (!parsed) {
    resultText.value = content.trim(); // текст всё равно покажем
    throw new Error(
      'ИИ вернул ответ не в формате JSON. Похоже, воркер на Cloudflare не обновлён: ' +
      'скопируйте новый worker.js в дашборд Cloudflare и нажмите Deploy.'
    );
  }
  resultText.value = parsed.text;
  return parsed.card; // null — на фото не письмо
}

// Разбираем ответ ИИ: срезаем ```-обёртку, ищем JSON {text, card}
function parseAiResponse(content) {
  let s = content.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let obj;
  try {
    obj = JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof obj !== 'object' || obj === null || typeof obj.text !== 'string') return null;
  return {
    text: obj.text,
    card: obj.card && typeof obj.card === 'object' ? obj.card : null,
  };
}

function showOcrError(err) {
  console.error(err); // подробности — в консоли браузера (F12)
  progressText.hidden = false;
  progressText.textContent = 'Ошибка: ' + err.message;
}

// Состояние «идёт работа ИИ»: кнопка блокируется, внутри крутится спиннер,
// поверх фото ползёт линия сканирования
function startLoading() {
  btnRecognize.disabled = true;
  btnRecognize.classList.add('loading');
  btnSpinner.hidden = false;
  btnRecognizeLabel.textContent = 'Идет распознавание';
  scanOverlay.hidden = false;
  pagesActions.hidden = true; // во время распознавания страницы не добавляем
}

function stopLoading() {
  btnRecognize.disabled = false;
  btnRecognize.classList.remove('loading');
  btnSpinner.hidden = true;
  btnRecognizeLabel.textContent = '🔍 Распознать текст';
  scanOverlay.hidden = true;
  pagesActions.hidden = false;
}

function hideResult() {
  resultText.value = '';
  progressText.hidden = true;
}

// ===== Окно карточки =====

// Подгоняем высоту поля под текст: поле растёт, и текст виден целиком
function autoGrow(el) {
  el.style.height = 'auto'; // сброс, чтобы измерить реальный объём текста
  el.style.height = (el.scrollHeight + 3) + 'px'; // +3 — толщина рамки (1.5px × 2)
}

// Пересчитываем высоту всех полей карточки (после открытия окна и при вводе)
function growCardFields() {
  for (const el of cardForm.querySelectorAll('textarea')) autoGrow(el);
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

  // Номер и дата не заполняются: определяются при регистрации в СДО
  fSummary.value = String(card.summary || '').trim();
  fCorr.value = String(card.correspondent || '').trim();
  if (card.correspondent_type === 'org') corrOrg.checked = true;
  else if (card.correspondent_type === 'person') corrPerson.checked = true;
  fAddr.value = DEFAULT_ADDRESSEE; // адресат всегда один, поле нередактируемое

  // Дополнительные поля по registration2.docx
  fMarks.value = String(card.special_marks || '').trim();
  fPackage.value = String(card.package_number || '').trim();
  fAuthor.value = String(card.author || '').trim();
  fAddress.value = String(card.address || '').trim();
  fRecipient.value = String(card.recipient_sdo || '').trim();
  fSheets.value = String(card.sheets || '').trim();
  fAttachments.value = String(card.attachments || '').trim();

  // Подсветка «требует проверки»: что пометил ИИ + пустые обязательные поля.
  // Дополнительные поля подсвечиваются, только если ИИ их пометил
  const review = new Set(Array.isArray(card.needs_review) ? card.needs_review : []);
  markField('field-type', !(review.has('doc_type') || !fType.value));
  markField('field-summary', !(review.has('summary') || !fSummary.value.trim()));
  markField('field-corr', !(review.has('correspondent') || !fCorr.value.trim()));
  markField('field-marks', !review.has('special_marks'));
  markField('field-package', !(review.has('package_number') || !fPackage.value.trim()));
  markField('field-author', !(review.has('author') || !fAuthor.value.trim()));
  markField('field-address', !review.has('address'));
  markField('field-recipient', !(review.has('recipient_sdo') || !fRecipient.value.trim()));
  markField('field-sheets', !review.has('sheets'));
  markField('field-attachments', !review.has('attachments'));
}

// ok = true — с полем всё в порядке (подсветка снимается), false — подсветить
function markField(fieldId, ok) {
  const field = document.getElementById(fieldId);
  if (field) field.classList.toggle('needs-review', !ok);
}

function openCardDialog() {
  cardDialog.showModal();
  growCardFields(); // подгоняем поля под текст, когда окно уже видно
  stopConfirmLoading(); // кнопка «Подтвердить» открывается в обычном состоянии
  cardStatus.hidden = true; // старые сообщения не показываем
  fType.focus(); // фокус на первое редактируемое поле
}

function closeCardDialog() {
  cardDialog.close();
}

// Клик по тёмному фону вокруг окна закрывает его
cardDialog.addEventListener('click', (e) => {
  if (e.target === cardDialog) closeCardDialog();
});

// Поворот экрана: ширина полей меняется — пересчитываем высоту под текст
window.addEventListener('resize', () => {
  if (cardDialog.open) growCardFields();
});

// Выбор «Другое…» в виде документа показывает поле ручного ввода
fType.addEventListener('change', () => {
  fTypeOther.hidden = fType.value !== OTHER_TYPE;
  if (fTypeOther.hidden) fTypeOther.value = '';
  else autoGrow(fTypeOther); // поле показано — подгоняем высоту под текст
});

// Пользователь поправил поле — подсветка «требует проверки» гаснет
for (const [id, ev] of [
  ['f-type', 'change'], ['f-type-other', 'input'], ['f-summary', 'input'],
  ['f-corr', 'input'], ['f-addr', 'input'], ['corr-org', 'change'],
  ['corr-person', 'change'], ['f-marks', 'input'], ['f-package', 'input'],
  ['f-author', 'input'], ['f-address', 'input'], ['f-recipient', 'input'],
  ['f-sheets', 'input'], ['f-attachments', 'input'],
]) {
  document.getElementById(id).addEventListener(ev, (e) => {
    if (e.target.tagName === 'TEXTAREA') autoGrow(e.target); // поле растёт под текст
    const field = e.target.closest('.field');
    if (field) field.classList.remove('needs-review');
  });
}

// ===== «Подтвердить» — заглушка отправки карточки в СДО =====
// Проверяем заполнение обязательных полей, показываем спиннер на 2 секунды
// и сообщаем об отсутствии подключения. Реальная отправка будет подключена позже.

btnConfirm.addEventListener('click', () => confirmCard());

// Пустые обязательные поля по registration.md: вид документа (+ «Другое…»),
// содержание, корреспондент с типом «Организация / ч/л», адресаты.
// Место регистрации всегда «ВТБ», номер и дата определяются в СДО — не проверяем.
function findEmptyFields() {
  const empty = [];
  if (!fType.value || (fType.value === OTHER_TYPE && !fTypeOther.value.trim())) {
    empty.push('field-type');
  }
  if (!fSummary.value.trim()) empty.push('field-summary');
  if (!fCorr.value.trim() || (!corrOrg.checked && !corrPerson.checked)) empty.push('field-corr');
  if (!fAddr.value.trim()) empty.push('field-addr');
  return empty;
}

async function confirmCard() {
  cardStatus.hidden = true; // убираем прошлое сообщение

  // Не всё заполнено — подсвечиваем пустые поля и объясняем, что нужно
  const empty = findEmptyFields();
  if (empty.length > 0) {
    for (const id of empty) markField(id, false);
    showCardStatus('Для регистрации карточки в СДО должны быть заполнены все поля');
    return;
  }

  // Заглушка: «отправка» длится CONFIRM_FAKE_MS, затем ошибка подключения
  startConfirmLoading();
  await wait(CONFIRM_FAKE_MS);
  stopConfirmLoading();
  if (cardDialog.open) {
    showCardStatus('Невозможно зарегистрировать карточку в СДО, отсутствует подключение к СДО');
  }
}

function startConfirmLoading() {
  btnConfirm.disabled = true;
  confirmSpinner.hidden = false;
  btnConfirmLabel.textContent = 'Идет регистрация';
}

function stopConfirmLoading() {
  btnConfirm.disabled = false;
  confirmSpinner.hidden = true;
  btnConfirmLabel.textContent = 'Подтвердить';
}

function showCardStatus(message) {
  cardStatus.textContent = message;
  cardStatus.hidden = false;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// «Назад» в окне карточки: вернуться к распознанному тексту
btnCardBack.addEventListener('click', closeCardDialog);

// «Продолжить» под распознанным текстом: снова открыть окно карточки
btnContinue.addEventListener('click', openCardDialog);
