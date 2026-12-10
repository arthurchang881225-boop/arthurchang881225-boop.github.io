/*
  Card catalog helpers, shared by the Card Benefits and Credit Card Bonus pages
  -------------------------------------------------------------------------------
  The card catalog in data/benefits/ is the one place a card's annual fee, earn
  rates, statement credits and perks are kept:

    data/benefits/index.json      purchase categories and the list of issuer files
    data/benefits/<issuer>.json   that issuer's cards

  The Credit Card Bonus page takes those facts from here for the cards it lists
  (data/cards.json holds only the welcome offers), so the two pages never disagree.

  CardCatalog.load(issuerNames)   fetches index.json and the issuer files (only the
                                  named issuers when a list is given). Resolves to
                                  { categories, cards, byId }; each card gets "issuer".
  CardCatalog.creditText(credit)  "$25 a month", "$300 twice a year"…
  CardCatalog.creditYearly(c)     most a credit can pay in a year (one-time: 0)
  CardCatalog.rateText(earn)      "5x" or "3%"

  Interface text goes through tx() (script.js) so it can show in Chinese.
*/

(function () {
  'use strict';

  var LOCALE = (window.I18N && window.I18N.locale) || 'en-US';
  var say = window.tx || function (text, vars) {
    return text.replace(/\{(\w+)\}/g, function (all, name) { return vars && name in vars ? vars[name] : all; });
  };

  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.json();
    });
  }

  function money(n) {
    var cents = Math.round(n * 100) % 100 !== 0;
    return '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', {
      minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2
    });
  }

  function parseDay(s) {
    var p = String(s).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  }

  function creditText(credit) {
    var a = money(credit.amt);
    switch (credit.cad) {
      case 'm': return credit.dec ? say('{a} a month, {dec} in December', { a: a, dec: money(credit.dec) }) : say('{a} a month', { a: a });
      case 'q': return say('{a} a quarter', { a: a });
      case 'h': return say('{a} twice a year', { a: a });
      case 'y': return say('{a} a year', { a: a });
      case 'a': return say('{a} each card year', { a: a });
      case 'o': return credit.end
        ? say('One time, by {date}', { date: parseDay(credit.end).toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric' }) })
        : say('One time');
    }
    return a;
  }

  function creditYearly(credit) {
    if (credit.cad === 'o') return 0;
    if (credit.cad === 'm') return credit.amt * 12 + (credit.dec ? credit.dec - credit.amt : 0);
    if (credit.cad === 'q') return credit.amt * 4;
    if (credit.cad === 'h') return credit.amt * 2;
    return credit.amt;
  }

  function rateText(e) {
    return e.r + (e.u === '%' ? '%' : 'x');
  }

  function load(issuerNames) {
    return getJson('data/benefits/index.json').then(function (index) {
      var issuers = (index.issuers || []).filter(function (iss) {
        return !issuerNames || issuerNames.indexOf(iss.name) >= 0;
      });
      return Promise.all(issuers.map(function (iss) { return getJson('data/benefits/' + iss.id + '.json'); }))
        .then(function (files) {
          var out = { categories: index.categories || [], cards: [], byId: {} };
          files.forEach(function (file) {
            (file.cards || []).forEach(function (card) {
              card.issuer = file.issuer;
              out.cards.push(card);
              out.byId[card.id] = card;
            });
          });
          return out;
        });
    });
  }

  window.CardCatalog = {
    load: load,
    creditText: creditText,
    creditYearly: creditYearly,
    rateText: rateText,
    money: money
  };
})();
