'use strict';

const KEY = 'doujin-pos-v1';
const OPERATOR_KEY = 'doujin-pos-operator';
const VERSION = '1.6.9';
const BACKUP_FORMAT = 'doujin-pos-backup';
const LIMIT = 999999;
const CASH_LIMIT = 999999999999;
const kinds = ['吊飾', '立牌', '明信片', '貼紙'];
const schoolLabels = new Map([
  ['阿拜多斯高中', '阿拜多斯'], ['格黑娜學園', '格黑娜'], ['千年科學學園', '千年'],
  ['三一綜合學園', '三一'], ['百鬼夜行聯合學園', '百鬼夜行'], ['山海經高級中學', '山海經'],
  ['赤冬聯邦學園', '赤冬'], ['女武神警察學園', '女武神'], ['SRT特殊學園', 'SRT'], ['奧利斯分校', '奧利斯'],
  ['高地人鐵道學園', '高地人'], ['狂獵藝術學院', '狂獵'], ['奧德賽海洋學園', '奧德賽'], ['克洛盧斯學園', '克洛盧斯'],
]);
const schoolsByShortName = new Map([...schoolLabels].map(([school, shortName]) => [shortName, school]));
const devisGroups = ['ReGLOSS', 'FLOW GLOW'];
const hololiveBranches = new Map([
  ['EN', ['EN1', 'EN2', 'EN3', 'EN4']],
  ['JP', ['JP0', 'JP1', 'JP2', 'JP3', 'JP4', 'JP5', 'JP6', 'GAMERS', 'DEV_IS', ...devisGroups]],
  ['ID', ['ID1', 'ID2', 'ID3']],
]);
const hololiveBranchByGroup = new Map([...hololiveBranches].flatMap(([branch, groups]) =>
  [branch, ...groups].map((group) => [group, branch])));
