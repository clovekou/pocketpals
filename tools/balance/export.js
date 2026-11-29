var window = this; var PP = {}; window.PP = PP; PP.icon = function(){return ''}; PP.ICONS = {};
load('js/icons.js'); load('js/catalog-items.js'); load('js/catalog-pokemon.js'); load('js/catalog-evolution.js'); load('js/content-lumera.js'); load('js/content-gen1.js'); load('js/schema.js');
var C = PP.SCHEMA.collections;
var st = PP.SCHEMA.settings.reduce(function (a, g) { g.fields.forEach(function (f) { a[f.key] = f.def; }); return a; }, {});
print(JSON.stringify({
  pokemon: C.pokemon.rows.map(function (p) { return { id: p.id, dex: p.dex, t: [p.type1, p.type2].filter(function (x) { return x && x !== 'none'; }), hp: p.hp, atk: p.atk, def: p.def, spa: p.spatk, spd: p.spdef, spe: p.speed, catchRate: p.catchRate, baseExp: p.baseExp, growth: p.growth, learnset: p.learnset, evolvesFrom: p.evolvesFrom, evoMethod: p.evoMethod, evoLevel: p.evoLevel, legendary: p.legendary }; }),
  moves: C.moves.rows.map(function (m) { return { id: m.id, type: m.type, cat: m.category, power: m.power, acc: m.accuracy, pp: m.pp, priority: m.priority }; }),
  areas: C.locations.rows.filter(function (l) { return l.region === 'gen1'; }),
  encounters: C.encounters.rows.filter(function (e) { return /-wild$/.test(e.table); }),
  dungeons: C.dungeons.rows, items: C.items.rows.map(function (i) { return { id: i.id, buy: i.buy, sell: i.sell, currency: i.currency, heal: i.heal, ball: i.ball, drop: i.dropWeight, effectNeed: i.effectNeed, effectAmount: i.effectAmount }; }),
  settings: st,
}));
