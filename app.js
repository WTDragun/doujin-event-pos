'use strict';

const KEY = 'doujin-pos-v1';
const LIMIT = 999999;
const categories = ['新刊', '既刊', '周邊', '套組'];
const demo = {
  'demo-moonlit': 'assets/moonlit.webp',
  'demo-astral': 'assets/astral.webp',
  'demo-stand': 'assets/stand.webp',
  'demo-bundle': 'assets/bundle.webp',
};
const $ = (selector) => document.querySelector(selector);
const byId = (id) => document.getElementById(id);
const icons = () => window.lucide?.createIcons({ root: document.body });
const number = new Intl.NumberFormat('zh-TW');
const money = (value) => 'NT$ ' + number.format(value);
const integer = (value, max = LIMIT) => Number.isInteger(value) && value >= 0 && value <= max;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const productBy = (products, id) => products.find((product) => product.id === id);
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('');
const icon = (name) => el('i', { 'data-lucide': name });
const button = (label, action, classes, glyph) => el('button', { type: 'button', class: classes, onclick: action }, glyph && icon(glyph), label);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.filter((child) => child != null && child !== false));
  return node;
}

function seed() {
  return {
    version: 1,
    products: [
      { id: 'demo-moonlit', name: '月下漫遊・插畫新刊', category: '新刊', price: 350, initial: 24 },
      { id: 'demo-astral', name: '星圖手記・插畫本', category: '既刊', price: 250, initial: 16 },
      { id: 'demo-stand', name: '小葵・壓克力立牌', category: '周邊', price: 180, initial: 8 },
      { id: 'demo-bundle', name: '月下漫遊・新刊套組', category: '套組', price: 480, recipe: [
        { id: 'demo-moonlit', quantity: 1 }, { id: 'demo-stand', quantity: 1 },
      ] },
    ].map((item) => ({
      ...item, type: item.recipe ? 'bundle' : 'single',
      ...(item.recipe ? {} : { stock: item.initial }), image: demo[item.id],
    })),
    sales: [],
  };
}

const cart = new Map();
let state;
let view = 'pos';
let filter = '';
let writable = true;
let toastTimer;
let busy = false;

function readState() {
  const stored = localStorage.getItem(KEY);
  if (!stored) return seed();
  const data = JSON.parse(stored);
  if (data.version !== 1 || !Array.isArray(data.products) || !Array.isArray(data.sales)) throw new Error('無法讀取本機資料。');
  return data;
}

try {
  state = readState();
  if (!localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(state));
} catch {
  state = seed();
  writable = false;
  notify('無法讀寫本機資料。請確認瀏覽器允許儲存，然後重新開啟。');
}

