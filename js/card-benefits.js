/*
  Card Benefits page script
  -------------------------
  Visitors tick the cards they have. The page then shows which of their cards to
  use for each kind of purchase, and the details of every card they hold (earn
  rates, statement credits, perks).

    data/benefits/index.json      purchase categories and the list of issuer files
    data/benefits/<issuer>.json   that issuer's cards: earn rates, credits, rotating
                                  5% categories, perks, and where/when each card's
                                  facts were last checked

  Loading the catalog and the credit wording are shared with the Credit Card Bonus
  page (js/card-catalog.js).

  Nothing is sent anywhere. The visitor's card picks are kept in this browser's
  localStorage under "card-benefits".

  Interface text goes through tx() (script.js / js/i18n.js); card details from the
  data file stay in English.

  Sections below:
    1. State and storage
    2. Helpers: formatting and DOM building
    3. Calculations: best card per purchase
    4. Drawing: picker, which card to use, card details
    5. Controls
    6. Start-up
*/

(function () {
  'use strict';

  /* ─── 1. State and storage ─── */

  var STORE_KEY = 'card-benefits';
  var LOCALE = (window.I18N && window.I18N.locale) || 'en-US';

  var catalog = { categories: [], cards: [] };
  var byId = {};            // card id -> catalog card
  var editing = false;      // card picker open
  var openCards = {};       // card ids whose details are expanded
  var query = '';           // picker search text
  var issuerFilter = '';    // picker: one bank's cards, or '' for all
  var showClosed = false;   // picker: include cards no longer offered (picked ones always show)

  // What the visitor has saved: the ids of the cards they hold.
  var S = load();

  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY));
      var cards = raw && Array.isArray(raw.cards) ? raw.cards.filter(function (x) { return typeof x === 'string'; }) : [];
      return { v: 1, cards: cards };
    } catch (e) {
      return { v: 1, cards: [] };
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(S));
      setStatus('');
    } catch (e) {
      setStatus(tx("This browser isn't saving your cards (private browsing?), so you'll need to pick them again next time."));
    }
  }

  /* ─── 2. Helpers: formatting and DOM building ─── */

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // el() plus attributes and children in one call.
  function h(tag, className, attrs, children) {
    var node = el(tag, className);
    Object.keys(attrs || {}).forEach(function (k) {
      if (attrs[k] === false || attrs[k] == null) return;
      node.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c == null || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function button(text, attrs, className) {
    return h('button', className || '', Object.assign({ type: 'button' }, attrs), [text]);
  }

  function parseDay(s) {
    var p = String(s).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  }

  // Shared with the Credit Card Bonus page (js/card-catalog.js).
  var money = CardCatalog.money;
  var rateText = CardCatalog.rateText;
  var creditAmount = CardCatalog.creditText;
  var yearlyMax = CardCatalog.creditYearly;

  function cardLabel(card) {
    var issuer = card.issuer === 'American Express' ? 'Amex' : card.issuer;
    return card.name.indexOf(issuer) === 0 ? card.name : issuer + ' ' + card.name;
  }

  // Shorter bank names for the chips.
  function issuerShort(issuer) {
    return { 'American Express': 'Amex', 'Bank of America': 'BofA' }[issuer] || issuer;
  }

  function setStatus(text) {
    var node = $('cbt-status');
    if (node) node.textContent = text;
  }

  /* ─── 3. Calculations ─── */

  function held() {
    return S.cards.map(function (id) { return byId[id]; }).filter(Boolean);
  }

  // Today's quarter as "2026-Q4", which picks the rotating 5% categories.
  function quarterKey() {
    var now = new Date();
    return now.getFullYear() + '-Q' + (Math.floor(now.getMonth() / 3) + 1);
  }

  // A card's best earn entry for a purchase category, falling back to its base rate.
  // "also" is a second category whose rates count too (Costco gas also earns the gas rate).
  function bestEarn(card, cat, qKey, also) {
    var best = null;
    function hit(cats) { return cats.indexOf(cat) >= 0 || (also && cats.indexOf(also) >= 0); }
    card.earn.forEach(function (e) {
      var r = 0;
      if (e.rot && e.rot[qKey] && (e.rot[qKey][cat] || (also && e.rot[qKey][also]))) r = e.rot[qKey][cat] || e.rot[qKey][also];
      else if (e.cats && (hit(e.cats) || e.cats.indexOf('everything') >= 0)) r = e.r;
      if (!r) return;
      if (!best || r > best.r) {
        best = { r: r, u: e.u, cap: e.cap || '', card: card, base: !e.rot && !hit(e.cats) };
        if (e.rot) best.cap = tx('{q} bonus category; {cap}', { q: qKey.replace('-', ' '), cap: e.cap });
      }
    });
    return best;
  }

  // Held cards grouped into tiers by rate, best first.
  function tiers(list) {
    list.sort(function (a, b) { return b.r - a.r; });
    var out = [];
    list.forEach(function (x) {
      var last = out[out.length - 1];
      if (last && last[0].r === x.r) last.push(x); else out.push([x]);
    });
    return out;
  }

  /* ─── 4. Drawing ─── */

  function drawPicker() {
    var cards = held();
    var summary = $('cbt-summary');
    var picker = $('cbt-picker');
    var showPicker = editing || !cards.length;
    picker.hidden = !showPicker;
    summary.hidden = showPicker;
    $('cbt-tracker').hidden = !cards.length;

    // Summary: the chosen cards as chips.
    summary.replaceChildren(
      h('div', 'cbt-summary-head', {}, [
        el('h4', 'ccb-panel-title', cards.length === 1 ? tx('Your 1 card') : tx('Your {n} cards', { n: cards.length })),
        button(tx('Edit cards'), { 'data-act': 'edit' }, 'ccb-text-button')
      ]),
      h('div', 'ccb-chips', {}, cards.map(function (c) { return el('span', 'cc-badge plain', cardLabel(c)); }))
    );

    // Bank chips: All, then one per issuer. A search looks across every bank.
    var issuers = [];
    catalog.cards.forEach(function (c) { if (issuers.indexOf(c.issuer) < 0) issuers.push(c.issuer); });
    var chipBox = $('cbt-issuers');
    chipBox.replaceChildren.apply(chipBox, [''].concat(issuers).map(function (issuer) {
      return button(issuer ? issuerShort(issuer) : tx('All banks'),
        { 'data-act': 'issuer', 'data-issuer': issuer, 'aria-pressed': issuerFilter === issuer ? 'true' : 'false' }, 'cbt-issuer');
    }));

    // Cards no longer offered: hidden unless the switch is on (or the visitor picked one).
    var closed = catalog.cards.filter(function (c) { return !c.offered; });
    $('cbt-closed-switch').hidden = !closed.length;
    $('cbt-show-closed').checked = showClosed;
    $('cbt-closed-label').textContent = tx('Show cards no longer offered ({n})', { n: closed.length });

    // Picker: issuer groups of toggle buttons, filtered by the chips, the switch and the search box.
    var groups = $('cbt-groups');
    var q = query.trim().toLowerCase();
    var nodes = [];
    issuers.forEach(function (issuer) {
      if (issuerFilter && !q && issuer !== issuerFilter) return;
      var list = catalog.cards.filter(function (c) {
        if (c.issuer !== issuer) return false;
        if (!c.offered && !showClosed && S.cards.indexOf(c.id) < 0) return false;
        return !q || (c.issuer + ' ' + c.name).toLowerCase().indexOf(q) >= 0;
      });
      if (!list.length) return;
      nodes.push(h('div', 'cbt-group', {}, [
        el('h5', 'cbt-group-name', issuer),
        h('div', 'ccb-options', { role: 'group', 'aria-label': issuer }, list.map(function (c) {
          var on = S.cards.indexOf(c.id) >= 0;
          var label = c.name + (c.segment === 'business' ? ' · ' + tx('Business') : '') + (c.offered ? '' : ' · ' + tx('No longer offered'));
          return button(label,
            { 'data-act': 'pick', 'data-card': c.id, 'aria-pressed': on ? 'true' : 'false' });
        }))
      ]));
    });
    if (!nodes.length) nodes.push(el('p', 'ccb-meta', tx('No card matches "{q}".', { q: query })));
    groups.replaceChildren.apply(groups, nodes);
    $('cbt-picked-count').textContent = cards.length === 1 ? tx('1 card selected') : tx('{n} cards selected', { n: cards.length });
    $('cbt-done').hidden = !cards.length;
  }

  function pickText(list) {
    return list.slice(0, 3).map(function (x) { return cardLabel(x.card) + ' ' + rateText(x); }).join(' · ');
  }

  function swipeRow(label, best, next, note) {
    return h('tr', '', {}, [
      h('th', '', { scope: 'row' }, [label]),
      h('td', 'cbt-best', { 'data-label': tx('Best') }, [best]),
      h('td', '', { 'data-label': tx('Next best') }, [next || '—']),
      h('td', 'ccb-why', { 'data-label': tx('Note') }, [note || ''])
    ]);
  }

  function drawSwipe() {
    var cards = held();
    var qKey = quarterKey();
    var rows = [];

    catalog.categories.forEach(function (cat) {
      // Stores that take only some card networks (Costco) list only the cards they accept,
      // even at their base rate, and say which cards to check (network varies by account).
      var accepted = cards;
      var unsure = [];
      if (cat.nets) {
        accepted = cards.filter(function (c) { return cat.nets.indexOf(c.net) >= 0; });
        unsure = cards.filter(function (c) { return c.net == null; });
      }
      var list = accepted.map(function (c) { return bestEarn(c, cat.id, qKey, cat.also); }).filter(Boolean);
      var t = list.length ? tiers(list) : [];
      if (!cat.nets) {
        if (!list.length) return;
        // Skip a category when every card only earns its base rate there; "Everything else" covers it.
        if (cat.id !== 'everything' && t[0].every(function (x) { return x.base; })) return;
      }
      var caps = t.length ? t[0].filter(function (x) { return x.cap; }).map(function (x) { return x.card.name + ': ' + x.cap; }) : [];
      var notes = [];
      if (cat.note) notes.push(tx(cat.note));
      if (caps.length) notes.push(caps.join('; ') + (cat.nets ? '.' : ''));
      if (unsure.length) notes.push(tx('Check the logo on {list}; the network varies by account.', { list: unsure.map(cardLabel).join(', ') }));
      rows.push(swipeRow(tx(cat.label),
        t.length ? pickText(t[0]) : unsure.length ? tx('None of your cards is confirmed for this') : tx('None of your cards is accepted here'),
        t[1] ? pickText(t[1]) : '',
        notes.join(' ')));
    });

    // Airline, hotel and store brands, each on its own row.
    var brands = {};
    cards.forEach(function (c) {
      c.earn.forEach(function (e) {
        if (!e.brand) return;
        (brands[e.brand] = brands[e.brand] || []).push({ r: e.r, u: e.u, card: c });
      });
    });
    Object.keys(brands).sort().forEach(function (b) {
      var t = tiers(brands[b]);
      rows.push(swipeRow(tx('{brand} purchases', { brand: b }), pickText(t[0]), t[1] ? pickText(t[1]) : '', ''));
    });

    // Outside the US: foreign transaction fees.
    // ftf null means the issuer's page didn't confirm the fee either way.
    var free = cards.filter(function (c) { return c.ftf === false; });
    var fee = cards.filter(function (c) { return c.ftf === true; });
    var unknown = cards.filter(function (c) { return c.ftf == null; });
    var notes = [];
    if (fee.length) notes.push(tx('Avoid {list} (foreign transaction fees)', { list: fee.map(cardLabel).join(', ') }));
    if (unknown.length) notes.push(tx('Not confirmed for {list}; check the card terms', { list: unknown.map(cardLabel).join(', ') }));
    rows.push(swipeRow(tx('Outside the US'),
      free.length ? free.map(cardLabel).join(' · ') : tx('None of your cards is confirmed fee-free abroad'),
      '',
      notes.join('. ')));

    $('cbt-swipe-rows').replaceChildren.apply($('cbt-swipe-rows'), rows);
  }

  function drawCards() {
    var nodes = held().map(function (card) {
      var body = [];

      body.push(h('div', '', {}, [
        el('div', 'cbt-lbl', tx('Earn')),
        h('ul', 'cbt-list', {}, card.earn.map(function (e) {
          return el('li', '', rateText(e) + ' ' + e.what + (e.cap ? ' (' + e.cap + ')' : ''));
        }))
      ]));

      var credits = card.credits || [];
      if (credits.length) {
        body.push(h('div', '', {}, [
          el('div', 'cbt-lbl', tx('Credits')),
          h('ul', 'cbt-list', {}, credits.map(function (c) {
            return h('li', '', {}, [
              c.name + ': ' + creditAmount(c),
              c.enroll ? el('span', 'cc-badge plain cbt-enroll', tx('Enroll first')) : null,
              c.note ? el('span', 'cbt-k cbt-credit-note', c.note) : null
            ]);
          }))
        ]));
      }

      if (card.perks && card.perks.length) {
        body.push(h('div', '', {}, [
          el('div', 'cbt-lbl', tx('Perks')),
          h('ul', 'cbt-list', {}, card.perks.map(function (p) { return el('li', '', p); }))
        ]));
      }

      if (card.notes && card.notes.length) {
        body.push(h('div', 'ccb-chips', {}, card.notes.map(function (n) { return el('span', 'cc-badge plain', n); })));
      }

      // Where these facts come from, so visitors can check them.
      body.push(h('p', 'cbt-k cbt-source', {}, [
        card.checked
          ? tx('Checked {date} on ', { date: parseDay(card.checked).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric' }) })
          : tx('Not checked yet. Source: '),
        h('a', '', { href: card.source, target: '_blank', rel: 'noopener' }, [card.source.replace(/^https:\/\/(www\.)?/, '').split('/')[0]])
      ]));

      var sub = card.fee ? tx('{fee} annual fee', { fee: money(card.fee) }) : tx('No annual fee');
      var yearly = credits.reduce(function (a, c) { return a + yearlyMax(c); }, 0);
      if (yearly) sub += ' · ' + tx('up to {v} a year in credits', { v: money(Math.round(yearly)) });

      var art = card.image ? h('img', 'cbt-art', { src: card.image, alt: '', loading: 'lazy' }) : el('span', 'cbt-art cbt-art-blank');
      return h('details', 'cbt-card', { 'data-card': card.id, open: !!openCards[card.id] }, [
        h('summary', '', {}, [
          art,
          h('span', 'cbt-card-title', {}, [
            h('span', 'cc-issuer', {}, [card.issuer, card.offered ? null : el('span', 'cc-badge plain cbt-closed', tx('No longer offered'))]),
            el('span', 'cbt-card-name', card.name),
            el('span', 'cbt-k', sub)
          ])
        ]),
        h('div', 'cbt-card-body', {}, body)
      ]);
    });
    $('cbt-card-list').replaceChildren.apply($('cbt-card-list'), nodes);
    var allOpen = nodes.length && nodes.every(function (n) { return n.open; });
    $('cbt-expand').textContent = allOpen ? tx('Collapse all') : tx('Expand all');
  }

  function drawAll() {
    drawPicker();
    if (!held().length) return;
    drawSwipe();
    drawCards();
  }

  /* ─── 5. Controls ─── */

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]');
    if (!b) return;
    var d = b.dataset;
    switch (d.act) {
      case 'pick': {
        var i = S.cards.indexOf(d.card);
        if (i >= 0) S.cards.splice(i, 1); else S.cards.push(d.card);
        save();
        drawAll();
        var again = document.querySelector('[data-act="pick"][data-card="' + d.card + '"]');
        if (again) again.focus();
        break;
      }
      case 'issuer': {
        issuerFilter = d.issuer;
        drawPicker();
        var chip = document.querySelector('[data-act="issuer"][data-issuer="' + d.issuer + '"]');
        if (chip) chip.focus();
        break;
      }
      case 'edit': editing = true; drawAll(); $('cbt-search').focus(); break;
      case 'done': editing = false; query = ''; $('cbt-search').value = ''; drawAll(); $('cbt-summary').scrollIntoView({ block: 'nearest' }); break;
      case 'expand': {
        var open = !held().every(function (c) { return openCards[c.id]; });
        held().forEach(function (c) { if (open) openCards[c.id] = true; else delete openCards[c.id]; });
        drawCards();
        break;
      }
    }
  });

  // Remember which card details are open across redraws.
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (!d.matches || !d.matches('details.cbt-card')) return;
    if (d.open) openCards[d.dataset.card] = true; else delete openCards[d.dataset.card];
  }, true);

  /* ─── 6. Start-up ─── */

  // Cards within an issuer: personal first, still-offered first, then by name.
  function cardOrder(a, b) {
    return (a.segment === b.segment ? 0 : a.segment === 'personal' ? -1 : 1) ||
      (a.offered === b.offered ? 0 : a.offered ? -1 : 1) ||
      a.name.localeCompare(b.name);
  }

  CardCatalog.load()
    .then(function (loaded) {
      catalog.categories = loaded.categories;
      // Issuers in index.json order; within each, personal and still-offered cards first.
      var issuers = [];
      loaded.cards.forEach(function (c) { if (issuers.indexOf(c.issuer) < 0) issuers.push(c.issuer); });
      issuers.forEach(function (issuer) {
        loaded.cards.filter(function (c) { return c.issuer === issuer; }).sort(cardOrder).forEach(function (c) {
          catalog.cards.push(c);
          byId[c.id] = c;
        });
      });
      // Drop saved cards that are no longer in the catalog.
      S.cards = S.cards.filter(function (id) { return byId[id]; });
      $('cbt-catalog-count').textContent = String(catalog.cards.length);
      $('cbt-search').addEventListener('input', function (e) { query = e.target.value; drawPicker(); });
      $('cbt-show-closed').addEventListener('change', function (e) { showClosed = e.target.checked; drawPicker(); });
      drawAll();
    })
    .catch(function () {
      $('cbt-groups').replaceChildren(el('p', 'ccb-meta', tx("The card list didn't load. Refresh the page to try again.")));
    });
})();