const hololiveGroups = [...hololiveBranchByGroup.keys(), '畢業生'];
const hololiveGroupNames = new Map(hololiveGroups.map((group) => [group.toLowerCase().replace(/\s+/g, ''), group]));
const workGroups = new Map([
  ['Hololive', hololiveGroups],
  ['Pokemon', ['訓練家', ...['一般', '火', '水', '電', '草', '冰', '格鬥', '毒', '地面', '飛行', '超能力', '蟲',
    '岩石', '幽靈', '龍', '惡', '鋼', '妖精'].map((type) => type + '屬性')]],
  ['蔚藍檔案', [...schoolLabels.keys()]],
  ['原創', []], ['其他二創', []],
]);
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
const searchKey = (value) => value.normalize('NFKC').toLocaleLowerCase();
const studentKey = (value) => searchKey(value).replace(/\s+/g, '').replace(/^#/, '').replace(/\([^()]*\)$/, '');
const studentSchools = new Map();
for (const [school, names] of Object.entries(blueArchiveStudentNames)) {
  for (const name of names) {
    const key = studentKey(name);
    // A name shared by students from different schools needs an explicit tag group.
    studentSchools.set(key, studentSchools.has(key) && studentSchools.get(key) !== school ? '' : school);
  }
}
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
      { id: 'demo-stand', name: '小葵・壓克力立牌', category: '周邊', kind: '立牌', price: 180, initial: 8 },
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
let receipt = null;
let recalledOrder = null;
const holdStatuses = ['held', 'completed', 'discarded', 'withdrawn'];
let state;
let view = 'pos';
let filter = '';
let workFilter = '';
let hololiveBranch = '';
let groupFilters = [];
let tagFilter = '';
let reportFilter;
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

function recordChanges(before, after) {
  const previous = new Map(before.map((item) => [item.id, item]));
  return after.flatMap((item) => {
    const original = previous.get(item.id);
    const keys = new Set([...Object.keys(original ?? {}), ...Object.keys(item)]);
    keys.delete('id');
    const fields = [...keys].filter((key) => JSON.stringify(original?.[key]) !== JSON.stringify(item[key]))
      .map((key) => ({ key, before: original?.[key], after: item[key] }));
    return fields.length ? [{ id: item.id, name: item.name, created: !original, fields }] : [];
  });
}

function productOrderChange(before, after) {
  const original = before.map(({ id }) => id);
  const updated = after.map(({ id }) => id);
  const known = new Set(original);
  return updated.filter((id) => known.has(id)).some((id, index) => original[index] !== id)
    ? { before: original, after: updated } : undefined;
}

async function mutate(action, change, success, afterSave, onError = notify) {
  if (!writable) return notify('本機儲存無法使用。');
  if (busy) return;
  busy = true;
  try {
    const write = () => {
      const next = readState();
      const before = structuredClone(next.products);
      const eventsBefore = structuredClone(next.events ?? []);
      const tagsBefore = structuredClone(next.tagCatalog ?? []);
      const holdsBefore = structuredClone(next.heldOrders ?? []);
      const effect = change(next);
      const products = recordChanges(before, next.products);
      const events = recordChanges(eventsBefore, next.events ?? []);
      const tagChanges = recordChanges(tagsBefore, next.tagCatalog ?? []);
      const holdChanges = recordChanges(holdsBefore, next.heldOrders ?? []);
      const productOrder = productOrderChange(before, next.products);
      if (products.length || events.length || tagChanges.length || holdChanges.length || productOrder || effect?.checkoutId || effect?.saleChange) {
        (next.audit ??= []).unshift({
          id: uid(), at: new Date().toISOString(), action, operator: byId('audit-operator').value.trim(),
          products, events, tagChanges, holdChanges, productOrder, ...effect,
        });
      }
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
    onError(error.message);
    try { state = readState(); } catch { /* Keep the last readable state. */ }
  } finally {
    busy = false;
    render();
  }
}

function parts(product) {
  return product.type === 'bundle' ? product.recipe : [{ id: product.id, quantity: 1 }];
}

function sellable(item, products) {
  return item && !item.archived && parts(item).every(({ id }) => {
    const component = productBy(products, id);
    return component?.type === 'single' && !component.archived;
  });
}

function bookStock(item, products) {
  if (item.type === 'single') return item.stock;
  return Math.max(0, Math.min(...item.recipe.map(({ id, quantity }) =>
    Math.floor(productBy(products, id).stock / quantity))));
}

function order(products) {
  const lines = [];
  const stockUsed = new Map();
  let valid = true;
  for (const [id, quantity] of cart) {
    const item = productBy(products, id);
    if (!sellable(item, products)) valid = false;
    if (!item) continue;
    lines.push({ item, quantity });
    for (const component of parts(item)) {
      stockUsed.set(component.id, (stockUsed.get(component.id) || 0) + component.quantity * quantity);
    }
  }
  return { lines, stockUsed, valid, count: sum([...cart.values()]), total: sum(lines.map(({ item, quantity }) => item.price * quantity)) };
}

function setCartQuantity(id, quantity) {
  const current = cart.get(id) || 0;
  if (!integer(quantity) || (quantity > current && !sellable(productBy(state.products, id), state.products))) {
    renderPOS();
    return;
  }
  receipt = null;
  if (quantity > 0) cart.set(id, quantity);
  else cart.delete(id);
  if (!cart.size) clearCart();
  renderPOS();
}

function adjustCart(id, delta) {
  setCartQuantity(id, (cart.get(id) || 0) + delta);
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

const productKind = (item) => item.kind ?? (kinds.includes(item.category) ? item.category : '');
const availableTags = (data) => (data.tagCatalog ?? []).filter((tag) => !tag.archived);
const activeTagMap = (data) => new Map(availableTags(data).map((tag) => [tag.id, tag]));

function groupKey(work, group) {
  if (work === 'Hololive') {
    const key = searchKey(group).replace(/\s+/g, '');
    const generation = key.replace(/^(\d+)期生?$/, 'jp$1').replace(/^(en|jp|id)(\d+)期生?$/, '$1$2');
    return hololiveGroupNames.get(generation) ?? (key === 'devis' ? 'DEV_IS' : group);
  }
  if (work === '蔚藍檔案') return schoolsByShortName.get(group) ?? group;
  return work === 'Pokemon' && workGroups.get(work).includes(group + '屬性') ? group + '屬性' : group;
}

function groupLabel(work, group) {
  if (work === '蔚藍檔案') return schoolLabels.get(group) ?? group;
  return work === 'Pokemon' && workGroups.get(work).includes(group) ? group.replace(/屬性$/, '') : group;
}

function groupsFor(work, tags) {
  const saved = tags.filter((tag) => tag.work === work).flatMap((tag) => tag.groups.map((group) => groupKey(work, group)));
  return [...new Set([...(workGroups.get(work) ?? []), ...saved])];
}

function classifiedTag(tag, productWork) {
  const work = tag.work || productWork;
  const names = searchKey(tag.name).split(/[、,;|/\r\n]/).map(studentKey).filter(Boolean);
  const labelKey = (group) => searchKey(group).replace(/\s+/g, '');
  if (work === 'Hololive') {
    const groups = [...new Set(names.map((name) => groupKey(work, name)).filter((group) => hololiveGroups.includes(group)))];
    if (tag.groups.length) {
      const unitGroups = groups.filter((group) => devisGroups.includes(group));
      return unitGroups.length && tag.groups.some((group) => groupKey(work, group) === 'DEV_IS')
        ? { ...tag, work, groups: [...new Set([...tag.groups, ...unitGroups])] } : tag;
    }
    return groups.length ? { ...tag, work, groups } : tag;
  }
  if (tag.groups.length) return tag;
  const findNamedGroups = (work) => workGroups.get(work).filter((group) =>
    names.includes(labelKey(group)) || names.includes(labelKey(groupLabel(work, group))));
  if (work && work !== '蔚藍檔案') {
    const groups = findNamedGroups(work);
    return groups.length ? { ...tag, work, groups } : tag;
  }
  const groups = [...new Set([...findNamedGroups('蔚藍檔案'), ...names.map((name) => studentSchools.get(name))].filter(Boolean))];
  return groups.length ? { ...tag, work: '蔚藍檔案', groups } : tag;
}

function productTags(item, definitions) {
  const tags = (item.tagIds ?? []).map((id) => definitions.get(id)).filter(Boolean);
  const legacy = (item.tags ?? []).map((name) => ({ id: 'legacy:' + searchKey(name), name, groups: [] }));
  return [...tags, ...legacy].map((tag) => classifiedTag(tag, item.work));
}

function filterButtons(container, options, selected, onChange, label = (option) => option) {
  byId(container).replaceChildren(...['', ...options].map((option) =>
    el('button', { type: 'button', class: 'filter', 'aria-pressed': String(option ? selected.includes(option) : !selected.length),
      'data-focus-key': container + '-' + option, onclick: () => { onChange(option); renderPOS(); } }, option ? label(option) : '全部')));
}

function renderPOS() {
  keepFocus(() => {
    const active = state.products.filter((item) => !item.archived);
    const event = activeEvent(state);
    byId('pos-event').textContent = event ? '場次 · ' + event.name : '尚未開場';
    const definitions = activeTagMap(state);
    const hololive = workFilter === 'Hololive';
    const items = active.map((item) => ({ item, tags: productTags(item, definitions) }));
    const workGroupsOf = (tags) => tags.filter((tag) => tag.work === workFilter)
      .flatMap((tag) => tag.groups.map((group) => groupKey(tag.work, group)));
    const inBranch = hololiveBranch ? items.filter(({ tags }) => workGroupsOf(tags).some((group) =>
      hololiveBranchByGroup.get(group) === hololiveBranch)) : items;
    const availableGroups = groupsFor(workFilter, [...definitions.values()]);
    const branchGroups = hololiveBranch ? new Set(inBranch.flatMap(({ tags }) => workGroupsOf(tags))) : null;
    const groupOptions = hololive ? [...(hololiveBranches.get(hololiveBranch) ?? []), '畢業生',
      ...availableGroups.filter((group) => group !== '畢業生' && !hololiveBranchByGroup.has(group) &&
        (!branchGroups || branchGroups.has(group)))] : availableGroups;
    groupFilters = groupFilters.filter((group) => groupOptions.includes(group));
    const matchesGroups = (tag) => tag.work === workFilter && groupFilters.every((group) =>
      tag.groups.some((entry) => {
        const key = groupKey(tag.work, entry);
        return key === group || (hololive && group === 'DEV_IS' && devisGroups.includes(key));
      }));
    const inWork = inBranch.filter(({ item, tags }) => {
      if (!workFilter) return true;
      if (groupFilters.length) return tags.some(matchesGroups);
      return item.work === workFilter || tags.some((tag) => tag.work === workFilter);
    });
    const tagSelect = byId('tag-filter');
    const tagKey = (tag) => searchKey(tag.name.trim().replace(/^[#＃]\s*/, ''));
    const tags = new Map(items.flatMap(({ tags }) => tags.map((tag) => [tagKey(tag), tag.name])).filter(([key]) => key));
    if (tagFilter && !inWork.some(({ tags }) => tags.some((tag) => tagKey(tag) === tagFilter))) tagFilter = '';
    tagSelect.replaceChildren(el('option', { value: '' }, '所有標籤'), ...[...tags]
      .sort((first, second) => first[1].localeCompare(second[1], 'zh-TW'))
      .map(([id, label]) => el('option', { value: id }, label)));
    tagSelect.value = tagFilter;
    tagSelect.disabled = !tags.size;
    const matchingTags = tagFilter ? inWork.filter(({ tags }) => tags.some((tag) => tagKey(tag) === tagFilter)) : inWork;
    const usedKinds = new Set(matchingTags.map(({ item }) => productKind(item)));
    const kindOptions = workFilter || tagFilter ? kinds.filter((kind) => usedKinds.has(kind)) : kinds;
    if (!kindOptions.includes(filter)) filter = '';
    const terms = searchKey(byId('product-search').value).trim().split(/\s+/).filter(Boolean);
    const shown = matchingTags.filter(({ item, tags }) => {
      const names = tags.map(({ name }) => searchKey(name));
      const name = searchKey(item.name);
      return (!filter || productKind(item) === filter) &&
        terms.every((term) => term.startsWith('#') ? names.some((tag) => tag.includes(term.slice(1)))
          : name.includes(term) || names.some((tag) => tag.includes(term)));
    });
    const current = order(state.products);
    filterButtons('work-filters', [...workGroups.keys()], workFilter ? [workFilter] : [], (work) => {
      if (workFilter !== work) {
        hololiveBranch = '';
        groupFilters = [];
      }
      workFilter = work;
    });
    byId('hololive-branch-row').hidden = !hololive;
    if (hololive) filterButtons('hololive-branches', [...hololiveBranches.keys()], hololiveBranch ? [hololiveBranch] : [], (branch) => {
      hololiveBranch = branch;
      groupFilters = [];
    });
    byId('group-filter-row').hidden = !workFilter || !groupOptions.length;
    filterButtons('group-filters', groupOptions, groupFilters, (group) => {
      if (!group) groupFilters = [];
      else if (workFilter !== 'Pokemon') groupFilters = [group];
      else if (groupFilters.includes(group)) groupFilters = groupFilters.filter((value) => value !== group);
      else groupFilters = [...groupFilters, group];
    }, (group) => groupLabel(workFilter, group));
    byId('kind-filter-row').hidden = !kindOptions.length;
    filterButtons('filters', kindOptions, filter ? [filter] : [], (kind) => { filter = kind; });
    byId('product-count').textContent = shown.length + ' 項商品';
    byId('products').replaceChildren(...shown.map(({ item }) => {
      const addable = sellable(item, state.products);
      const quantity = cart.get(item.id) || 0;
      const price = '$' + number.format(item.price);
      const label = item.name + '，' + money(item.price) + (quantity ? '，已選 ' + quantity : '');
      const add = el('button', { class: 'product-main', type: 'button', disabled: !addable, 'data-focus-key': 'add-' + item.id,
        'aria-label': addable ? label : label + '，商品需更新', onclick: () => adjustCart(item.id, 1) },
      photo(item, 'product-photo'), el('div', { class: 'product-info' },
        el('strong', { class: 'product-name' }, item.name), el('span', { class: 'price' }, price)));
      const minus = focusKey(button(null, () => adjustCart(item.id, -1), 'icon-button subtract', 'minus'), 'remove-' + item.id);
      minus.setAttribute('aria-label', '減少一件 ' + item.name);
      minus.hidden = !quantity;
      return el('article', { class: 'product' + (quantity ? ' picked' : '') }, add, minus);
    }));
    if (!shown.length) byId('products').append(empty('package-open', '沒有符合的商品'));
    byId('cart-count').textContent = current.count;
    byId('clear-cart').disabled = !current.count;
    byId('cart-lines').replaceChildren(...current.lines.map(({ item, quantity }) => {
      const minus = focusKey(button(null, () => adjustCart(item.id, -1), 'icon-button', 'minus'), 'cart-minus-' + item.id);
      const plus = focusKey(button(null, () => adjustCart(item.id, 1), 'icon-button', 'plus'), 'cart-plus-' + item.id);
      minus.setAttribute('aria-label', '減少一件 ' + item.name);
      plus.setAttribute('aria-label', '增加一件 ' + item.name);
      plus.disabled = !sellable(item, state.products) || quantity === LIMIT;
      const count = focusKey(el('input', { type: 'text', class: 'cart-quantity', inputmode: 'numeric',
        maxlength: String(LIMIT).length, value: quantity, 'aria-label': item.name + '結帳數量',
        oninput: ({ target }) => { target.value = target.value.normalize('NFKC').replace(/[^0-9]/g, ''); },
        onchange: ({ target }) => { if (target.value !== '') setCartQuantity(item.id, Number(target.value)); else target.value = quantity; },
        onkeydown: (event) => { if (event.key === 'Enter') event.target.blur(); },
      }), 'cart-quantity-' + item.id);
      return el('div', { class: 'cart-line' }, el('div', { class: 'row-title' }, photo(item, 'cart-thumb'),
        el('div', {}, el('strong', {}, item.name), el('small', {}, money(item.price * quantity)))),
        el('div', { class: 'stepper' }, minus, count, plus));
    }));
    if (!current.lines.length) byId('cart-lines').append(empty('shopping-bag', '購物車是空的', '點選左側或上方商品開始點單'));
    byId('cart-jump').hidden = !current.count && !receipt;
    $('#cart-jump span').textContent = receipt ? '結帳完成' : '結帳 · ' + current.count + ' 件 · ' + money(current.total);
    renderCheckoutResult();
    refreshHeldOrders();
    byId('total').textContent = money(current.total);
    renderCash(current);
  });
  icons();
}

byId('product-search').oninput = renderPOS;
byId('tag-filter').onchange = ({ target }) => {
  tagFilter = target.value;
  if (tagFilter) {
    filter = '';
    workFilter = '';
    hololiveBranch = '';
    groupFilters = [];
    byId('product-search').value = '';
  }
  renderPOS();
};
byId('pos-event').onclick = () => $('[data-view="events"]').click();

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
  byId('cart-warning').textContent = warning ? '購物車含已移除或需更新的商品。請調整品項後再結帳。' : '';
  byId('pay').disabled = !writable || busy || !current.count || !current.valid || input.value === '' || short;
  byId('hold-cart').disabled = !writable || busy || !current.count || !current.valid;
  $('#cash-presets').querySelectorAll('button').forEach((preset) => { preset.disabled = !current.count; });
  byId('cash-keypad').querySelectorAll('button').forEach((key) => { key.disabled = !current.count; });
}

function clearCart() {
  cart.clear();
  recalledOrder = null;
  receipt = null;
  byId('cash').value = '';
  byId('checkout-error').hidden = true;
}

let confirmPending = false;

function confirmAction(title, message, label) {
  if (confirmPending) return Promise.resolve(false);
  const dialog = byId('confirm');
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = message;
  byId('confirm-ok').textContent = label;
  dialog.returnValue = '';
  dialog.showModal();
  confirmPending = true;
  return new Promise((resolve) => dialog.addEventListener('close', () => {
    confirmPending = false;
    resolve(dialog.returnValue === 'ok');
  }, { once: true }));
}

byId('cash').addEventListener('input', (event) => {
  event.target.value = event.target.value.normalize('NFKC').replace(/[^0-9]/g, '');
  renderCash();
});
byId('cash-presets').addEventListener('click', (event) => {
  const preset = event.target.closest('[data-cash]')?.dataset.cash;
  if (!preset) return;
  const cash = byId('cash');
  cash.value = preset === 'exact' ? order(state.products).total : preset === 'plus' ? Math.min(CASH_LIMIT, Number(cash.value) + 100) : preset;
  renderCash();
});
const cashKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '清除', '0', '倒退'];
byId('cash-keypad').replaceChildren(...cashKeys.map((key) => {
  const control = button(key === '倒退' ? null : key, () => {
    const cash = byId('cash');
    if (key === '清除') cash.value = '';
    else if (key === '倒退') cash.value = cash.value.slice(0, -1);
    else if (cash.value.length < cash.maxLength) cash.value = (cash.value + key).replace(/^0+(?=\d)/, '');
    renderCash();
  }, 'cash-key', key === '倒退' ? 'delete' : null);
  if (key === '倒退') control.setAttribute('aria-label', '刪除最後一位');
  return control;
}));
const tabletWidth = '(max-width: 1400px) and (any-pointer: coarse)';
const compactCheckout = matchMedia('(max-width: 650px), ' + tabletWidth);
const checkoutSheet = byId('checkout-sheet');
function placeCheckout() {
  byId('pos').classList.toggle('sheet-checkout', compactCheckout.matches);
  if (compactCheckout.matches) checkoutSheet.append(byId('checkout'));
  else {
    if (checkoutSheet.open) checkoutSheet.close();
    byId('pos').insertBefore(byId('checkout'), byId('cart-jump'));
  }
  byId('checkout-close').hidden = !compactCheckout.matches;
}
compactCheckout.addEventListener('change', placeCheckout);
placeCheckout();
byId('cart-jump').onclick = () => { if (!checkoutSheet.open) checkoutSheet.showModal(); };
function renderCheckoutResult() {
  const completed = Boolean(receipt);
  byId('cart-heading').textContent = completed ? '結帳完成' : '結帳明細';
  for (const id of ['cart-count', 'clear-cart', 'cart-lines', 'checkout-payment']) byId(id).hidden = completed;
  byId('checkout-result').hidden = !completed;
  if (receipt) {
    byId('receipt-total').textContent = money(receipt.total);
    byId('receipt-cash').textContent = money(receipt.cash);
    byId('receipt-change').textContent = money(receipt.cash - receipt.total);
  }
}

function nextSale() {
  receipt = null;
  if (checkoutSheet.open) checkoutSheet.close();
  renderPOS();
}

byId('checkout-close').onclick = nextSale;
byId('next-sale').onclick = nextSale;
checkoutSheet.addEventListener('cancel', (event) => {
  if (!receipt) return;
  event.preventDefault();
  nextSale();
});
byId('clear-cart').onclick = async () => {
  if (await confirmAction('清空購物車？', '目前選購的品項及實收金額將清除。', '清空購物車')) {
    clearCart();
    renderPOS();
  }
};

const heldDialog = byId('held-orders');

function recallCart(items, saved = null) {
  clearCart();
  for (const { id, quantity } of items) cart.set(id, quantity);
  recalledOrder = saved;
}

function ensureHeldOrder(data, original) {
  const current = productBy(data.heldOrders ?? [], original.id);
  if (!current || current.status !== 'held' || JSON.stringify(current.items) !== JSON.stringify(original.items)) {
    throw new Error('這筆暫掛單已變動，請重新叫回。');
  }
  return current;
}

function refreshHeldOrders() {
  const pending = (state.heldOrders ?? []).filter((item) => item.status === 'held' && item.id !== recalledOrder?.id);
  byId('held-open').hidden = !pending.length;
  byId('held-open').textContent = '暫掛單 ' + number.format(pending.length);
  if (!heldDialog.open) return;
  byId('held-warning').hidden = !cart.size;
  byId('held-list').replaceChildren(...pending.map((saved) => {
    const title = saved.items.map(({ id, quantity }) => (productBy(state.products, id)?.name ?? '已移除商品') + ' × ' + quantity).join('、');
    const recall = button('叫回', () => {
      if (cart.size || busy) return;
      recallCart(saved.items, saved);
      heldDialog.close();
      renderPOS();
      if (compactCheckout.matches) checkoutSheet.showModal();
    }, 'button primary');
    recall.disabled = Boolean(cart.size) || busy;
    return el('div', { class: 'inventory-row' }, el('div', { class: 'held-line' }, el('strong', {}, title),
      el('small', {}, new Date(saved.at).toLocaleString('zh-TW'))), el('div', { class: 'action-group' }, recall,
      button('刪除', () => discardHold(saved), 'button')));
  }));
  if (!pending.length) byId('held-list').append(empty('shopping-bag', '目前沒有暫掛單'));
}

function checkoutError(message) {
  const error = byId('checkout-error');
  error.textContent = message;
  error.hidden = false;
}

byId('held-open').onclick = () => {
  byId('held-error').hidden = true;
  heldDialog.showModal();
  refreshHeldOrders();
  icons();
};

byId('hold-cart').onclick = () => {
  const original = recalledOrder;
  const draft = order(state.products);
  const items = draft.lines.map(({ item, quantity }) => ({ id: item.id, quantity }));
  if (!draft.count || !draft.valid) return;
  const name = '暫掛單 · ' + draft.lines[0].item.name;
  byId('checkout-error').hidden = true;
  byId('hold-cart').disabled = true;
  mutate('暫掛購物車', (next) => {
    const latest = order(next.products);
    if (!latest.valid || JSON.stringify([...cart]) !== JSON.stringify(items.map(({ id, quantity }) => [id, quantity]))) {
      throw new Error('購物車內容已變動，請確認後再暫掛。');
    }
    if (original) Object.assign(ensureHeldOrder(next, original), { name, items });
    else (next.heldOrders ??= []).unshift({ id: uid(), name, at: new Date().toISOString(), items, status: 'held' });
  }, '已暫掛購物車。', () => {
    clearCart();
    if (checkoutSheet.open) checkoutSheet.close();
  }, checkoutError);
};

async function discardHold(saved) {
  if (!await confirmAction('刪除暫掛單？', saved.name, '確認刪除')) return;
  mutate('刪除暫掛單', (next) => { ensureHeldOrder(next, saved).status = 'discarded'; },
    '已刪除暫掛單。', undefined, (message) => {
      byId('held-error').textContent = message;
      byId('held-error').hidden = false;
    });
}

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
  const recalled = recalledOrder;
  const eventId = activeEvent(state)?.id;
  byId('checkout-error').hidden = true;
  const snapshot = ({ lines }) => JSON.stringify(lines.map(({ item, quantity }) => [item.id, item.price, item.recipe, quantity]));
  byId('pay').disabled = true;
  mutate('現金結帳', (next) => {
    const current = order(next.products);
    if (activeEvent(next)?.id !== eventId) throw new Error('目前場次已變動。請確認場次後再結帳。');
    if (!current.count || !current.valid || snapshot(current) !== snapshot(before) || cash < current.total) {
      throw new Error('商品、價格或套組內容已變動，請確認後再結帳。');
    }
    if (recalled) ensureHeldOrder(next, recalled).status = 'completed';
    const lines = current.lines.map(({ item, quantity }) => ({
      id: item.id, name: item.name, price: item.price, quantity,
      components: allocate(item, quantity, next.products),
    }));
    const bonusUsed = [];
    for (const [id, quantity] of current.stockUsed) {
      const item = productBy(next.products, id);
      const bonus = quantity - Math.max(0, item.stock);
      if (bonus > 0) bonusUsed.push({ id, quantity: bonus });
      item.stock -= quantity;
    }
    const id = uid();
    next.sales.unshift({ id, at: new Date().toISOString(), cash, total: current.total, lines, bonusUsed, eventId });
    return { checkoutId: id };
  }, '', () => {
    clearCart();
    receipt = { total: before.total, cash };
    renderCheckoutResult();
    byId('next-sale').focus({ preventScroll: true });
  }, checkoutError);
};

function receiptSummary(received, initial) {
  const bonus = received - initial;
  const difference = bonus < 0 ? '比下單少 ' + number.format(-bonus) + ' 件' : '廠商多送 ' + number.format(bonus) + ' 件';
  return '實際進貨 ' + number.format(received) + ' 件 · ' + difference;
}

function renderInventory() {
  const active = state.products.filter((item) => !item.archived);
  const totals = soldTotals(state.sales);
  byId('reconcile-open').disabled = !writable || !active.some((item) => item.type === 'single');
  keepFocus(() => byId('inventory-list').replaceChildren(...active.map((item) => {
    const controls = el('div', { class: 'row-controls' });
    if (item.type === 'single') {
      controls.append(el('span', { class: 'muted' }, '帳面 ' + number.format(item.stock) + ' 件'));
    } else {
      controls.append(el('span', { class: 'muted' }, sellable(item, state.products)
        ? '帳面 ' + bookStock(item, state.products) + ' 組' : '商品需更新'));
    }
    controls.append(button('編輯', () => editProduct(item), 'button', 'pencil'), button('刪除', () => deleteProduct(item), 'text-button'));
    const detail = item.type === 'bundle'
      ? item.recipe.map((part) => productBy(state.products, part.id)?.name + ' × ' + part.quantity).join('、')
      : '採購 ' + number.format(item.initial) + ' · 損耗／樣品 ' + number.format(item.damagedOrSampleCount ?? 0);
    const checked = item.reconciliation && '上次盤點實剩 ' + number.format(item.reconciliation.remaining) + ' · ' +
      receiptSummary(item.reconciliation.received, item.initial);
    const inferredBonus = totals.get(item.id)?.bonus ?? 0;
    return el('div', { class: 'inventory-row' }, el('div', { class: 'row-title' }, photo(item, 'thumb'),
      el('div', {}, el('strong', {}, item.name), el('br'), el('small', {}, [productKind(item), item.work, money(item.price), detail].filter(Boolean).join(' · ')),
        inferredBonus > 0 && el('small', { class: 'reconcile-note' }, '依負庫存銷售推估贈送 ' + number.format(inferredBonus) + ' 件'),
        checked && el('small', { class: 'reconcile-note' }, checked))), controls);
  })));
  if (!active.length) byId('inventory-list').append(empty('package-open', '尚無商品', '使用「新增商品」建立第一項商品。'));
  icons();
}

function openReconciliation() {
  const dialog = byId('reconcile');
  const list = byId('reconcile-list');
  const save = byId('reconcile-save');
  const feedback = byId('reconcile-error');
  const products = state.products.filter((item) => !item.archived && item.type === 'single');
  const totals = soldTotals(state.sales);
  const rows = [];
  feedback.hidden = true;

  function updatePreview() {
    let filled = 0;
    let invalid = false;
    let addedLoss = 0;
    let bonus = 0;
    let shortage = 0;
    for (const row of rows) {
      const { input, lossInput, preview, item, sold, loss, decrease, increase } = row;
      const newLoss = lossInput.valueAsNumber;
      const remaining = input.valueAsNumber;
      const valid = input.validity.valid && integer(remaining);
      decrease.disabled = !valid || remaining === 0;
      increase.disabled = input.validity.badInput || (valid && remaining === LIMIT);
      invalid ||= !input.validity.valid || !lossInput.validity.valid;
      if (integer(newLoss)) addedLoss += newLoss;
      preview.textContent = '';
      if (!valid) continue;
      filled++;
      const received = sold + loss + (integer(newLoss) ? newLoss : 0) + remaining;
      const difference = received - item.initial;
      bonus += Math.max(0, difference);
      shortage += Math.max(0, -difference);
      preview.textContent = receiptSummary(received, item.initial);
    }
    let summary = '已填 ' + filled + '／' + rows.length + ' 項';
    if (filled) summary += ' · 廠商多送 ' + number.format(bonus) + ' 件';
    if (shortage) summary += ' · 比下單少 ' + number.format(shortage) + ' 件';
    if (addedLoss) summary += ' · 新增損耗 ' + number.format(addedLoss) + ' 件';
    byId('reconcile-summary').textContent = summary;
    save.disabled = busy || invalid || (!filled && !addedLoss);
  }

  list.replaceChildren(...products.map((item) => {
    const sold = totals.get(item.id)?.quantity ?? 0;
    const loss = item.damagedOrSampleCount ?? 0;
    const label = item.name + '實際剩餘可售數量';
    const input = el('input', { type: 'number', class: 'reconcile-input', inputmode: 'numeric',
      min: 0, max: LIMIT, step: 1, placeholder: '—', 'aria-label': label, oninput: updatePreview });
    const adjust = (delta) => {
      const value = input.valueAsNumber;
      input.value = Math.max(0, Math.min(LIMIT, (Number.isFinite(value) ? Math.trunc(value) : 0) + delta));
      updatePreview();
    };
    const decrease = button(null, () => adjust(-1), 'icon-button', 'minus');
    const increase = button(null, () => adjust(1), 'icon-button', 'plus');
    decrease.setAttribute('aria-label', label + '減一');
    increase.setAttribute('aria-label', label + '加一');
    const preview = el('small', { class: 'reconcile-preview' });
    const lossInput = el('input', { type: 'number', class: 'reconcile-loss-input', inputmode: 'numeric',
      min: 0, max: LIMIT, step: 1, placeholder: '0', 'aria-label': item.name + '本次損耗或樣品數量', oninput: updatePreview });
    rows.push({ item, sold, loss, input, lossInput, preview, decrease, increase });
    return el('div', { class: 'inventory-row reconcile-row' },
      el('div', { class: 'row-title' }, photo(item, 'thumb'), el('div', {},
        el('strong', {}, item.name), el('small', { class: 'reconcile-note' },
          '售出 ' + number.format(sold) + ' · 損耗／樣品 ' + number.format(loss) + ' · 採購 ' + number.format(item.initial)),
        preview)),
      el('div', { class: 'reconcile-controls' }, el('div', { class: 'stepper' }, decrease, input, increase),
        el('label', { class: 'reconcile-loss' }, '本次損耗／樣品', lossInput)));
  }));

  byId('reconcile-form').onsubmit = async (event) => {
    event.preventDefault();
    if (busy || rows.some(({ input, lossInput }) => !input.validity.valid || !lossInput.validity.valid)) return;
    const entered = rows.map(({ item, sold, loss, input, lossInput }) => ({
      item, sold, loss, remaining: input.value === '' ? null : input.valueAsNumber,
      newLoss: lossInput.value === '' ? 0 : lossInput.valueAsNumber,
    })).filter(({ remaining, newLoss }) => remaining !== null || newLoss > 0);
    if (!entered.length) return;
    const counted = entered.filter(({ remaining }) => remaining !== null).length;
    const lossTotal = sum(entered.map(({ newLoss }) => newLoss));
    const result = [counted && '已校正 ' + counted + ' 項庫存', lossTotal && '已記錄 ' + lossTotal + ' 件損耗／樣品']
      .filter(Boolean).join(' · ');
    feedback.hidden = true;
    save.disabled = true;
    await mutate(counted ? '快速盤點' : '登記損耗／樣品', (next) => {
      const latestTotals = soldTotals(next.sales);
      for (const { item, sold, loss, remaining, newLoss } of entered) {
        const current = productBy(next.products, item.id);
        if (!current || current.archived || current.type !== 'single' || current.stock !== item.stock ||
            current.initial !== item.initial || (current.damagedOrSampleCount ?? 0) !== loss ||
            (latestTotals.get(item.id)?.quantity ?? 0) !== sold) {
          throw new Error('「' + item.name + '」的盤點資料已變動。請關閉並重新開啟盤點。');
        }
        if (newLoss) current.damagedOrSampleCount = loss + newLoss;
        current.stock = remaining ?? current.stock - newLoss;
        if (remaining !== null) current.reconciliation = { remaining, received: sold + loss + newLoss + remaining };
      }
    }, result, () => dialog.close(), (message) => {
      feedback.textContent = message;
      feedback.hidden = false;
    });
    updatePreview();
  };

  updatePreview();
  icons();
  dialog.showModal();
}

byId('reconcile-open').onclick = openReconciliation;

async function deleteProduct(item) {
  if (!await confirmAction('刪除商品？', '「' + item.name + '」將從商品清單及購物車移除。既有銷售紀錄會保留。', '刪除商品')) return;
  mutate('刪除商品', (next) => {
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

const editorTagSelect = byId('editor-tag-select');
const tagEdit = byId('tag-definition');
const tagName = byId('tag-name');
const tagWork = byId('tag-work');
const extraGroups = byId('extra-groups');
let selectedTagIds = new Set();
let legacyTags = new Map();
let editingTag = null;

function selectOptions(select, options, placeholder, value = '') {
  select.replaceChildren(el('option', { value: '' }, placeholder), ...options.map((option) => el('option', { value: option }, option)));
  select.value = value;
}

function renderSelectedTags(value = editorTagSelect.value) {
  const definitions = activeTagMap(state);
  const oldLabels = state.products.filter((item) => !item.archived).flatMap((item) => item.tags ?? []);
  const options = new Map(definitions);
  for (const name of oldLabels) {
    const id = 'legacy:' + searchKey(name);
    options.set(id, { id, name });
  }
  for (const [id, name] of legacyTags) options.set(id, { id, name });
  const ordered = [...options.values()].sort((a, b) =>
    Number(Boolean(fields.work.value) && b.work === fields.work.value) - Number(Boolean(fields.work.value) && a.work === fields.work.value) ||
    a.name.localeCompare(b.name, 'zh-TW'));
  editorTagSelect.replaceChildren(el('option', { value: '' }, '從下拉選取標籤'), ...ordered.map((tag) =>
    el('option', { value: tag.id }, tag.name + (tag.work ? ' · ' + tag.work : ''))));
  editorTagSelect.value = options.has(value) ? value : '';
  byId('editor-tag-edit').disabled = !definitions.has(editorTagSelect.value);
  const selected = [...selectedTagIds, ...legacyTags.keys()];
  byId('selected-tags').replaceChildren(...selected.filter((id) => options.has(id)).map((id) => {
    const tag = options.get(id);
    const remove = button(tag.name + ' ×', () => {
      selectedTagIds.delete(id);
      legacyTags.delete(id);
      renderSelectedTags(editorTagSelect.value === id ? '' : editorTagSelect.value);
    }, 'button compact');
    remove.setAttribute('aria-label', '移除標籤 ' + tag.name);
    return remove;
  }));
}

function showTagGroups(selected = []) {
  const work = tagWork.value;
  byId('extra-groups-label').hidden = !work;
  const selectedKeys = selected.map((group) => groupKey(work, group));
  byId('tag-groups').replaceChildren(...groupsFor(work, availableTags(state)).map((group) =>
    el('label', {}, el('input', { type: 'checkbox', value: group, checked: selectedKeys.includes(group) }), groupLabel(work, group))));
}

function prepareTagEditor(tag = null) {
  editingTag = tag;
  tagEdit.querySelector('summary').textContent = tag ? '編輯標籤' : '新增標籤';
  tagName.value = tag?.name ?? '';
  selectOptions(tagWork, [...workGroups.keys()], '通用標籤', tag?.work ?? fields.work.value);
  extraGroups.value = '';
  const classified = tag ? classifiedTag(tag, fields.work.value) : null;
  if (classified?.work) tagWork.value = classified.work;
  showTagGroups(classified?.groups);
}

editorTagSelect.onchange = () => {
  const id = editorTagSelect.value;
  if (id.startsWith('legacy:')) legacyTags.set(id, editorTagSelect.selectedOptions[0].textContent);
  else if (id) selectedTagIds.add(id);
  renderSelectedTags(id);
};
fields.work.onchange = () => {
  if (!tagEdit.open) prepareTagEditor();
  renderSelectedTags();
};
tagWork.onchange = () => { extraGroups.value = ''; showTagGroups(); };
byId('editor-tag-edit').onclick = () => {
  const tag = activeTagMap(state).get(editorTagSelect.value);
  if (!tag) return;
  prepareTagEditor(tag);
  tagEdit.open = true;
  tagName.focus();
};
byId('tag-cancel').onclick = () => { tagEdit.open = false; prepareTagEditor(); };
tagName.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); byId('tag-save').click(); } };
extraGroups.onkeydown = tagName.onkeydown;
byId('tag-save').onclick = () => {
  const name = tagName.value.trim();
  if (!name || name.length > 40) return editorError('請輸入有效的標籤名稱。');
  const work = tagWork.value;
  const checked = [...byId('tag-groups').querySelectorAll('input:checked')].map((input) => input.value);
  const custom = extraGroups.value.split(/[,、，]/).map((group) => group.trim()).filter(Boolean);
  const groups = work ? [...new Set([...checked, ...custom].map((group) => groupKey(work, group)))] : [];
  if (groups.length > 40 || groups.some((group) => group.length > 32)) return editorError('次分類名稱最多 32 字，每個標籤最多 40 個次分類。');
  const original = editingTag;
  const draft = { id: original?.id ?? uid(), name, work, groups };
  editorError();
  mutate(original ? '編輯標籤' : '新增標籤', (next) => {
    const catalog = next.tagCatalog ??= [];
    if (catalog.some((tag) => !tag.archived && tag.id !== draft.id && tag.work === work && searchKey(tag.name) === searchKey(name))) {
      throw new Error('這個作品下已有同名標籤，請從下拉選取。');
    }
    const current = productBy(catalog, draft.id);
    if (original && JSON.stringify(original) !== JSON.stringify(current)) throw new Error('這個標籤已變更，請重新開啟。');
    if (current) Object.assign(current, draft);
    else catalog.push(draft);
  }, '', () => {
    selectedTagIds.add(draft.id);
    legacyTags.delete('legacy:' + searchKey(name));
    tagEdit.open = false;
    prepareTagEditor();
    renderSelectedTags(draft.id);
  }, editorError);
};

function editorError(message = '') {
  byId('editor-error').textContent = message;
  byId('editor-error').hidden = !message;
}

function editorType() {
  const bundle = fields.type.value === 'bundle';
  byId('recipe-field').hidden = !bundle;
  byId('initial-field').hidden = bundle;
  fields.initial.disabled = bundle;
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
  selectOptions(fields.kind, kinds, '未分類', item ? productKind(item) : '');
  selectOptions(fields.work, [...workGroups.keys()], '未分類', item?.work);
  selectedTagIds = new Set(item?.tagIds ?? []);
  legacyTags = new Map((item?.tags ?? []).map((name) => ['legacy:' + searchKey(name), name]));
  tagEdit.open = false;
  prepareTagEditor();
  renderSelectedTags('');
  fields.price.value = item?.price ?? '';
  fields.initial.value = item?.initial ?? 0;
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
  const kind = fields.kind.value;
  const work = fields.work.value;
  const category = type === 'bundle' ? '套組' : (kind || editing?.category || '其他');
  const tags = [...legacyTags.values()];
  const price = Number(fields.price.value);
  const initial = Number(fields.initial.value);
  const recipe = [...byId('recipe').querySelectorAll('[data-part]')].filter((row) => row.querySelector('input').checked)
    .map((row) => ({ id: row.dataset.part, quantity: Number(row.querySelector('input[type=number]').value) }));
  if (!name) return editorError('請填寫商品名稱。');
  if (type === 'bundle' && (!recipe.length || recipe.some((part) => !integer(part.quantity) || !part.quantity))) return editorError('請勾選單品，並輸入每項單品的數量。');
  const draft = { id: editing?.id || uid(), name, type, category, kind, work, price, image: editorImage, tags, tagIds: [...selectedTagIds] };
  mutate(editing ? '編輯商品' : '新增商品', (next) => {
    const current = productBy(next.products, draft.id);
    if (editing && (!current || current.archived)) throw new Error('此商品已不存在。');
    const definitions = activeTagMap(next);
    if (draft.tagIds.some((id) => !definitions.has(id))) throw new Error('標籤已變更，請重新開啟商品。');
    if (type === 'bundle') {
      if (recipe.some((part) => {
        const single = productBy(next.products, part.id);
        return !single || single.archived || single.type !== 'single';
      })) throw new Error('套組包含已移除的單品，請重新開啟編輯。');
      draft.recipe = recipe;
    } else {
      const stock = current ? current.stock + (current.reconciliation ? 0 : initial - current.initial) : initial;
      Object.assign(draft, { initial, stock });
    }
    if (current) Object.assign(current, draft);
    else next.products.push(draft);
  }, '已儲存商品', () => byId('editor').close(), editorError);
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

const batchColumns = ['品名', '單價', '採購下單數量', '商品種類', '作品', '標籤', '圖片檔名'];
const batchCreateDialog = byId('batch-create');
const batchCreateForm = byId('batch-create-form');
const batchCreateSave = byId('batch-create-save');
const batchImageInput = byId('batch-create-images');
const batchPreviewUrls = new Map();
let batchPreparation = null;
let batchDraft = [];
let batchRead = 0;

function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, '');
  const cell = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/gy;
  const records = [];
  let offset = 0;
  let record = [];
  while (offset < input.length) {
    const match = cell.exec(input);
    if (!match || cell.lastIndex === offset) throw new Error('CSV 第 ' + (records.length + 1) + ' 列的引號或逗號格式有誤。');
    offset = cell.lastIndex;
    const [, quoted, plain, separator] = match;
    record.push((quoted === undefined ? plain : quoted.replaceAll('""', '"')).trim());
    if (separator !== ',') { records.push(record); record = []; }
    else if (offset === input.length) { record.push(''); records.push(record); }
  }
  return records;
}

const batchKey = (item) => JSON.stringify([searchKey(item.name.trim()), productKind(item), item.work ?? '']);

function verifyNewProducts(drafts, products) {
  const keys = new Set(products.filter((item) => !item.archived && item.type === 'single').map(batchKey));
  for (const item of drafts) {
    const key = batchKey(item);
    if (keys.has(key)) throw new Error('第 ' + item.row + ' 列「' + item.name + '」已有相同品名、種類及作品的商品。');
    keys.add(key);
  }
}

function csvProducts(contents) {
  const rows = parseCsv(contents);
  const headerIndex = rows.findIndex((fields) => fields.some(Boolean));
  const columns = rows[headerIndex] ?? [];
  const positions = new Map(columns.map((name, index) => [name, index]));
  if (positions.size !== columns.length || !columns.every((name) => batchColumns.includes(name)) ||
      !batchColumns.slice(0, 3).every((name) => positions.has(name))) {
    throw new Error('CSV 標題列有誤。請使用範本，至少填寫品名、單價和採購下單數量。');
  }
  const drafts = [];
  for (const [index, fields] of rows.entries()) {
    if (index <= headerIndex || !fields.some(Boolean)) continue;
    const row = index + 1;
    const get = (column) => fields[positions.get(column)] ?? '';
    const fail = (message) => { throw new Error('第 ' + row + ' 列：' + message); };
    if (fields.length > columns.length) fail('欄位數量超過標題列。');
    const name = get('品名');
    const kind = get('商品種類');
    const workInput = searchKey(get('作品'));
    const work = [...workGroups.keys()].find((option) => searchKey(option) === workInput ||
      (option === 'Pokemon' && workInput === 'pokémon')) ?? '';
    if (!name || name.length > 80) fail('品名須有 1 至 80 字。');
    if (kind && !kinds.includes(kind)) fail('商品種類須為 ' + kinds.join('、') + '。');
    if (workInput && !work) fail('作品名稱無法辨識，請依商品編輯的選項填寫。');
    const decimal = (column) => {
      const value = get(column).normalize('NFKC');
      if (!/^\d+$/.test(value) || !integer(Number(value))) fail(column + '須為 0 至 ' + number.format(LIMIT) + ' 的整數。');
      return Number(value);
    };
    const tags = [...new Map(get('標籤').split(/[、,，;；|｜\r\n]/).map((name) => name.replace(/^[#＃]\s*/, '').trim()).filter(Boolean)
      .map((name) => [searchKey(name), name])).values()];
    if (tags.some((tag) => tag.length > 40) || tags.length > 40) fail('每個標籤最多 40 字，每項商品最多 40 個標籤。');
    const imageName = get('圖片檔名');
    if (/[\\/]/.test(imageName)) fail('圖片檔名請只填檔名和副檔名。');
    drafts.push({ row, name, kind, work, price: decimal('單價'), initial: decimal('採購下單數量'), tags, imageName });
    if (drafts.length > 500) throw new Error('每次最多新增 500 項商品，請將 CSV 分檔。');
  }
  if (!drafts.length) throw new Error('CSV 裡沒有可新增的商品。');
  return drafts;
}

function batchTagPlan(drafts, data) {
  const byLabel = new Map();
  const additions = [];
  function remember(tag) {
    const key = searchKey(tag.name.trim());
    if (!byLabel.has(key)) byLabel.set(key, []);
    byLabel.get(key).push(tag);
  }
  availableTags(data).forEach(remember);

  const resolve = ({ row, work, tags }) => tags.map((name) => {
    const matches = byLabel.get(searchKey(name)) ?? [];
    const scoped = matches.find((tag) => tag.work === work);
    const general = matches.find((tag) => !tag.work);
    if (work && (scoped || general)) return scoped ?? general;
    if (!work) {
      const specific = matches.filter((tag) => tag.work);
      if (specific.length === 1) return specific[0];
      if (general) return general;
      if (specific.length > 1) throw new Error('第 ' + row + ' 列的標籤「' + name + '」有多個同名作品標籤，請填寫作品。');
    }
    const created = { name, work, groups: [] };
    remember(created);
    additions.push(created);
    return created;
  });
  const scopedAssignments = drafts.map((item) => item.work ? resolve(item) : null);
  return { assignments: drafts.map((item, index) => scopedAssignments[index] ?? resolve(item)), additions };
}

function batchError(id, message = '') {
  const target = byId(id);
  target.textContent = message;
  target.hidden = !message;
}

function batchImages() {
  const byName = new Map();
  for (const file of batchImageInput.files) {
    const key = searchKey(file.name);
    byName.set(key, byName.has(key) ? null : file);
  }
  return byName;
}

function batchImageProblem(item, byName) {
  if (!item.imageName) return '';
  const file = byName.get(searchKey(item.imageName));
  if (file === null) return '圖片檔名重複';
  return file ? '' : '未選擇圖片';
}

function clearBatchPreview() {
  for (const url of batchPreviewUrls.values()) URL.revokeObjectURL(url);
  batchPreviewUrls.clear();
}

function batchPreview(file) {
  if (!file) return null;
  if (!batchPreviewUrls.has(file)) batchPreviewUrls.set(file, URL.createObjectURL(file));
  return el('img', { class: 'thumb', alt: '', src: batchPreviewUrls.get(file) });
}

function batchImageStatus(message) {
  const status = byId('batch-image-status');
  status.textContent = message;
  status.hidden = !message;
}

function showBatchDraft() {
  const images = batchImages();
  const withImages = batchDraft.filter((item) => item.imageName);
  const problems = withImages.filter((item) => batchImageProblem(item, images));
  byId('batch-create-preview').hidden = !batchDraft.length;
  batchCreateSave.disabled = !batchDraft.length || problems.length > 0 || Boolean(batchPreparation) || busy || !writable;
  byId('batch-create-file').disabled = Boolean(batchPreparation);
  batchImageInput.disabled = Boolean(batchPreparation);
  batchImageStatus(withImages.length ? '圖片已配對 ' + (withImages.length - problems.length) + '／' + withImages.length : '');
  byId('batch-create-summary').textContent = batchDraft.length + ' 項待新增' +
    (batchDraft.length > 30 ? ' · 以下顯示前 30 項' : '');
  byId('batch-create-list').replaceChildren(...batchDraft.slice(0, 30).map((item) => {
    const file = images.get(searchKey(item.imageName));
    const issue = batchImageProblem(item, images);
    return el('div', { class: 'batch-preview-item' }, batchPreview(file), el('div', {}, el('strong', {}, item.name),
      el('small', {}, [money(item.price), '採購 ' + number.format(item.initial), item.kind, item.work, ...item.tags].filter(Boolean).join(' · ')),
      item.imageName && el('small', { class: issue ? 'error' : 'muted' }, issue ? issue + ' · ' + item.imageName : item.imageName)));
  }));
  if (problems.length) {
    const issues = problems.slice(0, 3).map((item) => '第 ' + item.row + ' 列 ' + batchImageProblem(item, images) + '（' + item.imageName + '）');
    batchImageStatus('圖片已配對 ' + (withImages.length - problems.length) + '／' + withImages.length + ' · ' + issues.join('、'));
  }
}

byId('batch-create-open').onclick = () => {
  batchRead++;
  batchDraft = [];
  batchPreparation = null;
  clearBatchPreview();
  batchCreateForm.reset();
  batchError('batch-create-error');
  showBatchDraft();
  icons();
  batchCreateDialog.showModal();
};
batchCreateDialog.addEventListener('close', () => {
  if (batchCreateDialog.open) return;
  batchPreparation = null;
  clearBatchPreview();
});
batchImageInput.onchange = () => {
  clearBatchPreview();
  if (batchDraft.length) batchError('batch-create-error');
  showBatchDraft();
};
byId('batch-template').onclick = () =>
  download('doujin-pos-products-template.csv', '\uFEFF' + batchColumns.join(',') + '\r\n', 'text/csv;charset=utf-8');
byId('batch-create-file').onchange = async ({ target }) => {
  const file = target.files[0];
  const ticket = ++batchRead;
  batchDraft = [];
  batchError('batch-create-error');
  showBatchDraft();
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('CSV 檔案過大，請分成多個檔案。');
    const bytes = await file.arrayBuffer();
    if (!batchCreateDialog.open || ticket !== batchRead) return;
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new Error('請將檔案另存為 UTF-8 CSV 再匯入。'); }
    const drafts = csvProducts(text);
    verifyNewProducts(drafts, state.products);
    batchTagPlan(drafts, state);
    batchDraft = drafts;
    showBatchDraft();
  } catch (error) {
    if (ticket === batchRead && batchCreateDialog.open) batchError('batch-create-error', error.message);
  }
};

batchCreateForm.onsubmit = async (event) => {
  event.preventDefault();
  if (batchCreateSave.disabled) return;
  const drafts = batchDraft;
  const photos = batchImages();
  const used = new Map(drafts.filter((item) => item.imageName).map((item) => [searchKey(item.imageName), item]));
  const prepared = new Map();
  const task = {};
  batchPreparation = task;
  batchError('batch-create-error');
  showBatchDraft();
  try {
    for (const [key, item] of used) {
      if (!batchCreateDialog.open || batchPreparation !== task) return;
      batchImageStatus('正在處理圖片 ' + (prepared.size + 1) + '／' + used.size);
      try { prepared.set(key, await compressImage(photos.get(key))); }
      catch { throw new Error('第 ' + item.row + ' 列無法處理圖片「' + item.imageName + '」，請改用可開啟的 JPG、PNG 或 WebP。'); }
    }
    if (!batchCreateDialog.open || batchPreparation !== task) return;
    await mutate('批次建檔', (next) => {
      verifyNewProducts(drafts, next.products);
      const { assignments, additions } = batchTagPlan(drafts, next);
      for (const tag of additions) {
        tag.id = uid();
        (next.tagCatalog ??= []).push(tag);
      }
      for (const [index, { name, kind, work, price, initial, imageName }] of drafts.entries()) {
        const tagIds = assignments[index].map(({ id }) => id);
        next.products.push({ id: uid(), name, kind, work, category: kind || '其他', type: 'single', price,
          initial, stock: initial, image: prepared.get(searchKey(imageName)) ?? '', tags: [], tagIds });
      }
    }, '已新增 ' + drafts.length + ' 項商品。', () => batchCreateDialog.close(), (message) => batchError('batch-create-error', message));
  } catch (error) {
    if (batchCreateDialog.open && batchPreparation === task) batchError('batch-create-error', error.message);
  } finally {
    if (batchPreparation === task) {
      batchPreparation = null;
      if (batchCreateDialog.open) showBatchDraft();
    }
  }
};

const batchTagDialog = byId('batch-tag');
const batchTagSelect = byId('batch-tag-select');
const batchTagSearch = byId('batch-tag-search');
const selectedProducts = new Set();

function batchTagMatches() {
  const query = searchKey(batchTagSearch.value.trim());
  return state.products.filter((item) => !item.archived && !item.tagIds?.includes(batchTagSelect.value) && searchKey(item.name).includes(query));
}

function updateBatchTagCount() {
  byId('batch-tag-count').textContent = '已選 ' + selectedProducts.size + ' 項';
  byId('batch-tag-save').disabled = !selectedProducts.size || !batchTagSelect.value || busy || !writable;
  byId('batch-tag-clear').disabled = !selectedProducts.size;
}

function renderBatchTags() {
  const items = batchTagMatches();
  byId('batch-tag-list').replaceChildren(...items.map((item) => el('label', { class: 'batch-check' },
    el('input', { type: 'checkbox', checked: selectedProducts.has(item.id), onchange: ({ target }) => {
      if (target.checked) selectedProducts.add(item.id);
      else selectedProducts.delete(item.id);
      updateBatchTagCount();
    } }), item.name)));
  if (!items.length) byId('batch-tag-list').append(empty('tag', '沒有可加入這個標籤的商品'));
  byId('batch-tag-all').disabled = !items.length;
  updateBatchTagCount();
  icons();
}

byId('batch-tag-open').onclick = () => {
  const tags = availableTags(state).sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'));
  selectedProducts.clear();
  batchTagSearch.value = '';
  batchTagSelect.replaceChildren(el('option', { value: '' }, '選擇標籤'), ...tags.map((tag) =>
    el('option', { value: tag.id }, tag.name + (tag.work ? ' · ' + tag.work : ''))));
  batchTagSelect.disabled = !tags.length;
  byId('batch-tag-help').hidden = Boolean(tags.length);
  batchError('batch-tag-error');
  renderBatchTags();
  batchTagDialog.showModal();
};
batchTagSearch.oninput = renderBatchTags;
batchTagSelect.onchange = () => {
  for (const item of state.products) {
    if (item.tagIds?.includes(batchTagSelect.value)) selectedProducts.delete(item.id);
  }
  renderBatchTags();
};
byId('batch-tag-all').onclick = () => {
  for (const item of batchTagMatches()) selectedProducts.add(item.id);
  renderBatchTags();
};
byId('batch-tag-clear').onclick = () => { selectedProducts.clear(); renderBatchTags(); };
byId('batch-tag-form').onsubmit = async (event) => {
  event.preventDefault();
  const tagId = batchTagSelect.value;
  const productIds = [...selectedProducts];
  if (busy || !tagId || !productIds.length) return;
  batchError('batch-tag-error');
  byId('batch-tag-save').disabled = true;
  let changed = 0;
  await mutate('批次加標籤', (next) => {
    if (!activeTagMap(next).has(tagId)) throw new Error('標籤已變動，請關閉後重新選擇。');
    for (const id of productIds) {
      const product = productBy(next.products, id);
      if (!product || product.archived) throw new Error('已選商品有變動，請關閉後重新勾選。');
      if (product.tagIds?.includes(tagId)) continue;
      (product.tagIds ??= []).push(tagId);
      changed++;
    }
  }, '', () => {
    batchTagDialog.close();
    notify(changed ? '已為 ' + changed + ' 項商品加入標籤。' : '選取的商品都已有此標籤。');
  }, (message) => batchError('batch-tag-error', message));
  updateBatchTagCount();
};

function settings(data) {
  const require = (valid) => { if (!valid) throw new Error('設定檔格式錯誤，或套組含有無效單品。'); };
  require(data?.version === 1 && Array.isArray(data.products));
  const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const knownTags = new Set();
  const knownNames = new Set();
  require(data.tagCatalog === undefined || Array.isArray(data.tagCatalog));
  const tagCatalog = (data.tagCatalog ?? []).map((tag) => {
    require(tag && validId(tag.id) && !knownTags.has(tag.id) && typeof tag.name === 'string' && tag.name.trim() && tag.name.length <= 40);
    require(tag.work === '' || workGroups.has(tag.work));
    require(Array.isArray(tag.groups) && tag.groups.length <= 40 && (tag.work || !tag.groups.length) &&
      tag.groups.every((group) => typeof group === 'string' && group.trim() && group.length <= 32));
    const key = tag.work + ':' + searchKey(tag.name.trim());
    require(!knownNames.has(key));
    knownTags.add(tag.id);
    knownNames.add(key);
    return { id: tag.id, name: tag.name.trim(), work: tag.work, groups: [...new Set(tag.groups.map((group) => group.trim()))] };
  });
  const ids = new Set();
  const products = data.products.map((item) => {
    require(item && validId(item.id) && !ids.has(item.id));
    ids.add(item.id);
    require(typeof item.name === 'string' && item.name.trim() && item.name.length <= 80);
    require(typeof item.category === 'string' && item.category.trim() && item.category.length <= 20);
    require(integer(item.price) && ['single', 'bundle'].includes(item.type));
    require(typeof item.image === 'string' && (item.image === '' || Object.values(demo).includes(item.image) ||
      (item.image.length <= 300000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(item.image))));
    const result = { id: item.id, name: item.name.trim(), category: item.category.trim(), type: item.type, price: item.price, image: item.image };
    if (item.tags !== undefined) {
      require(Array.isArray(item.tags) && item.tags.every((tag) => typeof tag === 'string' && tag.trim()) &&
        item.tags.join('、').length <= 160);
      result.tags = item.tags.map((tag) => tag.trim());
    }
    if (item.kind !== undefined) {
      require(item.kind === '' || kinds.includes(item.kind));
      result.kind = item.kind;
    }
    if (item.work !== undefined) {
      require(item.work === '' || workGroups.has(item.work));
      result.work = item.work;
    }
    if (item.tagIds !== undefined) {
      require(Array.isArray(item.tagIds) && item.tagIds.every((id) => knownTags.has(id)));
      result.tagIds = [...new Set(item.tagIds)];
    }
    if (item.type === 'single') {
      require(result.category !== '套組' && integer(item.initial) && Number.isSafeInteger(item.stock));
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
  return { products, tagCatalog };
}

function parseBackup(backup) {
  const check = (valid) => { if (!valid) throw new Error('備份格式或資料有誤，請選擇此 App 匯出的完整備份。'); };
  const text = (value) => typeof value === 'string';
  const date = (value) => text(value) && Number.isFinite(Date.parse(value));
  const signed = Number.isSafeInteger;
  const count = (value) => signed(value) && value >= 0;
  const positive = (value) => count(value) && value > 0;
  const id = (value) => text(value) && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
  const list = (value, valid) => Array.isArray(value) && value.every(valid);
  const optional = (value, valid) => value === undefined || valid(value);
  const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
  function index(items) {
    check(list(items, (item) => object(item) && id(item.id)));
    const records = new Map(items.map((item) => [item.id, item]));
    check(records.size === items.length);
    return records;
  }

  check(backup?.format === BACKUP_FORMAT && backup.version === 1 && date(backup.exportedAt));
  const data = backup.data;
  check(object(data) && data.version === 1);
  const products = index(data.products);
  const sales = index(data.sales);
  const events = index(data.events === undefined ? [] : data.events);
  const tags = index(data.tagCatalog === undefined ? [] : data.tagCatalog);
  const audit = index(data.audit === undefined ? [] : data.audit);
  const holds = index(data.heldOrders === undefined ? [] : data.heldOrders);
  const single = (key) => products.get(key)?.type === 'single';
  const part = (entry) => object(entry) && single(entry.id) && positive(entry.quantity);
  const image = (value) => text(value) && (value === '' || Object.values(demo).includes(value) ||
    (value.length <= 300000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)));
  const reconciliation = (value) => object(value) && count(value.remaining) && count(value.received);
  const close = (value) => object(value) && date(value.at) && count(value.actual) &&
    count(value.expected) && count(value.sales) && count(value.refunds) && value.refunds <= value.sales;
  const productFields = { name: text, category: text, type: (value) => ['single', 'bundle'].includes(value), price: count,
    image, initial: count, stock: signed, recipe: (value) => list(value, part), tags: (value) => list(value, text),
    kind: (value) => value === '' || kinds.includes(value), work: (value) => value === '' || workGroups.has(value),
    tagIds: (value) => list(value, (key) => tags.has(key)), archived: (value) => typeof value === 'boolean',
    damagedOrSampleCount: count, reconciliation };
  const eventFields = { name: text, opening: count, at: date, close, archived: productFields.archived };
  const tagFields = { name: text, work: productFields.work, groups: (value) => list(value, text), archived: productFields.archived };
  const holdFields = { name: text, at: date, status: (value) => holdStatuses.includes(value),
    items: (value) => list(value, (item) => object(item) && products.has(item.id) && positive(item.quantity)) &&
      value.length > 0 && new Set(value.map(({ id }) => id)).size === value.length };
  const knownFields = (record, fields) => Object.keys(record).every((key) => key === 'id' ||
    (Object.hasOwn(fields, key) && fields[key](record[key])));
  const patches = (changes, records, fields) => list(changes, (entry) => object(entry) && records.has(entry.id) &&
    text(entry.name) && typeof entry.created === 'boolean' && list(entry.fields, (field) => object(field) &&
      Object.hasOwn(fields, field.key) && optional(field.before, fields[field.key]) && optional(field.after, fields[field.key])));

  for (const item of products.values()) {
    check(knownFields(item, productFields) && text(item.name) && text(item.category) && count(item.price) && image(item.image));
    check(item.type === 'single' ? count(item.initial) && signed(item.stock) :
      item.type === 'bundle' && list(item.recipe, part) && item.recipe.length > 0);
  }
  for (const tag of tags.values()) check(knownFields(tag, tagFields) && text(tag.name) && tagFields.work(tag.work) && list(tag.groups, text));
  for (const event of events.values()) {
    check(knownFields(event, eventFields) && text(event.name) && count(event.opening) && date(event.at));
    if (event.close) check(event.close.expected === event.opening + event.close.sales - event.close.refunds);
  }
  check([...events.values()].filter((event) => !event.archived && !event.close).length <= 1);
  for (const sale of sales.values()) {
    check(date(sale.at) && count(sale.total) && count(sale.cash) && sale.cash >= sale.total && optional(sale.voided, date));
    check(optional(sale.eventId, (key) => events.has(key)) && optional(sale.bonusUsed, (value) => list(value, part)));
    check(list(sale.lines, (line) => object(line) && products.has(line.id) && text(line.name) && count(line.price) &&
      positive(line.quantity) && list(line.components, (component) => part(component) && count(component.amount)) &&
      line.components.length > 0 && sum(line.components.map(({ amount }) => amount)) === line.price * line.quantity) &&
      sale.lines.length > 0 && sum(sale.lines.map((line) => line.price * line.quantity)) === sale.total);
    const issued = new Set(sale.lines.flatMap((line) => line.components.map(({ id }) => id)));
    check((sale.bonusUsed ?? []).every((entry) => issued.has(entry.id)));
  }
  for (const hold of holds.values()) {
    check(knownFields(hold, holdFields) && text(hold.name) && date(hold.at) && holdFields.status(hold.status) && holdFields.items(hold.items));
  }
  for (const entry of audit.values()) {
    check(date(entry.at) && text(entry.action) && optional(entry.operator, text));
    check(patches(entry.products, products, productFields) && optional(entry.events, (value) => patches(value, events, eventFields)) &&
      optional(entry.tagChanges, (value) => patches(value, tags, tagFields)) &&
      optional(entry.holdChanges, (value) => patches(value, holds, holdFields)));
    check(optional(entry.checkoutId, (key) => sales.has(key)) && optional(entry.reverses, (key) => key !== entry.id && audit.has(key)));
    check(optional(entry.saleChange, (change) => object(change) && sales.has(change.id) && optional(change.before, date) && optional(change.after, date)));
    check(optional(entry.productOrder, (order) => object(order) && list(order.before, (key) => products.has(key)) &&
      list(order.after, (key) => products.has(key))));
  }
  settings({ version: 1, products: data.products.filter((item) => !item.archived), tagCatalog: availableTags(data) });
  return backup;
}

byId('backup-download').onclick = () => {
  try {
    const exportedAt = new Date().toISOString();
    const fileDate = new Date().toLocaleDateString('sv-SE');
    const data = readState();
    download('doujin-pos-backup-' + fileDate + '.json', JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt, data }), 'application/json');
  } catch { notify('無法讀取這台裝置的資料，備份未建立。'); }
};
byId('backup-restore').onclick = () => byId('backup-file').click();
byId('backup-file').onchange = async ({ target }) => {
  const file = target.files[0];
  target.value = '';
  if (!file) return;
  let backup;
  let previous;
  try {
    if (file.size > 16 * 1024 * 1024) throw new Error('備份檔案過大，無法載入。');
    backup = parseBackup(JSON.parse(await file.text()));
    previous = localStorage.getItem(KEY);
  } catch (error) {
    return notify(error instanceof SyntaxError ? '無法解析備份 JSON。' : error.message);
  }
  if (busy || byId('confirm').open) return;
  const { data, exportedAt } = backup;
  const counts = data.products.filter((item) => !item.archived).length + ' 項商品、' + data.sales.length + ' 筆交易、' +
    (data.events?.filter((event) => !event.archived).length ?? 0) + ' 個場次';
  const summary = new Date(exportedAt).toLocaleString('zh-TW') + ' 的備份，含 ' + counts + '。還原會取代目前裝置資料。';
  if (!await confirmAction('還原完整備份？', summary, '確認還原') || busy) return;
  busy = true;
  try {
    const write = () => {
      if (localStorage.getItem(KEY) !== previous) throw new Error('本機資料已變動，請重新確認還原。');
      const content = JSON.stringify(data);
      try { localStorage.setItem(KEY, content); } catch { throw new Error('還原未完成，請確認瀏覽器可用儲存空間。'); }
      state = data;
      writable = true;
    };
    if (navigator.locks) await navigator.locks.request(KEY, write);
    else write();
    resetWorkspaceView();
    notify('已還原備份。');
  } catch (error) { notify(error.message); }
  finally { busy = false; render(); }
};

byId('export').onclick = () => {
  const catalog = settings({ version: 1, products: state.products.filter((item) => !item.archived), tagCatalog: availableTags(state) });
  download('doujin-pos-settings.json', JSON.stringify({ version: 1, ...catalog }, null, 2), 'application/json');
};
byId('import').onclick = () => byId('import-file').click();
byId('import-file').onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let catalog;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error('設定檔過大，請縮小商品圖片後再試。');
    catalog = settings(JSON.parse(await file.text()));
  } catch (error) {
    return notify(error instanceof SyntaxError ? '無法解析 JSON 設定檔。' : error.message);
  }
  const { products: imported, tagCatalog } = catalog;
  if (!await confirmAction('匯入商品設定？', '將以檔案中的 ' + imported.length + ' 項商品與庫存取代目前清單，並清空購物車。既有銷售紀錄會保留。', '匯入並取代')) return;
  mutate('匯入商品設定', (next) => {
    const ids = new Set(imported.map((item) => item.id));
    if (next.products.some((item) => ids.has(item.id) && item.type !== productBy(imported, item.id).type)) throw new Error('同一商品識別碼的類型不同，無法匯入。');
    const localTags = next.tagCatalog ??= [];
    const tagIds = new Map();
    for (const incoming of tagCatalog) {
      const sameId = productBy(localTags, incoming.id);
      const sameName = localTags.find((tag) => !tag.archived && tag.work === incoming.work && searchKey(tag.name) === searchKey(incoming.name));
      if (sameId && sameName && sameId !== sameName) throw new Error('匯入的標籤與既有標籤衝突，請先調整名稱。');
      const match = sameId ?? sameName;
      if (match) {
        Object.assign(match, { ...incoming, id: match.id });
        if (match.archived) delete match.archived;
      } else localTags.push(incoming);
      tagIds.set(incoming.id, match?.id ?? incoming.id);
    }
    for (const item of imported) {
      if (item.tagIds) item.tagIds = item.tagIds.map((id) => tagIds.get(id));
    }
    const archived = next.products.filter((item) => !ids.has(item.id)).map((item) => ({ ...item, image: '', archived: true }));
    next.products = [...imported.map((item) => ({ ...productBy(next.products, item.id), ...item, archived: false })), ...archived];
  }, '已匯入商品設定', clearCart);
};

function soldTotals(sales) {
  const totals = new Map();
  for (const sale of sales) {
    if (sale.voided) continue;
    for (const line of sale.lines) {
      for (const part of line.components) {
        const current = totals.get(part.id) || { quantity: 0, amount: 0 };
        current.quantity += part.quantity;
        current.amount += part.amount;
        totals.set(part.id, current);
      }
    }
    for (const { id, quantity } of sale.bonusUsed ?? []) {
      const current = totals.get(id);
      current.bonus = (current.bonus ?? 0) + quantity;
    }
  }
  return totals;
}

function activeEvent(data) {
  return data.events?.find((event) => !event.close && !event.archived);
}

function eventById(data, id) {
  return data.events?.find((event) => event.id === id);
}

function reportSales(scope) {
  if (scope === 'all') return state.sales;
  return state.sales.filter(({ eventId }) => (eventId ?? 'unassigned') === scope);
}

function report(records = state.sales) {
  const sales = records.filter((sale) => !sale.voided);
  const totals = soldTotals(sales);
  const rows = state.products.filter((item) => item.type === 'single' && (!item.archived || totals.has(item.id)))
    .map((item) => ({ ...item, ...(totals.get(item.id) || { quantity: 0, amount: 0 }) }))
    .sort((first, second) => second.quantity - first.quantity || second.amount - first.amount);
  return { sales, rows, revenue: sum(sales.map((sale) => sale.total)) };
}

function drawerBalance(data, event) {
  let sales = 0;
  let refunds = 0;
  for (const sale of data.sales) {
    if (sale.eventId !== event.id) continue;
    sales += sale.total;
    if (sale.voided) refunds += sale.total;
  }
  return { sales, refunds, expected: event.opening + sales - refunds };
}

function differenceLabel(actual, expected) {
  const difference = actual - expected;
  if (!difference) return '現金相符';
  return (difference < 0 ? '短少 ' : '多出 ') + money(Math.abs(difference));
}

function drawerRows(event, balance) {
  return [['開攤找零金', money(event.opening)], ['現金銷售', money(balance.sales)],
    ['作廢／退款', '−' + money(balance.refunds)], ['應有現金', money(balance.expected)]];
}

function drawerSummary(rows) {
  return rows.map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, value)));
}