function notify(message) {
  const toast = byId('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

async function mutate(change, success, afterSave) {
  if (!writable) return notify('本機儲存無法使用。');
  if (busy) return;
  busy = true;
  try {
    const write = () => {
      const next = readState();
      change(next);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        throw new Error('無法儲存。請縮小圖片或釋出瀏覽器儲存空間。');
      }
      state = next;
    };
    if (navigator.locks) await navigator.locks.request(KEY, write);
    else write();
    afterSave?.();
    if (success) notify(success);
  } catch (error) {
    notify(error.message);
    try { state = readState(); } catch { /* Keep the last readable state. */ }
  } finally {
    busy = false;
    render();
  }
}

function parts(product) {
  return product.type === 'bundle' ? product.recipe : [{ id: product.id, quantity: 1 }];
}

function available(product, products, reserved = new Map()) {
  if (!product || product.archived) return 0;
  return Math.max(0, Math.min(...parts(product).map(({ id, quantity }) => {
    const component = productBy(products, id);
    return component && !component.archived ? Math.floor((component.stock - (reserved.get(id) || 0)) / quantity) : 0;
  })));
}

function order(products) {
  const lines = [];
  const reserved = new Map();
  let valid = true;
  for (const [id, quantity] of cart) {
    const item = productBy(products, id);
    if (!item || item.archived) valid = false;
    if (!item) continue;
    lines.push({ item, quantity });
    for (const component of parts(item)) {
      reserved.set(component.id, (reserved.get(component.id) || 0) + component.quantity * quantity);
    }
  }
  for (const [id, quantity] of reserved) {
    const item = productBy(products, id);
    if (!item || item.archived || item.stock < quantity) valid = false;
  }
  return { lines, reserved, valid, count: sum([...cart.values()]), total: sum(lines.map(({ item, quantity }) => item.price * quantity)) };
}

function adjustCart(id, delta) {
  const current = cart.get(id) || 0;
  if (delta > 0 && !available(productBy(state.products, id), state.products, order(state.products).reserved)) return;
  if (current + delta > 0) cart.set(id, current + delta);
  else cart.delete(id);
  if (!cart.size) byId('cash').value = '';
  renderPOS();
}

function photo(product, style) {
  if (product.image) return el('img', { class: style, src: product.image, alt: '', draggable: 'false' });
  const tone = (product.name.codePointAt(0) || 0) % 4;
  return el('div', { class: style + ' placeholder tone-' + tone, 'aria-hidden': true }, Array.from(product.name || '商品').slice(0, 2).join(''));
}

function empty(glyph, title, text) {
  return el('div', { class: 'empty' }, el('span', { class: 'empty-icon' }, icon(glyph)), el('strong', {}, title), text);
}

function focusKey(node, key) {
  node.dataset.focusKey = key;
  return node;
}

function keepFocus(renderContent) {
  const key = document.activeElement?.dataset.focusKey;
  renderContent();
  if (key) {
    const next = document.querySelector('[data-focus-key="' + CSS.escape(key) + '"]');
    if (next && !next.disabled && document.activeElement === document.body) next.focus({ preventScroll: true });
  }
}

function renderPOS() {
  keepFocus(() => {
    const active = state.products.filter((item) => !item.archived);
    const allCategories = [...new Set([...categories, ...active.map((item) => item.category)])];
    if (filter && !allCategories.includes(filter)) filter = '';
    const shown = active.filter((item) => !filter || item.category === filter);
    const current = order(state.products);
    byId('filters').replaceChildren(...['', ...allCategories].map((category) =>
      el('button', { type: 'button', class: 'filter', 'aria-pressed': String(filter === category),
        'data-focus-key': 'filter-' + category, onclick: () => { filter = category; renderPOS(); } }, category || '全部')));
    byId('product-count').textContent = shown.length + ' 項商品';
    byId('products').replaceChildren(...shown.map((item) => {
      const stock = available(item, state.products);
      const addable = available(item, state.products, current.reserved);
      const quantity = cart.get(item.id) || 0;
      const add = el('button', { class: 'product-main', type: 'button', disabled: !addable, 'data-focus-key': 'add-' + item.id,
        'aria-label': item.name + '，' + money(item.price) + '，' + (stock ? '庫存 ' + stock : '完售'),
        onclick: () => adjustCart(item.id, 1) },
      photo(item, 'product-photo'), el('div', { class: 'product-info' },
        el('span', { class: 'category' }, item.category), el('strong', { class: 'product-name' }, item.name),
        el('span', { class: 'product-bottom' }, el('strong', { class: 'price' }, money(item.price)),
          quantity > 0 && el('span', { class: 'quantity-tag' }, '已選 ' + quantity))));
      const minus = focusKey(button(null, () => adjustCart(item.id, -1), 'icon-button subtract', 'minus'), 'remove-' + item.id);
      minus.setAttribute('aria-label', '減少一件 ' + item.name);
      minus.disabled = !quantity;
      const badge = stock ? (addable ? '剩 ' + stock + (item.type === 'bundle' ? ' 組' : ' 件') : '可用庫存已選完') : '完售';
      return el('article', { class: 'product' + (stock ? '' : ' sold') + (quantity ? ' picked' : '') },
        add, el('span', { class: 'stock-badge' + (!stock ? ' soldout' : stock <= 5 || !addable ? ' low' : '') }, badge), minus);
    }));
    if (!shown.length) byId('products').append(empty('package-open', '此分類暫無商品'));
    byId('cart-count').textContent = current.count;
    byId('clear-cart').disabled = !current.count;
    byId('cart-lines').replaceChildren(...current.lines.map(({ item, quantity }) => {
      const minus = focusKey(button(null, () => adjustCart(item.id, -1), 'icon-button', 'minus'), 'cart-minus-' + item.id);
      const plus = focusKey(button(null, () => adjustCart(item.id, 1), 'icon-button', 'plus'), 'cart-plus-' + item.id);
      minus.setAttribute('aria-label', '減少一件 ' + item.name);
      plus.setAttribute('aria-label', '增加一件 ' + item.name);
      plus.disabled = !available(item, state.products, current.reserved);
      return el('div', { class: 'cart-line' }, el('div', {}, el('strong', {}, item.name), el('small', {}, money(item.price * quantity))),
        el('div', { class: 'stepper' }, minus, el('span', {}, quantity), plus));
    }));
    if (!current.lines.length) byId('cart-lines').append(empty('shopping-bag', '購物車是空的', '點選左側或上方商品開始點單'));
    byId('cart-jump').hidden = !current.count;
    $('#cart-jump span').textContent = current.count + ' 件 · ' + money(current.total);
    byId('total').textContent = money(current.total);
    renderCash(current);
  });
  icons();
}

function renderCash(current = order(state.products)) {
  const input = byId('cash');
  input.disabled = !current.count;
  const received = Number(input.value);
  const short = current.count > 0 && input.value !== '' && received < current.total;
  const warning = current.count && !current.valid;
  byId('change-box').classList.toggle('short', short);
  byId('change-label').textContent = short ? '收現不足' : '應找零';
  byId('change').textContent = money(current.count && input.value !== '' ? Math.abs(received - current.total) : 0);
  byId('cart-warning').hidden = !warning;
  byId('cart-warning').textContent = warning ? '庫存已變動。請調整購物車後再結帳。' : '';
  byId('pay').disabled = !writable || busy || !current.count || !current.valid || input.value === '' || short;
  $('#cash-presets').querySelectorAll('button').forEach((preset) => { preset.disabled = !current.count; });
}

function clearCart() {
  cart.clear();
  byId('cash').value = '';
}

function confirmAction(title, message, label) {
  const dialog = byId('confirm');
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = message;
  byId('confirm-ok').textContent = label;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}

byId('cash').addEventListener('input', (event) => {
  event.target.value = event.target.value.normalize('NFKC').replace(/[^0-9]/g, '');
  renderCash();
});
byId('cash-presets').addEventListener('click', (event) => {
  const preset = event.target.closest('[data-cash]')?.dataset.cash;
  if (!preset) return;
  const cash = byId('cash');
  cash.value = preset === 'exact' ? order(state.products).total : preset === 'plus' ? Math.min(999999999999, Number(cash.value) + 100) : preset;
  renderCash();
});
byId('cart-jump').onclick = () => byId('checkout').scrollIntoView({ block: 'start', behavior: 'smooth' });
byId('clear-cart').onclick = async () => {
  if (await confirmAction('清空購物車？', '目前選購的品項及實收金額將清除。', '清空購物車')) {
    clearCart();
    renderPOS();
  }
};

// Allocate each line's actual revenue by component list value, to whole NT dollars.
function allocate(item, quantity, products) {
  const components = parts(item).map((part) => {
    const product = productBy(products, part.id);
    return { id: part.id, quantity: part.quantity * quantity, weight: part.quantity * product.price };
  });
  const totalWeight = sum(components.map(({ weight }) => weight));
  const total = item.price * quantity;
  const denominator = BigInt(totalWeight || sum(components.map((part) => part.quantity)));
  const shares = components.map(({ id, quantity: count, weight }) => {
    const weighted = BigInt(total) * BigInt(totalWeight ? weight : count);
    return { id, quantity: count, amount: Number(weighted / denominator), remainder: weighted % denominator };
  });
  const remainder = total - sum(shares.map(({ amount }) => amount));
  shares.sort((first, second) => Number(second.remainder - first.remainder)).slice(0, remainder).forEach((part) => { part.amount++; });
  return shares.map(({ id, quantity: count, amount }) => ({ id, quantity: count, amount }));
}

byId('pay').onclick = () => {
  const cash = Number(byId('cash').value);
  const before = order(state.products);
  const snapshot = ({ lines }) => JSON.stringify(lines.map(({ item, quantity }) => [item.id, item.price, item.recipe, quantity]));
  byId('pay').disabled = true;
  mutate((next) => {
    const current = order(next.products);
    if (!current.count || !current.valid || snapshot(current) !== snapshot(before) || cash < current.total) {
      throw new Error('商品、價格或庫存已變動，請確認後再結帳。');
    }
    const lines = current.lines.map(({ item, quantity }) => ({
      id: item.id, name: item.name, price: item.price, quantity,
      components: allocate(item, quantity, next.products),
    }));
    for (const [id, quantity] of current.reserved) productBy(next.products, id).stock -= quantity;
    next.sales.unshift({ id: uid(), at: new Date().toISOString(), cash, total: current.total, lines });
  }, '結帳完成，應找零 ' + money(cash - before.total), clearCart);
};

function stockChange(id, update) {
  return mutate((next) => {
    const item = productBy(next.products, id);
    if (!item || item.archived || item.type !== 'single') throw new Error('此單品已不存在。');
    const stock = update(item.stock);
    if (!integer(stock)) throw new Error('庫存須為 0 至 999,999 的整數。');
    item.stock = stock;
  });
}

function renderInventory() {
  const active = state.products.filter((item) => !item.archived);
  keepFocus(() => byId('inventory-list').replaceChildren(...active.map((item) => {
    const controls = el('div', { class: 'row-controls' });
    if (item.type === 'single') {
      const stock = el('input', { class: 'stock-input', type: 'number', inputmode: 'numeric', min: 0, max: LIMIT, step: 1,
        value: item.stock, 'aria-label': item.name + '現有庫存',
        onchange: (event) => stockChange(item.id, () => event.target.value === '' ? NaN : Number(event.target.value)),
        onkeydown: (event) => { if (event.key === 'Enter') event.target.blur(); },
      });
      const minus = focusKey(button(null, () => stockChange(item.id, (value) => Math.max(0, value - 1)), 'icon-button', 'minus'), 'stock-minus-' + item.id);
      const plus = focusKey(button(null, () => stockChange(item.id, (value) => value + 1), 'icon-button', 'plus'), 'stock-plus-' + item.id);
      minus.setAttribute('aria-label', item.name + '庫存減一');
      plus.setAttribute('aria-label', item.name + '庫存加一');
      minus.disabled = !item.stock;
      plus.disabled = item.stock >= LIMIT;
      controls.append(el('div', { class: 'stepper' }, minus, stock, plus));
    } else {
      controls.append(el('span', { class: 'muted' }, '可售 ' + available(item, state.products) + ' 組'));
    }
    controls.append(button('編輯', () => editProduct(item), 'button', 'pencil'), button('刪除', () => deleteProduct(item), 'text-button'));
    const detail = item.type === 'bundle' ? item.recipe.map((part) => productBy(state.products, part.id)?.name + ' × ' + part.quantity).join('、') : '初始庫存 ' + item.initial;
    return el('div', { class: 'inventory-row' }, el('div', { class: 'row-title' }, photo(item, 'thumb'),
      el('div', {}, el('strong', {}, item.name), el('br'), el('small', {}, item.category + ' · ' + money(item.price) + ' · ' + detail))), controls);
  })));
  if (!active.length) byId('inventory-list').append(empty('package-open', '尚無商品', '使用「新增商品」建立第一項商品。'));
  icons();
}

async function deleteProduct(item) {
  if (!await confirmAction('刪除商品？', '「' + item.name + '」將從商品清單及購物車移除。既有銷售紀錄會保留。', '刪除商品')) return;
  mutate((next) => {
    if (next.products.some((product) => !product.archived && product.recipe?.some((part) => part.id === item.id))) {
      throw new Error('仍有套組包含此單品，請先編輯或刪除該套組。');
    }
    const record = productBy(next.products, item.id);
    record.archived = true;
    record.image = '';
  }, '已刪除商品', () => { cart.delete(item.id); if (!cart.size) clearCart(); });
}

const form = byId('product-form');
const fields = form.elements;
let editing = null;
let editorImage = '';
let imageTask = 0;

function editorError(message = '') {
  byId('editor-error').textContent = message;
  byId('editor-error').hidden = !message;
}

function editorType() {
  const bundle = fields.type.value === 'bundle';
  byId('recipe-field').hidden = !bundle;
  byId('initial-field').hidden = bundle;
  fields.initial.disabled = bundle;
  fields.category.readOnly = bundle;
  if (bundle) fields.category.value = '套組';
  else if (fields.category.value === '套組') fields.category.value = '周邊';
  for (const row of byId('recipe').querySelectorAll('[data-part]')) {
    const [check, count] = row.querySelectorAll('input');
    check.disabled = !bundle;
    count.disabled = !bundle || !check.checked;
  }
}

function previewImage() {
  byId('image-preview').replaceChildren(photo({ image: editorImage, name: fields.name.value }, 'thumb'));
  byId('remove-image').hidden = !editorImage;
}

function editProduct(item = null) {
  editing = item;
  imageTask++;
  form.reset();
  byId('save-product').disabled = false;
  editorError();
  editorImage = item?.image || '';
  byId('editor-title').textContent = item ? '編輯商品' : '新增商品';
  fields.type.value = item?.type || 'single';
  fields.type.disabled = Boolean(item);
  fields.name.value = item?.name || '';
  fields.category.value = item?.category || '新刊';
  fields.price.value = item?.price ?? '';
  fields.initial.value = item?.initial ?? 0;
  const options = [...new Set([...categories, ...state.products.filter((product) => !product.archived).map((product) => product.category)])];
  byId('category-options').replaceChildren(...options.filter((category) => category !== '套組').map((category) => el('option', { value: category })));
  const singles = state.products.filter((product) => !product.archived && product.type === 'single');
  byId('recipe').replaceChildren(...singles.map((single) => {
    const part = item?.recipe?.find(({ id }) => id === single.id);
    const count = el('input', { type: 'number', inputmode: 'numeric', min: 1, max: LIMIT, step: 1, value: part?.quantity || 1,
      disabled: !part, 'aria-label': single.name + '套組數量' });
    const check = el('input', { type: 'checkbox', checked: Boolean(part),
      onchange: (event) => { count.disabled = !event.target.checked; } });
    return el('div', { class: 'recipe-row', 'data-part': single.id }, el('label', {}, check, single.name), count);
  }));
  if (!singles.length) byId('recipe').append(el('p', { class: 'muted' }, '請先新增至少一項單品。'));
  editorType();
  previewImage();
  byId('editor').showModal();
  fields.name.focus();
}

async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = el('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL('image/jpeg', 0.77);
    if (!result.startsWith('data:image/jpeg;base64,') || result.length > 300000) throw new Error();
    return result;
  } finally {
    URL.revokeObjectURL(url);
  }
}

