/*
  Home page script
  ----------------
  1. "What changed this week": the newest week in data/changes.json (written by the
     weekly site refresh, scripts/weekly-log.js). Each change links to its page.
     The section stays hidden when there is nothing to show.
  2. "Record-high card bonuses this week": the gallery, from data/cards.json, the
     same file the Credit Card Bonus page reads. The layout is the
     #home-bonus-template in index.html; this file only copies it and fills in each
     card. If the data can't load, the section is hidden.
  Change texts come from the data file and stay in English, like other offer details.
*/

/* ─── 1. What changed this week ─── */
(function () {
  'use strict';

  var SHOW = 6; // changes shown before "Show all"

  var section = document.getElementById('home-changes');
  var list = document.getElementById('home-changes-list');
  var more = document.getElementById('home-changes-more');
  if (!section || !list) return;

  var PAGES = {
    'credit-card-bonus': { href: '/credit-card-bonus', label: 'Card bonus' },
    'card-benefits': { href: '/card-benefits', label: 'Card benefits' },
    'bank-account-bonus': { href: '/bank-account-bonus', label: 'Bank bonus' }
  };
  var LOCALE = (window.I18N && window.I18N.locale) || 'en-US';

  function item(change) {
    var page = PAGES[change.page] || PAGES['credit-card-bonus'];
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = page.href;
    var tag = document.createElement('span');
    tag.className = 'changes-tag';
    tag.textContent = tx(page.label);
    var text = document.createElement('span');
    text.className = 'changes-text';
    text.textContent = change.text;
    a.appendChild(tag);
    a.appendChild(text);
    li.appendChild(a);
    return li;
  }

  fetch('data/changes.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (data) {
      var week = (data.weeks || [])[0];
      if (!week || !(week.items || []).length) return;
      var p = week.date.split('-').map(Number);
      var when = new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric' });
      document.getElementById('home-changes-date').textContent = tx('Checked {date}', { date: when });
      section.hidden = false;
      week.items.slice(0, SHOW).forEach(function (c) { list.appendChild(item(c)); });
      var rest = week.items.slice(SHOW);
      if (rest.length && more) {
        more.textContent = tx('Show all {n} changes', { n: week.items.length });
        more.hidden = false;
        more.addEventListener('click', function () {
          rest.forEach(function (c) { list.appendChild(item(c)); });
          more.hidden = true;
        });
      }
    })
    .catch(function () { /* the section stays hidden */ });
})();

/* ─── 2. Record-high card bonuses ─── */

(function () {
  'use strict';

  var MAX_TILES = 8; // how many cards the gallery shows

  var section = document.getElementById('home-bonuses');
  var track = document.getElementById('home-bonus-track');
  var template = document.getElementById('home-bonus-template');
  if (!section || !track || !template) return;

  /* Estimated bonus value in dollars, the same formula as the Credit Card Bonus page */
  function estValue(card) {
    return Math.round((card.bonus_points * card.cpp) / 100);
  }

  function fmtInt(n) {
    return n.toLocaleString('en-US');
  }

  /* Record-high offers, best estimated value first */
  function pickCards(cards) {
    return cards
      .filter(function (c) { return c.bonus_points >= c.best_ever; })
      .sort(function (a, b) { return estValue(b) - estValue(a); })
      .slice(0, MAX_TILES);
  }

  /* Card art, or a plain placeholder with the card name when there is no image */
  function artFor(card) {
    if (card.image) {
      var img = document.createElement('img');
      img.className = 'bonus-tile-art';
      img.src = card.image;
      img.alt = '';
      img.loading = 'lazy';
      return img;
    }
    var box = document.createElement('div');
    box.className = 'bonus-tile-art';
    box.textContent = card.short;
    return box;
  }

  function buildTile(card) {
    var node = template.content.firstElementChild.cloneNode(true);
    function slot(name) { return node.querySelector('[data-slot="' + name + '"]'); }

    slot('link').href = '/credit-card-bonus#' + card.segment;

    var issuer = slot('issuer');
    issuer.textContent = card.issuer;
    if (card.segment === 'business') {
      var tag = document.createElement('span');
      tag.className = 'bonus-tile-tag';
      tag.textContent = ' · ' + tx('Business');
      issuer.appendChild(tag);
    }

    slot('name').textContent = card.short;
    slot('art').replaceWith(artFor(card));
    slot('points').textContent = tx(card.as_high_as ? 'Up to {n} points' : '{n} points', { n: fmtInt(card.bonus_points) });
    slot('value').textContent = tx('Worth about {usd}', { usd: '$' + fmtInt(estValue(card)) });
    return node;
  }

  fetch('data/cards.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (data) {
      var picks = pickCards(data.cards || []);
      if (!picks.length) throw new Error('no record-high cards');
      picks.forEach(function (card) { track.appendChild(buildTile(card)); });
      // Let script.js update the arrow buttons now that the tiles are in place.
      track.dispatchEvent(new Event('scroll'));
    })
    .catch(function () {
      section.hidden = true;
    });
})();