const eventOpenForm = byId('event-open');
const eventCloseForm = byId('event-close');
let displayedEventId;

function chooseReport(eventId) {
  reportFilter = eventId;
  $('[data-view="sales"]').click();
}

function previewDrawer() {
  const event = activeEvent(state);
  const input = eventCloseForm.elements.actual;
  const actual = input.valueAsNumber;
  const valid = integer(actual, CASH_LIMIT);
  eventCloseForm.querySelector('button').disabled = !valid || !writable;
  byId('drawer-difference').textContent = event && valid ? differenceLabel(actual, drawerBalance(state, event).expected) : '';
}

function renderEvents() {
  const event = activeEvent(state);
  eventOpenForm.hidden = Boolean(event);
  eventOpenForm.querySelector('button').disabled = !writable;
  byId('active-event').hidden = !event;
  if (event?.id !== displayedEventId) eventCloseForm.reset();
  displayedEventId = event?.id;
  if (event) {
    byId('active-event-name').textContent = event.name;
    byId('drawer-totals').replaceChildren(...drawerSummary(drawerRows(event, drawerBalance(state, event))));
  }
  previewDrawer();
  const past = (state.events ?? []).filter((item) => item.close && !item.archived);
  byId('past-events').replaceChildren(...past.map((item) => el('article', { class: 'event-history' },
    el('header', { class: 'event-header' },
      el('div', {}, el('strong', {}, item.name), el('small', { class: 'reconcile-note muted' },
        new Date(item.close.at).toLocaleString('zh-TW') + ' 收攤')),
      button('查看銷售', () => chooseReport(item.id), 'button')),
    el('dl', { class: 'drawer-totals' }, ...drawerSummary([...drawerRows(item, item.close),
      ['實點現金', money(item.close.actual)], ['現金差額', differenceLabel(item.close.actual, item.close.expected)]])))));
  if (!past.length) byId('past-events').append(empty('calendar-days', '尚無已結算場次'));
  icons();
}