byId('new-product').onclick = () => editProduct();
fields.type.onchange = editorType;
fields.name.oninput = previewImage;
byId('product-image').onchange = async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const task = ++imageTask;
  byId('save-product').disabled = true;
  editorError();
  try {
    const image = await compressImage(file);
    if (task === imageTask) { editorImage = image; previewImage(); }
  } catch {
    if (task === imageTask) editorError('無法讀取圖片，請選擇可開啟的 JPG、PNG 或 WebP。');
  } finally {
    if (task === imageTask) byId('save-product').disabled = false;
  }
};
byId('remove-image').onclick = () => {
  imageTask++;
  editorImage = '';
  byId('product-image').value = '';
  byId('save-product').disabled = false;
  previewImage();
  editorError();
};
form.onsubmit = (event) => {
  event.preventDefault();
  const name = fields.name.value.trim();
  const type = fields.type.value;
  const category = fields.category.value.trim();
  const price = Number(fields.price.value);
  const initial = Number(fields.initial.value);
  const recipe = [...byId('recipe').querySelectorAll('[data-part]')].filter((row) => row.querySelector('input').checked)
    .map((row) => ({ id: row.dataset.part, quantity: Number(row.querySelector('input[type=number]').value) }));
  if (!name || !category || (type === 'single' && category === '套組')) return editorError('請填寫有效的品名及分類。');
  if (type === 'bundle' && (!recipe.length || recipe.some((part) => !integer(part.quantity) || !part.quantity))) return editorError('請勾選單品，並輸入每項單品的數量。');
  const draft = { id: editing?.id || uid(), name, type, category, price, image: editorImage };
  mutate((next) => {
    const current = productBy(next.products, draft.id);
    if (editing && (!current || current.archived)) throw new Error('此商品已不存在。');
    if (type === 'bundle') {
      if (recipe.some((part) => {
        const single = productBy(next.products, part.id);
        return !single || single.archived || single.type !== 'single';
      })) throw new Error('套組包含已移除的單品，請重新開啟編輯。');
      draft.recipe = recipe;
    } else Object.assign(draft, { initial, stock: current?.stock ?? initial });
    if (current) Object.assign(current, draft);
    else next.products.push(draft);
  }, '已儲存商品', () => byId('editor').close());
};
document.querySelectorAll('[data-close]').forEach((node) => {
  node.onclick = () => byId(node.dataset.close).close();
});

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = el('a', { href: url, download: name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function settings(data) {
  const require = (valid) => { if (!valid) throw new Error('設定檔格式錯誤，或套組含有無效單品。'); };
  require(data?.version === 1 && Array.isArray(data.products));
  const ids = new Set();
  const products = data.products.map((item) => {
    require(item && typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(item.id) && !ids.has(item.id));
    ids.add(item.id);
    require(typeof item.name === 'string' && item.name.trim() && item.name.length <= 80);
    require(typeof item.category === 'string' && item.category.trim() && item.category.length <= 20);
    require(integer(item.price) && ['single', 'bundle'].includes(item.type));
    require(typeof item.image === 'string' && (item.image === '' || Object.values(demo).includes(item.image) ||
      (item.image.length <= 300000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(item.image))));
    const result = { id: item.id, name: item.name.trim(), category: item.category.trim(), type: item.type, price: item.price, image: item.image };
    if (item.type === 'single') {
      require(result.category !== '套組' && integer(item.initial) && integer(item.stock));
      return { ...result, initial: item.initial, stock: item.stock };
    }
    require(Array.isArray(item.recipe) && item.recipe.length && result.category === '套組');
    const partsSeen = new Set();
    return { ...result, recipe: item.recipe.map((part) => {
      require(part && typeof part.id === 'string' && !partsSeen.has(part.id) && integer(part.quantity) && part.quantity > 0);
      partsSeen.add(part.id);
      return { id: part.id, quantity: part.quantity };
    }) };
  });
  const singles = new Set(products.filter((item) => item.type === 'single').map((item) => item.id));
  require(products.every((item) => !item.recipe || item.recipe.every((part) => singles.has(part.id))));
  return products;
}

byId('export').onclick = () => {
  download('doujin-pos-settings.json', JSON.stringify({ version: 1, products: state.products.filter((item) => !item.archived) }, null, 2), 'application/json');
};
byId('import').onclick = () => byId('import-file').click();
byId('import-file').onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let imported;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('設定檔過大，請縮小商品圖片後再試。');
    imported = settings(JSON.parse(await file.text()));
  } catch (error) {
    return notify(error instanceof SyntaxError ? '無法解析 JSON 設定檔。' : error.message);
  }
  if (!await confirmAction('匯入商品設定？', '將以檔案中的 ' + imported.length + ' 項商品與庫存取代目前清單，並清空購物車。既有銷售紀錄會保留。', '匯入並取代')) return;
  mutate((next) => {
    const ids = new Set(imported.map((item) => item.id));
    if (next.products.some((item) => ids.has(item.id) && item.type !== productBy(imported, item.id).type)) throw new Error('同一商品識別碼的類型不同，無法匯入。');
    const archived = next.products.filter((item) => !ids.has(item.id)).map((item) => ({ ...item, image: '', archived: true }));
    next.products = [...imported, ...archived];
  }, '已匯入商品設定', clearCart);
};

