/**
 * =========================================================
 * PICCOLA FATA | PAPELARIA • PRESENTES
 * Lógica da Vitrine Encantada, Sacolinha e Kit Mágico
 * =========================================================
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PiccolaFataApp = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const WHATSAPP_NUMBER = '5521983319142';
  const STORAGE_KEY = 'piccola_fata_bag_v1';
  const MAX_QTY = 99;
  const MAX_NOTE_CHARS = 300;

  const CATALOG = [
    {
      id: 'planners-cadernos',
      name: 'Planners & Cadernos Encantados',
      category: 'papelaria',
      categoryLabel: 'Cadernos & Planners',
      keywords: 'caderno planner journal pontilhado agenda estudos organizacao espiral'
    },
    {
      id: 'canetas-pastel',
      name: 'Canetas Gel, Brush & Marca-Textos Pastel',
      category: 'escrita',
      categoryLabel: 'Canetas & Escrita Fofa',
      keywords: 'caneta gel brush pen marca texto pastel lettering escrita fina'
    },
    {
      id: 'box-presente-fada',
      name: 'Box & Kits Presente Piccola Fata',
      category: 'presentes',
      categoryLabel: 'Presentes Afetivos',
      keywords: 'kit presente box caixa laco aniversario surpresa mimo'
    },
    {
      id: 'adesivos-washi',
      name: 'Washi Tapes, Adesivos & Bloquinhos',
      category: 'adesivos',
      categoryLabel: 'Adesivos & Scrapbooking',
      keywords: 'adesivo cartela washi tape fita bloquinho post-it nota adesiva laco estrela'
    },
    {
      id: 'estojos-organizacao',
      name: 'Estojos Fofos & Organizadores de Mesa',
      category: 'organizacao',
      categoryLabel: 'Estojos & Mesa',
      keywords: 'estojo organizador mesa porta lapis tesoura escritorio'
    },
    {
      id: 'mimos-lembrancinhas',
      name: 'Mimos, Marcadores & Lembrancinhas',
      category: 'presentes',
      categoryLabel: 'Mimos & Datas Especiais',
      keywords: 'mimo lembrancinha marcador amigo oculto presente criativo autocuidado'
    }
  ];

  const CATALOG_BY_ID = Object.create(null);
  for (const item of CATALOG) {
    CATALOG_BY_ID[item.id] = item;
  }

  function stripAccents(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function normalizeQuantity(value) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
      return 0;
    }
    return Math.min(MAX_QTY, Math.floor(num));
  }

  function sanitizeNote(rawNote) {
    const cleaned = String(rawNote || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length <= MAX_NOTE_CHARS) {
      return cleaned;
    }
    let end = MAX_NOTE_CHARS;
    const prevCode = cleaned.charCodeAt(end - 1);
    if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
      end -= 1;
    }
    return cleaned.slice(0, end);
  }

  function filterProducts(products, filters) {
    const list = Array.isArray(products) ? products : CATALOG;
    const category = (filters && filters.category) || 'all';
    const queryNorm = stripAccents((filters && filters.query) || '').trim();

    return list.filter(function (item) {
      if (category !== 'all' && item.category !== category) {
        return false;
      }
      if (!queryNorm) {
        return true;
      }
      const haystack = stripAccents(
        item.name + ' ' + item.categoryLabel + ' ' + (item.keywords || '')
      );
      return haystack.includes(queryNorm);
    });
  }

  function cloneValidBag(bag) {
    const safe = {};
    if (!bag || typeof bag !== 'object') {
      return safe;
    }
    for (const key of Object.keys(bag)) {
      if (CATALOG_BY_ID[key]) {
        const q = normalizeQuantity(bag[key]);
        if (q > 0) {
          safe[key] = q;
        }
      }
    }
    return safe;
  }

  function addItemToBag(bag, productId, qtyToAdd) {
    const next = cloneValidBag(bag);
    if (!productId || !CATALOG_BY_ID[productId]) {
      return next;
    }
    const delta = normalizeQuantity(qtyToAdd === undefined ? 1 : qtyToAdd);
    if (delta <= 0) {
      return next;
    }
    const current = next[productId] || 0;
    next[productId] = Math.min(MAX_QTY, current + delta);
    return next;
  }

  function setItemQuantity(bag, productId, quantity) {
    const next = cloneValidBag(bag);
    if (!productId || !CATALOG_BY_ID[productId]) {
      return next;
    }
    const q = normalizeQuantity(quantity);
    if (q <= 0) {
      delete next[productId];
    } else {
      next[productId] = q;
    }
    return next;
  }

  function updateItemDelta(bag, productId, delta) {
    const next = cloneValidBag(bag);
    if (!productId || !CATALOG_BY_ID[productId]) {
      return next;
    }
    const numDelta = Number(delta);
    if (!Number.isFinite(numDelta)) {
      return next;
    }
    const current = next[productId] || 0;
    return setItemQuantity(next, productId, current + Math.trunc(numDelta));
  }

  function getBagTotalCount(bag) {
    const safe = cloneValidBag(bag);
    let total = 0;
    for (const id of Object.keys(safe)) {
      total += safe[id];
    }
    return total;
  }

  function loadBagFromStorage(storage) {
    if (!storage || typeof storage.getItem !== 'function') {
      return {};
    }
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) {
        return {};
      }
      const parsed = JSON.parse(raw);
      return cloneValidBag(parsed);
    } catch (_err) {
      return {};
    }
  }

  function saveBagToStorage(storage, bag) {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(cloneValidBag(bag)));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function buildWhatsAppMessage(options) {
    const opts = options || {};
    const safeBag = cloneValidBag(opts.bag);
    const kit = opts.kitConfig || null;
    const bagIds = Object.keys(safeBag);

    if (bagIds.length === 0 && !kit) {
      return (
        'Olá, Piccola Fata! 🧚🏻‍♀️✨\n' +
        'Vim pelo site e gostaria de conhecer as opções disponíveis de Papelaria & Presentes!'
      );
    }

    const lines = [
      'Olá, Piccola Fata! 🧚🏻‍♀️🎀',
      'Vim pelo site e gostaria de fazer um orçamento / pedido:'
    ];

    if (bagIds.length > 0) {
      lines.push('');
      lines.push('🛍️ *Itens na minha Sacolinha:*');
      for (const id of bagIds) {
        const product = CATALOG_BY_ID[id];
        lines.push('• ' + safeBag[id] + 'x ' + product.name);
      }
    }

    if (kit) {
      lines.push('');
      lines.push('✨ *Meu Kit Mágico Personalizado:*');
      if (kit.occasion) {
        lines.push('• Ocasião: ' + String(kit.occasion).trim());
      }
      if (kit.palette) {
        lines.push('• Paleta: ' + String(kit.palette).trim());
      }
      const items = Array.isArray(kit.items) ? kit.items.filter(Boolean) : [];
      if (items.length > 0) {
        lines.push('• Itens desejados: ' + items.join(', '));
      } else {
        lines.push('• Itens desejados: Aceito sugestões da Piccola Fata');
      }
      if (kit.budget) {
        lines.push('• Investimento: ' + String(kit.budget).trim());
      }
      if (kit.region) {
        lines.push('• Região de entrega (RJ): ' + String(kit.region).trim());
      }
      const cleanNote = sanitizeNote(kit.note);
      if (cleanNote) {
        lines.push('• Recadinho / Observações: ' + cleanNote);
      }
    }

    lines.push('');
    lines.push('Podem me mostrar as opções disponíveis e calcular o frete? 💌');
    return lines.join('\n');
  }

  function buildWhatsAppUrl(options) {
    const message = buildWhatsAppMessage(options);
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(message);
  }

  /* =========================================================
     INICIALIZAÇÃO DO DOM NO NAVEGADOR
     ========================================================= */
  function initBrowserApp() {
    if (typeof document === 'undefined') {
      return;
    }

    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    let bagState = loadBagFromStorage(storage);
    let activeCategory = 'all';
    let searchQuery = '';
    let toastTimer = null;

    // Referências do DOM
    const header = document.getElementById('site-header');
    const mobileMenuBtn = document.getElementById('mobile-menu-btn');
    const mainNav = document.getElementById('main-nav');
    const yearEl = document.getElementById('current-year');

    const tabButtons = Array.from(document.querySelectorAll('.tab-chip[data-category]'));
    const productGrid = document.getElementById('product-grid');
    const searchInput = document.getElementById('catalog-search');
    const searchClearBtn = document.getElementById('search-clear-btn');
    const resetCatalogBtn = document.getElementById('reset-catalog-btn');
    const emptyCatalogState = document.getElementById('empty-catalog-state');
    const productCards = Array.from(document.querySelectorAll('.product-card[data-product-id]'));
    const addBagButtons = Array.from(document.querySelectorAll('[data-add-bag]'));

    const bagOpenBtn = document.getElementById('bag-open-btn');
    const bagCloseBtn = document.getElementById('bag-close-btn');
    const bagClearBtn = document.getElementById('bag-clear-btn');
    const bagDrawer = document.getElementById('bag-drawer');
    const drawerBackdrop = document.getElementById('drawer-backdrop');
    const bagItemsContainer = document.getElementById('bag-items-container');
    const headerBagCount = document.getElementById('header-bag-count');
    const bagWhatsappBtn = document.getElementById('bag-whatsapp-btn');
    const toastRegion = document.getElementById('toast-region');

    // Referências do Montador de Kit Mágico
    const occasionRadios = Array.from(document.querySelectorAll('input[name="kit-occasion"]'));
    const paletteRadios = Array.from(document.querySelectorAll('input[name="kit-palette"]'));
    const itemCheckboxes = Array.from(document.querySelectorAll('input[name="kit-items"]'));
    const budgetSelect = document.getElementById('kit-budget');
    const regionSelect = document.getElementById('kit-region');
    const noteTextarea = document.getElementById('kit-note');
    const noteCounter = document.getElementById('kit-note-counter');

    const sumOccasion = document.getElementById('sum-occasion');
    const sumPalette = document.getElementById('sum-palette');
    const sumItems = document.getElementById('sum-items');
    const sumBudget = document.getElementById('sum-budget');
    const sumRegion = document.getElementById('sum-region');
    const sumBag = document.getElementById('sum-bag');
    const builderWhatsappBtn = document.getElementById('builder-whatsapp-btn');

    if (yearEl) {
      yearEl.textContent = String(new Date().getFullYear());
    }

    // 1. Header Scroll
    if (header && typeof window !== 'undefined') {
      const onScroll = function () {
        header.classList.toggle('is-scrolled', window.scrollY > 24);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    // 2. Menu Mobile
    function closeMobileMenu() {
      if (!mobileMenuBtn || !mainNav) return;
      mobileMenuBtn.setAttribute('aria-expanded', 'false');
      mainNav.classList.remove('is-open');
    }

    if (mobileMenuBtn && mainNav) {
      mobileMenuBtn.addEventListener('click', function () {
        const expanded = mobileMenuBtn.getAttribute('aria-expanded') === 'true';
        mobileMenuBtn.setAttribute('aria-expanded', String(!expanded));
        mainNav.classList.toggle('is-open', !expanded);
      });

      mainNav.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', closeMobileMenu);
      });

      document.addEventListener('click', function (e) {
        if (!mainNav.classList.contains('is-open')) return;
        if (header && header.contains(e.target)) return;
        closeMobileMenu();
      });

      if (typeof window !== 'undefined') {
        window.addEventListener('resize', function () {
          if (window.innerWidth > 820 && mainNav.classList.contains('is-open')) {
            closeMobileMenu();
          }
        });
      }
    }

    // 3. Toast Acessível (criado apenas com textContent)
    function showToast(text) {
      if (!toastRegion) return;
      toastRegion.textContent = '';
      const pill = document.createElement('div');
      pill.className = 'toast-pill';
      pill.textContent = text;
      toastRegion.appendChild(pill);

      if (toastTimer) {
        clearTimeout(toastTimer);
      }
      toastTimer = setTimeout(function () {
        toastRegion.textContent = '';
      }, 2600);
    }

    // 4. Filtro e Busca da Vitrine
    function applyCatalogFilter() {
      const matched = filterProducts(CATALOG, {
        category: activeCategory,
        query: searchQuery
      });
      const matchedIds = new Set(matched.map(function (item) { return item.id; }));

      for (const card of productCards) {
        const id = card.getAttribute('data-product-id');
        card.hidden = !matchedIds.has(id);
      }

      if (emptyCatalogState) {
        emptyCatalogState.hidden = matched.length > 0;
      }
      if (searchClearBtn) {
        searchClearBtn.hidden = searchQuery.length === 0;
      }
    }

    function activateTab(targetBtn, shouldFocus) {
      if (!targetBtn) return;
      activeCategory = targetBtn.getAttribute('data-category') || 'all';
      for (const t of tabButtons) {
        const isCurrent = t === targetBtn;
        t.classList.toggle('active', isCurrent);
        t.setAttribute('aria-selected', String(isCurrent));
        t.tabIndex = isCurrent ? 0 : -1;
      }
      if (productGrid && targetBtn.id) {
        productGrid.setAttribute('aria-labelledby', targetBtn.id);
      }
      if (shouldFocus) {
        targetBtn.focus();
      }
      applyCatalogFilter();
    }

    tabButtons.forEach(function (btn, index) {
      btn.addEventListener('click', function () {
        activateTab(btn, false);
      });

      btn.addEventListener('keydown', function (e) {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') {
          nextIdx = (index + 1) % tabButtons.length;
        } else if (e.key === 'ArrowLeft') {
          nextIdx = (index - 1 + tabButtons.length) % tabButtons.length;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = tabButtons.length - 1;
        }
        if (nextIdx === -1) return;
        e.preventDefault();
        activateTab(tabButtons[nextIdx], true);
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        searchQuery = searchInput.value || '';
        applyCatalogFilter();
      });
    }

    if (searchClearBtn && searchInput) {
      searchClearBtn.addEventListener('click', function () {
        searchInput.value = '';
        searchQuery = '';
        applyCatalogFilter();
        searchInput.focus();
      });
    }

    if (resetCatalogBtn) {
      resetCatalogBtn.addEventListener('click', function () {
        searchQuery = '';
        if (searchInput) searchInput.value = '';
        const allTab = tabButtons.find(function (t) {
          return t.getAttribute('data-category') === 'all';
        });
        if (allTab) {
          activateTab(allTab, false);
        } else {
          activeCategory = 'all';
          applyCatalogFilter();
        }
      });
    }

    // 5. Leitura da Configuração do Kit Mágico
    function getCurrentKitConfig() {
      const checkedOccasion = occasionRadios.find(function (r) { return r.checked; });
      const checkedPalette = paletteRadios.find(function (r) { return r.checked; });
      const selectedItems = itemCheckboxes
        .filter(function (c) { return c.checked; })
        .map(function (c) { return c.value; });

      return {
        occasion: checkedOccasion ? checkedOccasion.value : 'Para mim (Estudos & Rotina)',
        palette: checkedPalette ? checkedPalette.value : 'Rosa Fada & Coquette',
        items: selectedItems,
        budget: budgetSelect ? budgetSelect.value : 'Quero ver sugestões variadas',
        region: regionSelect ? regionSelect.value : 'Rio de Janeiro (Capital)',
        note: noteTextarea ? noteTextarea.value : ''
      };
    }

    function syncChoiceCardVisuals(inputs) {
      for (const input of inputs) {
        const card = input.closest('.choice-card');
        if (card) {
          card.classList.toggle('selected', Boolean(input.checked));
        }
      }
    }

    // 6. Renderização Segura da Sacolinha e Resumo
    function renderBagAndSummary(focusHint) {
      const totalCount = getBagTotalCount(bagState);
      if (headerBagCount) {
        headerBagCount.textContent = String(totalCount);
      }

      // Atualizar botões da vitrine
      for (const btn of addBagButtons) {
        const prodId = btn.getAttribute('data-add-bag');
        const qty = bagState[prodId] || 0;
        if (qty >= MAX_QTY) {
          btn.classList.add('in-bag');
          btn.textContent = '✓ Na Sacolinha (' + qty + ' — máx.)';
        } else if (qty > 0) {
          btn.classList.add('in-bag');
          btn.textContent = '✓ Na Sacolinha (' + qty + ') — Adicionar +1';
        } else {
          btn.classList.remove('in-bag');
          btn.textContent = '+ Adicionar à Sacolinha';
        }
      }

      // Renderizar lista dentro do Drawer da Sacolinha via DOM seguro
      const renderedBtnMap = Object.create(null);
      if (bagItemsContainer) {
        bagItemsContainer.textContent = '';
        const ids = Object.keys(bagState);

        if (ids.length === 0) {
          const emptyDiv = document.createElement('div');
          emptyDiv.className = 'bag-empty-msg';
          const icon = document.createElement('span');
          icon.setAttribute('aria-hidden', 'true');
          icon.textContent = '🧚🏻‍♀️';
          const p = document.createElement('p');
          p.textContent = 'Sua sacolinha ainda está vazia. Adicione seus itens favoritos da vitrine ou monte seu Kit Mágico!';
          emptyDiv.appendChild(icon);
          emptyDiv.appendChild(p);
          bagItemsContainer.appendChild(emptyDiv);
        } else {
          for (const id of ids) {
            const product = CATALOG_BY_ID[id];
            if (!product) continue;

            const row = document.createElement('div');
            row.className = 'bag-item-row';

            const info = document.createElement('div');
            info.className = 'bag-item-info';
            const title = document.createElement('strong');
            title.textContent = product.name;
            const cat = document.createElement('span');
            cat.textContent = product.categoryLabel;
            info.appendChild(title);
            info.appendChild(cat);

            const controls = document.createElement('div');
            controls.className = 'bag-qty-controls';

            const minusBtn = document.createElement('button');
            minusBtn.type = 'button';
            minusBtn.className = 'qty-btn';
            minusBtn.setAttribute('aria-label', 'Diminuir quantidade de ' + product.name);
            minusBtn.textContent = '−';
            minusBtn.addEventListener('click', function () {
              bagState = updateItemDelta(bagState, id, -1);
              saveBagToStorage(storage, bagState);
              renderBagAndSummary({ productId: id, action: 'minus' });
            });

            const qtySpan = document.createElement('span');
            qtySpan.className = 'qty-val';
            qtySpan.textContent = String(bagState[id]);

            const plusBtn = document.createElement('button');
            plusBtn.type = 'button';
            plusBtn.className = 'qty-btn';
            plusBtn.setAttribute('aria-label', 'Aumentar quantidade de ' + product.name);
            plusBtn.textContent = '+';
            plusBtn.disabled = bagState[id] >= MAX_QTY;
            plusBtn.addEventListener('click', function () {
              bagState = updateItemDelta(bagState, id, 1);
              saveBagToStorage(storage, bagState);
              renderBagAndSummary({ productId: id, action: 'plus' });
            });

            renderedBtnMap[id] = { minus: minusBtn, plus: plusBtn };

            controls.appendChild(minusBtn);
            controls.appendChild(qtySpan);
            controls.appendChild(plusBtn);

            row.appendChild(info);
            row.appendChild(controls);
            bagItemsContainer.appendChild(row);
          }
        }
      }

      if (bagClearBtn) {
        bagClearBtn.hidden = totalCount === 0;
      }

      if (bagWhatsappBtn) {
        bagWhatsappBtn.href = buildWhatsAppUrl({ bag: bagState, kitConfig: null });
        bagWhatsappBtn.textContent = totalCount > 0
          ? '💌 Pedir Itens no WhatsApp (' + totalCount + ')'
          : '💌 Tirar Dúvidas no WhatsApp';
      }

      // Preservar o foco dentro do Drawer quando os botões +/- recriam o DOM
      if (focusHint && bagDrawer && !bagDrawer.hidden) {
        const pair = renderedBtnMap[focusHint.productId];
        if (pair) {
          const preferred = focusHint.action === 'plus' && !pair.plus.disabled
            ? pair.plus
            : pair.minus;
          preferred.focus();
        } else {
          const remainingIds = Object.keys(renderedBtnMap);
          if (remainingIds.length > 0) {
            renderedBtnMap[remainingIds[0]].minus.focus();
          } else if (bagCloseBtn) {
            bagCloseBtn.focus();
          }
        }
      }

      // Atualizar Resumo do Montador de Kit Mágico
      const kitConfig = getCurrentKitConfig();
      if (sumOccasion) sumOccasion.textContent = kitConfig.occasion;
      if (sumPalette) sumPalette.textContent = kitConfig.palette;
      if (sumItems) {
        sumItems.textContent = kitConfig.items.length > 0
          ? kitConfig.items.join(', ')
          : 'Sugestões livres da Piccola Fata';
      }
      if (sumBudget) sumBudget.textContent = kitConfig.budget;
      if (sumRegion) sumRegion.textContent = kitConfig.region;
      if (sumBag) {
        sumBag.textContent = totalCount > 0
          ? totalCount + (totalCount === 1 ? ' item adicionado' : ' itens adicionados')
          : 'Nenhum item avulso adicionado';
      }
      if (builderWhatsappBtn) {
        builderWhatsappBtn.href = buildWhatsAppUrl({
          bag: bagState,
          kitConfig: kitConfig
        });
      }
    }

    // Eventos "+ Adicionar à Sacolinha"
    addBagButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const id = btn.getAttribute('data-add-bag');
        const product = CATALOG_BY_ID[id];
        if (!product) return;
        const prevQty = bagState[id] || 0;
        if (prevQty >= MAX_QTY) {
          showToast('Limite máximo de ' + MAX_QTY + ' unidades atingido para "' + product.name + '".');
          return;
        }
        bagState = addItemToBag(bagState, id, 1);
        saveBagToStorage(storage, bagState);
        renderBagAndSummary();
        showToast('🧚🏻‍♀️ "' + product.name + '" adicionado à sacolinha!');
      });
    });

    // Abrir / Fechar Drawer da Sacolinha + Focus Trap Acessível
    function getDrawerFocusableElements() {
      if (!bagDrawer) return [];
      return Array.from(
        bagDrawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
      ).filter(function (el) {
        return !el.hidden && el.offsetParent !== null;
      });
    }

    function openBagDrawer() {
      if (!bagDrawer || !drawerBackdrop) return;
      closeMobileMenu();
      bagDrawer.hidden = false;
      drawerBackdrop.hidden = false;
      document.body.style.overflow = 'hidden';
      if (bagCloseBtn) bagCloseBtn.focus();
    }

    function closeBagDrawer() {
      if (!bagDrawer || !drawerBackdrop) return;
      if (bagDrawer.hidden) return;
      bagDrawer.hidden = true;
      drawerBackdrop.hidden = true;
      document.body.style.overflow = '';
      if (bagOpenBtn) bagOpenBtn.focus();
    }

    if (bagOpenBtn) bagOpenBtn.addEventListener('click', openBagDrawer);
    if (bagCloseBtn) bagCloseBtn.addEventListener('click', closeBagDrawer);
    if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeBagDrawer);

    if (bagClearBtn) {
      bagClearBtn.addEventListener('click', function () {
        bagState = {};
        saveBagToStorage(storage, bagState);
        renderBagAndSummary();
        showToast('Sacolinha esvaziada.');
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeBagDrawer();
        closeMobileMenu();
        return;
      }
      if (e.key === 'Tab' && bagDrawer && !bagDrawer.hidden) {
        const focusables = getDrawerFocusableElements();
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !bagDrawer.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (active === last || !bagDrawer.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    });

    // Sincronização multi-abas via evento storage
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', function (e) {
        if (!e.key || e.key === STORAGE_KEY) {
          bagState = loadBagFromStorage(storage);
          renderBagAndSummary();
        }
      });
    }

    // Eventos do Montador de Kit Mágico
    occasionRadios.forEach(function (r) {
      r.addEventListener('change', function () {
        syncChoiceCardVisuals(occasionRadios);
        renderBagAndSummary();
      });
    });

    paletteRadios.forEach(function (r) {
      r.addEventListener('change', function () {
        syncChoiceCardVisuals(paletteRadios);
        renderBagAndSummary();
      });
    });

    itemCheckboxes.forEach(function (c) {
      c.addEventListener('change', function () {
        syncChoiceCardVisuals(itemCheckboxes);
        renderBagAndSummary();
      });
    });

    if (budgetSelect) budgetSelect.addEventListener('change', renderBagAndSummary);
    if (regionSelect) regionSelect.addEventListener('change', renderBagAndSummary);

    function updateNoteCounter() {
      if (!noteTextarea || !noteCounter) return;
      const len = noteTextarea.value.length;
      noteCounter.textContent = Math.min(len, MAX_NOTE_CHARS) + '/' + MAX_NOTE_CHARS;
    }

    if (noteTextarea) {
      noteTextarea.addEventListener('input', function () {
        updateNoteCounter();
        renderBagAndSummary();
      });
    }

    // 7. FAQ Acordeão Acessível
    const faqTriggers = Array.from(document.querySelectorAll('.faq-trigger'));
    faqTriggers.forEach(function (trigger) {
      trigger.addEventListener('click', function () {
        const expanded = trigger.getAttribute('aria-expanded') === 'true';
        const panelId = trigger.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;

        // Fecha os outros itens para manter leitura limpa
        faqTriggers.forEach(function (other) {
          const otherId = other.getAttribute('aria-controls');
          const otherPanel = otherId ? document.getElementById(otherId) : null;
          other.setAttribute('aria-expanded', 'false');
          if (otherPanel) otherPanel.hidden = true;
        });

        if (!expanded && panel) {
          trigger.setAttribute('aria-expanded', 'true');
          panel.hidden = false;
        }
      });
    });

    syncChoiceCardVisuals(occasionRadios);
    syncChoiceCardVisuals(paletteRadios);
    syncChoiceCardVisuals(itemCheckboxes);
    updateNoteCounter();
    applyCatalogFilter();
    renderBagAndSummary();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBrowserApp);
    } else {
      initBrowserApp();
    }
  }

  return {
    WHATSAPP_NUMBER: WHATSAPP_NUMBER,
    STORAGE_KEY: STORAGE_KEY,
    MAX_QTY: MAX_QTY,
    MAX_NOTE_CHARS: MAX_NOTE_CHARS,
    CATALOG: CATALOG,
    stripAccents: stripAccents,
    normalizeQuantity: normalizeQuantity,
    sanitizeNote: sanitizeNote,
    filterProducts: filterProducts,
    addItemToBag: addItemToBag,
    setItemQuantity: setItemQuantity,
    updateItemDelta: updateItemDelta,
    getBagTotalCount: getBagTotalCount,
    loadBagFromStorage: loadBagFromStorage,
    saveBagToStorage: saveBagToStorage,
    buildWhatsAppMessage: buildWhatsAppMessage,
    buildWhatsAppUrl: buildWhatsAppUrl,
    initBrowserApp: initBrowserApp
  };
});