eventOpenForm.onsubmit = (event) => {
  event.preventDefault();
  const name = eventOpenForm.elements.name.value.trim();
  const opening = eventOpenForm.elements.opening.valueAsNumber;
  if (!name || !integer(opening, CASH_LIMIT)) return notify('請輸入場次名稱與開攤找零金。');
  mutate('開始場次', (next) => {
    if (activeEvent(next)) throw new Error('已有進行中的場次。');
    (next.events ??= []).unshift({ id: uid(), name, opening, at: new Date().toISOString() });
  }, '已開始「' + name + '」', () => eventOpenForm.reset());
};

eventCloseForm.elements.actual.oninput = previewDrawer;
eventCloseForm.onsubmit = async (submitEvent) => {
  submitEvent.preventDefault();
  const event = activeEvent(state);
  const actual = eventCloseForm.elements.actual.valueAsNumber;
  if (!event || !integer(actual, CASH_LIMIT)) return;
  const balance = drawerBalance(state, event);
  const message = '應有 ' + money(balance.expected) + '，實點 ' + money(actual) + '。' + differenceLabel(actual, balance.expected) + '。';
  if (!await confirmAction('結算「' + event.name + '」？', message, '確認收攤')) return;
  mutate('收攤現金對帳', (next) => {
    const current = activeEvent(next);
    if (current?.id !== event.id) throw new Error('目前場次已變動。');
    const fresh = drawerBalance(next, current);
    if (fresh.sales !== balance.sales || fresh.refunds !== balance.refunds) throw new Error('場次交易已變動，請重新確認現金差額。');
    current.close = { ...fresh, actual, at: new Date().toISOString() };
  }, '已完成「' + event.name + '」現金對帳');
};