function report() {
  const sales = state.sales.filter((sale) => !sale.voided);
  const totals = new Map();
  for (const sale of sales) {
    for (const line of sale.lines) {
      for (const part of line.components) {
        const current = totals.get(part.id) || { quantity: 0, amount: 0 };
        current.quantity += part.quantity;
        current.amount += part.amount;
        totals.set(part.id, current);
      }
    }
  }
  const rows = state.products.filter((item) => item.type === 'single' && (!item.archived || totals.has(item.id)))
    .map((item) => ({ ...item, ...(totals.get(item.id) || { quantity: 0, amount: 0 }) }))
    .sort((first, second) => second.quantity - first.quantity || second.amount - first.amount);
  return { sales, rows, revenue: sum(sales.map((sale) => sale.total)) };
}

async function revertSale(sale) {
  if (!await confirmAction('作廢這筆交易？', '這筆 ' + money(sale.total) + ' 的交易將作廢，並按成交時的明細回補單品庫存。', '確認作廢')) return;
  mutate((next) => {
    const record = next.sales.find(({ id }) => id === sale.id);
    if (!record || record.voided) throw new Error('這筆交易已作廢。');
    for (const line of record.lines) {
      for (const { id, quantity } of line.components) productBy(next.products, id).stock += quantity;
    }
    record.voided = new Date().toISOString();
  }, '交易已作廢，庫存已回補');
}

function renderSales() {
  const current = report();
  byId('stats').replaceChildren(...[['總營業額', money(current.revenue)], ['總成交筆數', number.format(current.sales.length) + ' 筆']].map(([label, value]) =>
    el('div', { class: 'panel stat' }, el('span', { class: 'muted' }, label), el('strong', {}, value))));
  byId('ranking').replaceChildren(current.rows.length ? el('div', { class: 'scroll-table' }, el('table', {},
    el('thead', {}, el('tr', {}, ...['品名', '售出總數', '剩餘庫存', '單品總銷售額'].map((label) => el('th', { scope: 'col' }, label)))),
    el('tbody', {}, ...current.rows.map((item) => el('tr', {},
      el('td', {}, item.name + (item.archived ? '（已刪除）' : '')), el('td', {}, item.quantity), el('td', {}, item.stock), el('td', {}, money(item.amount)))))))
    : empty('chart-no-axes-column-increasing', '尚無單品'));
  byId('sales-list').replaceChildren(...state.sales.map((sale) => el('article', { class: 'sales-row' + (sale.voided ? ' voided' : '') },
    el('div', {}, el('small', {}, new Date(sale.at).toLocaleString('zh-TW')),
      el('p', {}, sale.lines.map((line) => line.name + ' × ' + line.quantity).join('、'))),
    el('strong', {}, money(sale.total)), sale.voided ? el('span', { class: 'muted' }, '已作廢') : button('作廢／退貨', () => revertSale(sale), 'button'))));
  if (!state.sales.length) byId('sales-list').append(empty('receipt-text', '尚無結帳紀錄'));
  icons();
}