byId('active-event-report').onclick = () => chooseReport(activeEvent(state)?.id);

function saleStatus(next, sale, voided) {
  const event = eventById(next, sale.eventId);
  if (event?.close) throw new Error('這筆交易的場次已結算。請先從操作紀錄撤回該場次的收攤對帳。');
  if (event?.archived) throw new Error('這筆交易的場次已撤回。請先恢復該場次。');
  for (const line of sale.lines) {
    for (const { id, quantity } of line.components) {
      const item = productBy(next.products, id);
      if (!item) throw new Error('找不到交易中的商品。');
      item.stock += voided ? quantity : -quantity;
    }
  }
  const before = sale.voided;
  if (voided) sale.voided = voided;
  else delete sale.voided;
  return { id: sale.id, before, after: voided };
}

async function revertSale(sale) {
  if (eventById(state, sale.eventId)?.close) return notify('請先從操作紀錄撤回該場次的收攤對帳。');
  if (!await confirmAction('作廢這筆交易？', '這筆 ' + money(sale.total) + ' 的交易將作廢，並按成交時的明細回補單品庫存。', '確認作廢')) return;
  mutate('交易作廢／退貨', (next) => {
    const record = next.sales.find(({ id }) => id === sale.id);
    if (!record || record.voided) throw new Error('這筆交易已作廢。');
    const checkout = next.audit?.find((entry) => entry.checkoutId === record.id);
    return { saleChange: saleStatus(next, record, new Date().toISOString()), reverses: checkout?.id };
  }, '交易已作廢，庫存已回補');
}