byId('csv').onclick = () => {
  const rows = [['品名', '單價', '初始庫存', '售出總數', '剩餘庫存', '單品總銷售額'],
    ...report().rows.map((item) => [item.name, item.price, item.initial, item.quantity, item.stock, item.amount])];
  const cell = (value) => {
    if (typeof value === 'number') return value;
    const text = /^[\s]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  download('doujin-pos-sales.csv', '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n', 'text/csv;charset=utf-8');
};

function render() {
  if (view === 'pos') renderPOS();
  if (view === 'inventory') renderInventory();
  if (view === 'sales') renderSales();
}

document.querySelectorAll('[data-view]').forEach((control) => {
  control.onclick = () => {
    view = control.dataset.view;
    for (const node of document.querySelectorAll('[data-view]')) {
      const active = node === control;
      byId(node.dataset.view).hidden = !active;
      node.classList.toggle('selected', active);
      if (active) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    }
    render();
    window.scrollTo(0, 0);
  };
});

window.addEventListener('storage', (event) => {
  if (event.key !== KEY && event.key !== null) return;
  try { state = readState(); render(); } catch { notify('無法讀取其他分頁更新的資料。'); }
});

let installEvent;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installEvent = event;
  byId('install').hidden = false;
});
byId('install').onclick = async () => {
  if (!installEvent) return;
  const request = installEvent;
  installEvent = null;
  byId('install').hidden = true;
  await request.prompt();
};
window.addEventListener('appinstalled', () => { byId('install').hidden = true; });

let offlineReady = false;
function offlineStatus(label) {
  const status = byId('offline-status');
  status.textContent = label || (navigator.onLine ? '離線可用' : '離線模式');
  status.parentElement.classList.toggle('pending', !offlineReady);
}

offlineStatus('準備離線功能');
if ('serviceWorker' in navigator) {
  const worker = navigator.serviceWorker;
  const markReady = () => {
    offlineReady = true;
    offlineStatus();
  };
  if (worker.controller) markReady();
  worker.ready.then(markReady);
  worker.register('./sw.js').catch(() => {
    if (!offlineReady) offlineStatus('離線功能未啟用');
  });
} else offlineStatus('離線功能未啟用');
for (const event of ['online', 'offline']) window.addEventListener(event, () => { if (offlineReady) offlineStatus(); });
render();