function reversedEntries(entries) {
  const reversed = new Set();
  for (const entry of entries) {
    if (entry.reverses && !reversed.has(entry.id)) reversed.add(entry.reverses);
  }
  return reversed;
}

function reverseProducts(next, entry) {
  const laterCounts = new Set();
  const reversed = reversedEntries(next.audit ?? []);
  for (const later of next.audit ?? []) {
    if (later.id === entry.id) break;
    if (later.action !== '快速盤點' || later.reverses || reversed.has(later.id)) continue;
    for (const { id, fields } of later.products) {
      if (fields.some(({ key }) => key === 'reconciliation')) laterCounts.add(id);
    }
  }
  for (const { id, name, created, fields } of entry.products) {
    const item = productBy(next.products, id);
    const affectsCount = fields.some(({ key }) => ['stock', 'initial', 'damagedOrSampleCount', 'reconciliation'].includes(key));
    if (!item || (created && item.archived) || (affectsCount && laterCounts.has(id)) ||
        fields.some(({ key, after }) => JSON.stringify(item[key]) !== JSON.stringify(after))) {
      throw new Error('「' + name + '」已有後續變更，請先撤回相關操作。');
    }
    if (created) {
      item.archived = true;
      continue;
    }
    for (const { key, before } of fields) {
      if (before === undefined) delete item[key];
      else item[key] = structuredClone(before);
    }
  }
  if (next.products.some((item) => !item.archived && !sellable(item, next.products))) {
    throw new Error('其他套組仍使用此商品，請先調整相關套組。');
  }
  if (entry.productOrder) {
    const expected = new Set(entry.productOrder.after);
    const actual = next.products.filter(({ id }) => expected.has(id)).map(({ id }) => id);
    if (actual.some((id, index) => id !== entry.productOrder.after[index])) {
      throw new Error('商品順序已有後續變更，請先撤回相關操作。');
    }
    const rank = new Map(entry.productOrder.before.map((id, index) => [id, index]));
    next.products.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
  }
}

function reverseEventChanges(next, changes) {
  for (const { id, name, created, fields } of changes) {
    const event = eventById(next, id);
    if (!event || (created && event.archived) ||
        fields.some(({ key, after }) => JSON.stringify(event[key]) !== JSON.stringify(after))) {
      throw new Error('「' + name + '」已有後續變更，請先撤回相關操作。');
    }
    if (created) {
      if (next.sales.some((sale) => sale.eventId === id && !sale.voided)) throw new Error('請先作廢這個場次的交易，再撤回開場。');
      event.archived = true;
      continue;
    }
    for (const { key, before } of fields) {
      if (before === undefined) delete event[key];
      else event[key] = structuredClone(before);
    }
    if (event.close) {
      const balance = drawerBalance(next, event);
      if (balance.sales !== event.close.sales || balance.refunds !== event.close.refunds) {
        throw new Error('場次交易已變動，請重新完成現金對帳。');
      }
    }
  }
  if ((next.events ?? []).filter((event) => !event.close && !event.archived).length > 1) {
    throw new Error('目前已有進行中的場次。請先結束該場次。');
  }
}

function reverseTagChanges(next, changes) {
  for (const { id, name, created, fields } of changes) {
    const tag = productBy(next.tagCatalog ?? [], id);
    if (!tag || (created && tag.archived) ||
        fields.some(({ key, after }) => JSON.stringify(tag[key]) !== JSON.stringify(after))) {
      throw new Error('標籤「' + name + '」已有後續變更，請先撤回相關操作。');
    }
    if (created) {
      tag.archived = true;
      continue;
    }
    for (const { key, before } of fields) {
      if (before === undefined) delete tag[key];
      else tag[key] = structuredClone(before);
    }
  }
  const tags = activeTagMap(next);
  if (next.products.some((item) => !item.archived && item.tagIds?.some((id) => !tags.has(id)))) {
    throw new Error('有商品仍引用要撤回的標籤，請先調整相關商品。');
  }
  const keys = [...tags.values()].map((tag) => tag.work + ':' + searchKey(tag.name));
  if (new Set(keys).size !== keys.length) throw new Error('撤回後會有同名標籤，請先調整相關標籤。');
}

function reverseHolds(next, changes) {
  let restoredCart;
  for (const { id, created, fields } of changes) {
    const saved = productBy(next.heldOrders ?? [], id);
    if (!saved || saved.status === 'completed' || id === recalledOrder?.id ||
        fields.some(({ key, after }) => JSON.stringify(saved[key]) !== JSON.stringify(after))) {
      throw new Error('暫掛單已有後續變更，或正在結帳。');
    }
    if (created) {
      if (cart.size) throw new Error('請先處理目前的購物車，再撤回暫掛。');
      saved.status = 'withdrawn';
      restoredCart = saved.items;
      continue;
    }
    for (const { key, before } of fields) saved[key] = structuredClone(before);
  }
  return restoredCart;
}

async function reverseAudit(entry) {
  if (entry.checkoutId) {
    const sale = state.sales.find(({ id }) => id === entry.checkoutId);
    if (sale && !sale.voided) await revertSale(sale);
    return;
  }
  const message = entry.saleChange
    ? '將恢復或作廢原交易，並調整帳面收入與庫存。請同步處理實收現金。'
    : auditTitle(entry);
  if (!await confirmAction('撤回這筆操作？', message, '確認撤回')) return;
  let restoredCart;
  mutate(entry.action, (next) => {
    if (reversedEntries(next.audit ?? []).has(entry.id)) throw new Error('這筆操作已撤回。');
    const effect = { reverses: entry.id };
    if (entry.saleChange) {
      const { id, before, after } = entry.saleChange;
      const sale = next.sales.find((item) => item.id === id);
      if (!sale || sale.voided !== after) throw new Error('交易狀態已有變更。');
      effect.saleChange = saleStatus(next, sale, before);
    } else {
      if (entry.products.length || entry.productOrder) reverseProducts(next, entry);
      reverseEventChanges(next, entry.events ?? []);
      reverseTagChanges(next, entry.tagChanges ?? []);
      restoredCart = reverseHolds(next, entry.holdChanges ?? []);
    }
    return effect;
  }, '已撤回操作並新增紀錄', () => {
    if (!restoredCart) return;
    recallCart(restoredCart);
    $('[data-view="pos"]').click();
    if (compactCheckout.matches) checkoutSheet.showModal();
  });
}

function auditTitle(entry) {
  return entry.reverses && entry.action !== '交易作廢／退貨' ? '撤回 · ' + entry.action
    : entry.reverses && entry.saleChange?.before ? '恢復交易' : entry.action;
}

function renderAudit() {
  const entries = state.audit ?? [];
  const byEntryId = new Map(entries.map((entry) => [entry.id, entry]));
  const reversed = reversedEntries(entries);
  const sales = new Map(state.sales.map((sale) => [sale.id, sale]));
  byId('audit-list').replaceChildren(...entries.map((entry) => {
    const sale = sales.get(entry.checkoutId ?? entry.saleChange?.id);
    const original = byEntryId.get(entry.reverses);
    const reversedLabel = reversed.has(entry.id) || (entry.checkoutId && sale?.voided);
    const details = entry.products.map(({ id, name, fields }) => {
      const changes = [];
      const stock = fields.find(({ key }) => key === 'stock');
      const loss = fields.find(({ key }) => key === 'damagedOrSampleCount');
      const bonus = sale?.bonusUsed?.find((part) => part.id === id);
      if (stock) changes.push('帳面 ' + [stock.before, stock.after].map((value) => value === undefined ? '—' : number.format(value)).join(' → '));
      if (loss) changes.push('損耗／樣品 ' + number.format(loss.before ?? 0) + ' → ' + number.format(loss.after ?? 0));
      if (entry.checkoutId && bonus) changes.push('推估贈送 +' + number.format(bonus.quantity));
      for (const [key, label] of [['name', '品名'], ['price', '單價'], ['initial', '採購量']]) {
        const field = fields.find((change) => change.key === key);
        if (field?.before !== undefined) changes.push(label + ' ' + field.before + ' → ' + field.after);
      }
      for (const [key, label] of [['kind', '商品種類'], ['work', '作品'], ['tagIds', '標籤'], ['recipe', '套組內容'], ['image', '圖片']]) {
        if (fields.some((field) => field.key === key && field.before !== undefined)) changes.push(label + '已變更');
      }
      const tags = fields.find(({ key }) => key === 'tags');
      if (tags) changes.push('標籤 ' + [tags.before, tags.after].map((values) => values?.join('、') || '—').join(' → '));
      return el('li', {}, name, changes.length ? ' · ' + changes.join(' · ') : '');
    });
    return el('article', { class: 'sales-row audit-row' },
      el('div', {}, el('small', {}, new Date(entry.at).toLocaleString('zh-TW') + ' · ' + (entry.operator || '此裝置')),
        el('p', {}, el('strong', {}, auditTitle(entry)), sale && ' · ' + money(sale.total)),
        (sale?.eventId || entry.events?.length) && el('small', { class: 'reconcile-note' },
          sale?.eventId ? eventById(state, sale.eventId)?.name : entry.events.map(({ name }) => name).join('、')),
        original && el('small', { class: 'reconcile-note' }, '對應操作 · ' + auditTitle(original) + ' · ' + new Date(original.at).toLocaleString('zh-TW')),
        details.length > 0 && el('details', {}, el('summary', {}, details.length + ' 項商品'), el('ul', {}, ...details)),
        entry.tagChanges?.length > 0 && el('small', { class: 'reconcile-note' }, entry.tagChanges.map(({ name }) => name).join('、')),
        entry.holdChanges?.length > 0 && el('small', { class: 'reconcile-note' }, entry.holdChanges.map(({ name }) => name).join('、')),
        entry.productOrder && el('small', { class: 'reconcile-note' }, '商品順序已變更')),
      reversedLabel ? el('span', { class: 'muted' }, '已撤回') : button('撤回', () => reverseAudit(entry), 'button'));
  }));
  if (!entries.length) byId('audit-list').append(empty('history', '尚無操作紀錄'));
  icons();
}

const operator = byId('audit-operator');
try { operator.value = localStorage.getItem(OPERATOR_KEY) ?? ''; } catch { /* The name is optional. */ }
operator.onchange = () => {
  try { localStorage.setItem(OPERATOR_KEY, operator.value.trim()); } catch { notify('無法儲存操作者名稱。'); }
};

function renderSales() {
  const choices = (state.events ?? []).filter((event) =>
    !event.archived || state.sales.some((sale) => sale.eventId === event.id));
  const select = byId('report-event');
  const selected = reportFilter ?? activeEvent(state)?.id ?? 'all';
  if (reportFilter && reportFilter !== 'unassigned' && !choices.some(({ id }) => id === reportFilter)) reportFilter = 'all';
  const scope = reportFilter ?? selected;
  select.replaceChildren(el('option', { value: 'all' }, '全部場次'),
    el('option', { value: 'unassigned' }, '未分場交易'),
    ...choices.map((event) => el('option', { value: event.id }, event.name + ' · ' +
      new Date(event.at).toLocaleDateString('zh-TW') + (event.archived ? '（已撤回）' : ''))));
  select.value = scope;
  const records = reportSales(scope);
  const current = report(records);
  byId('stats').replaceChildren(...[['總營業額', money(current.revenue)], ['總成交筆數', number.format(current.sales.length) + ' 筆']].map(([label, value]) =>
    el('div', { class: 'panel stat' }, el('span', { class: 'muted' }, label), el('strong', {}, value))));
  byId('ranking').replaceChildren(current.rows.length ? el('div', { class: 'scroll-table' }, el('table', {},
    el('thead', {}, el('tr', {}, ...['品名', '售出總數', '目前帳面庫存', '單品總銷售額'].map((label) => el('th', { scope: 'col' }, label)))),
    el('tbody', {}, ...current.rows.map((item) => el('tr', {},
      el('td', {}, item.name + (item.archived ? '（已刪除）' : '')), el('td', {}, item.quantity), el('td', {}, item.stock), el('td', {}, money(item.amount)))))))
    : empty('chart-no-axes-column-increasing', '尚無單品'));
  byId('sales-list').replaceChildren(...records.map((sale) => {
    const event = eventById(state, sale.eventId);
    const detail = sale.voided ? '已作廢' : event?.close ? '場次已結算' : '';
    return el('article', { class: 'sales-row' + (sale.voided ? ' voided' : '') },
      el('div', {}, el('small', {}, new Date(sale.at).toLocaleString('zh-TW') + ' · ' + (event?.name ?? '未分場')),
        el('p', {}, sale.lines.map((line) => line.name + ' × ' + line.quantity).join('、'))),
      el('strong', {}, money(sale.total)), detail ? el('span', { class: 'muted' }, detail)
        : button('作廢／退貨', () => revertSale(sale), 'button'));
  }));
  if (!records.length) byId('sales-list').append(empty('receipt-text', '這個範圍尚無結帳紀錄'));
  icons();
}

byId('report-event').onchange = ({ target }) => { reportFilter = target.value; renderSales(); };
byId('csv').onclick = () => {
  const filter = byId('report-event');
  const scope = filter.selectedOptions[0].textContent;
  const rows = [['場次', '品名', '單價', '初始庫存', '售出總數', '目前帳面庫存', '單品總銷售額'],
    ...report(reportSales(filter.value)).rows.map((item) => [scope, item.name, item.price, item.initial, item.quantity, item.stock, item.amount])];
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
  if (view === 'audit') renderAudit();
  if (view === 'events') renderEvents();
}

const tabletNavigation = matchMedia('(min-width: 651px) and ' + tabletWidth);
const sidebar = byId('sidebar');
const sidebarToggle = byId('sidebar-toggle');
const sidebarBackdrop = byId('sidebar-backdrop');

function setNavigationOpen(open) {
  sidebarToggle.setAttribute('aria-expanded', String(open));
  if (!open && tabletNavigation.matches && sidebar.contains(document.activeElement)) sidebarToggle.focus();
  sidebar.hidden = tabletNavigation.matches && !open;
  sidebarBackdrop.hidden = !open;
}

function placeNavigation() {
  document.body.classList.toggle('tablet-navigation', tabletNavigation.matches);
  sidebarToggle.hidden = !tabletNavigation.matches;
  setNavigationOpen(false);
}

tabletNavigation.addEventListener('change', placeNavigation);
placeNavigation();
sidebarToggle.onclick = () => setNavigationOpen(sidebar.hidden);
document.addEventListener('click', ({ target }) => {
  if (sidebarToggle.getAttribute('aria-expanded') === 'true' && !sidebar.contains(target) && !sidebarToggle.contains(target)) {
    setNavigationOpen(false);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && sidebarToggle.getAttribute('aria-expanded') === 'true') {
    event.preventDefault();
    setNavigationOpen(false);
  }
});

document.querySelectorAll('[data-view]').forEach((control) => {
  control.onclick = () => {
    setNavigationOpen(false);
    view = control.dataset.view;
    if (view !== 'pos') receipt = null;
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

function resetWorkspaceView() {
  eventOpenForm.reset();
  eventCloseForm.reset();
  clearCart();
  filter = '';
  workFilter = '';
  hololiveBranch = '';
  groupFilters = [];
  tagFilter = '';
  reportFilter = undefined;
  byId('product-search').value = '';
  $('[data-view="pos"]').click();
}

async function resetLocalData() {
  if (busy || byId('confirm').open) return;
  const confirmed = await confirmAction('清空這台裝置的點貨資料？',
    '商品、庫存、交易、場次和操作紀錄都會清除。這次重設無法撤回。', '確認清空');
  if (!confirmed || busy) return;
  busy = true;
  try {
    const write = () => {
      const emptyState = { version: 1, products: [], sales: [], events: [], audit: [] };
      localStorage.setItem(KEY, JSON.stringify(emptyState));
      localStorage.removeItem(OPERATOR_KEY);
      state = emptyState;
      writable = true;
    };
    if (navigator.locks) await navigator.locks.request(KEY, write);
    else write();
    operator.value = '';
    resetWorkspaceView();
    notify('已清空這台裝置的點貨資料。');
  } catch {
    notify('無法清空本機資料。請確認瀏覽器允許儲存後再試。');
  } finally {
    busy = false;
    render();
  }
}

function followResetLink() {
  if (location.hash !== '#reset-data') return;
  history.replaceState(history.state, '', location.pathname + location.search);
  resetLocalData();
}

byId('reset-data').onclick = resetLocalData;
window.addEventListener('hashchange', followResetLink);

window.addEventListener('storage', (event) => {
  if (event.key === OPERATOR_KEY || event.key === null) operator.value = event.newValue ?? '';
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

byId('app-version').textContent = 'v' + VERSION;
offlineStatus('準備離線功能');
if ('serviceWorker' in navigator) {
  const worker = navigator.serviceWorker;
  const markReady = () => {
    offlineReady = true;
    offlineStatus();
  };
  const update = byId('app-update');
  let lastCheck = Date.now();
  const isNewer = (candidate) => {
    if (typeof candidate !== 'string' || !/^\d+\.\d+\.\d+$/.test(candidate)) return false;
    const current = VERSION.split('.').map(Number);
    const changed = candidate.split('.').map(Number).findIndex((part, index) => part !== current[index]);
    return changed >= 0 && Number(candidate.split('.')[changed]) > current[changed];
  };
  function checkController() {
    const controller = worker.controller;
    if (!controller) return;
    markReady();
    const channel = new MessageChannel();
    const timer = setTimeout(() => channel.port1.close(), 2000);
    channel.port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      channel.port1.close();
      if (worker.controller === controller) update.hidden = !isNewer(data?.version);
    };
    controller.postMessage({ type: 'app-version' }, [channel.port2]);
  }
  update.onclick = async () => {
    if (busy) return notify('資料儲存中，完成後再更新。');
    if (!await confirmAction('重新載入新版？', '重新載入會清除購物車和未儲存的輸入。', '更新 App')) return;
    if (!busy) location.reload();
  };
  worker.addEventListener('controllerchange', checkController);
  checkController();
  worker.register('./sw.js', { updateViaCache: 'none' }).then((registration) => {
    function checkForUpdate() {
      if (!navigator.onLine || document.hidden || Date.now() - lastCheck < 60000) return;
      lastCheck = Date.now();
      registration.update().catch(() => {});
    }
    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('online', () => { lastCheck = 0; checkForUpdate(); });
  }).catch(() => {
    if (!offlineReady) offlineStatus('離線功能未啟用');
  });
} else offlineStatus('離線功能未啟用');
for (const event of ['online', 'offline']) window.addEventListener(event, () => { if (offlineReady) offlineStatus(); });
render();
followResetLink();
