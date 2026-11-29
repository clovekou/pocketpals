// Gen 1 wild battle areas (Explore → Wild battles): the main progression while story mode is off.
// Each area is an ordinary row of Admin → Content → Areas (unlock level, rewards, boss, difficulty…) with its own encounter
// table in Content → Encounter tables / entries (who appears, at which levels, and how often). Levels are fixed per area, so
// the wild Pokémon never scale up with the player: getting stronger always means something.
// Unlocks follow the training caps (Phase 5): at each area's unlock level the cap already covers its strongest wild Pokémon.
window.PP = window.PP || {};
(function () {
  // [id, name, unlock, levelMin, levelMax, environment, walk picture, difficulty, boss, bossLevel, description]
  const AREAS = [
    ['starter-meadow', 'Starter Meadow', 1, 1, 5, 'grassland', 'path-forest', 'easy', 'none', 0, 'Soft grass and friendly Pokémon. The perfect place for a first battle.'],
    ['whispering-forest', 'Whispering Forest', 3, 5, 10, 'forest', 'path-deep-forest', 'easy', 'beedrill', 13, 'Tall trees hum with Bug and Grass Pokémon. Listen for the buzzing.'],
    ['crystal-creek', 'Crystal Creek', 5, 10, 15, 'water', 'path-ocean', 'normal', 'golduck', 18, 'A clear stream full of Water Pokémon, with a rare visitor now and then.'],
    ['rocky-highlands', 'Rocky Highlands', 8, 15, 20, 'mountain', 'path-forest', 'normal', 'onix', 23, 'Windy cliffs and boulders where tough Rock and Fighting Pokémon train.'],
    ['mystic-cavern', 'Mystic Cavern', 12, 20, 30, 'cave', 'path-cave', 'hard', 'haunter', 33, 'Glittering tunnels where Ghost and Psychic Pokémon play tricks in the dark.'],
    ['ember-volcano', 'Ember Volcano', 16, 30, 40, 'mountain', 'path-cave', 'hard', 'arcanine', 43, 'Hot slopes and lava pools, home to proud Fire Pokémon.'],
    ['frostpeak-mountain', 'Frostpeak Mountain', 20, 40, 50, 'mountain', 'path-cave', 'hard', 'lapras', 53, 'A frozen peak of ice caves, snowfields and hardy Pokémon.'],
    ['ancient-ruins', 'Ancient Ruins', 25, 50, 60, 'hideout', 'path-lab', 'expert', 'aerodactyl', 63, 'Old stone halls where fossil Pokémon have woken up.'],
    ['shadow-woods', 'Shadow Woods', 30, 60, 70, 'forest', 'path-deep-forest', 'expert', 'gengar', 73, 'A forest where the light never quite reaches. Something is always watching.'],
    ['dragons-valley', 'Dragon’s Valley', 35, 70, 80, 'mountain', 'path-forest', 'expert', 'dragonite', 83, 'A hidden valley where Dragon Pokémon gather by the falls.'],
    ['celestial-summit', 'Celestial Summit', 40, 80, 90, 'mountain', 'path-forest', 'master', 'snorlax', 93, 'Above the clouds, the strongest wild Pokémon rest between battles.'],
    ['legendary-realm', 'Legendary Realm', 45, 90, 100, 'island', 'path-underwater', 'master', 'mewtwo', 100, 'A place out of time. The legendary birds were seen here.'],
    ['master-trials', 'Master Trials', 50, 95, 100, 'hideout', 'path-lab', 'master', 'mew', 100, 'Only the very best trainers are allowed through these doors.'],
  ];
  // [species, share of the table in %, lowest level, highest level, rarity]; every table adds up to 100
  const POOLS = {
    'starter-meadow': [['pidgey', 25, 1, 4, 'common'], ['rattata', 25, 1, 4, 'common'], ['caterpie', 15, 1, 3, 'common'], ['weedle', 15, 1, 3, 'common'],
      ['spearow', 8, 3, 5, 'uncommon'], ['nidoran-f', 5, 3, 5, 'uncommon'], ['nidoran-m', 5, 3, 5, 'uncommon'], ['pikachu', 1.5, 4, 5, 'rare'], ['eevee', .5, 5, 5, 'very-rare']],
    'whispering-forest': [['oddish', 20, 5, 9, 'common'], ['bellsprout', 20, 5, 9, 'common'], ['metapod', 12, 6, 9, 'common'], ['kakuna', 12, 6, 9, 'common'],
      ['paras', 12, 6, 10, 'uncommon'], ['venonat', 12, 6, 10, 'uncommon'], ['butterfree', 5, 9, 10, 'rare'], ['beedrill', 5, 9, 10, 'rare'], ['scyther', 2, 10, 10, 'very-rare']],
    'crystal-creek': [['poliwag', 20, 10, 14, 'common'], ['psyduck', 18, 10, 14, 'common'], ['goldeen', 18, 10, 14, 'common'], ['magikarp', 14, 10, 15, 'common'],
      ['slowpoke', 10, 12, 15, 'uncommon'], ['krabby', 10, 12, 15, 'uncommon'], ['horsea', 6, 13, 15, 'rare'], ['staryu', 3, 13, 15, 'rare'], ['lapras', 1, 15, 15, 'very-rare']],
    'rocky-highlands': [['geodude', 20, 15, 19, 'common'], ['sandshrew', 18, 15, 19, 'common'], ['mankey', 16, 15, 19, 'common'], ['machop', 14, 16, 20, 'common'],
      ['ponyta', 10, 17, 20, 'uncommon'], ['cubone', 10, 17, 20, 'uncommon'], ['onix', 6, 18, 20, 'rare'], ['rhyhorn', 5, 18, 20, 'rare'], ['aerodactyl', 1, 20, 20, 'very-rare']],
    'mystic-cavern': [['zubat', 22, 20, 26, 'common'], ['gastly', 18, 20, 26, 'common'], ['graveler', 15, 24, 30, 'common'], ['clefairy', 12, 22, 28, 'uncommon'],
      ['drowzee', 12, 22, 28, 'uncommon'], ['golbat', 10, 26, 30, 'uncommon'], ['haunter', 6, 26, 30, 'rare'], ['kadabra', 4, 26, 30, 'rare'], ['ditto', 1, 25, 30, 'very-rare']],
    'ember-volcano': [['growlithe', 20, 30, 36, 'common'], ['vulpix', 20, 30, 36, 'common'], ['ponyta', 15, 30, 35, 'common'], ['rapidash', 12, 34, 40, 'uncommon'],
      ['magmar', 10, 34, 40, 'uncommon'], ['graveler', 10, 32, 38, 'uncommon'], ['charmeleon', 6, 35, 40, 'rare'], ['ninetales', 5, 37, 40, 'rare'], ['arcanine', 2, 40, 40, 'very-rare']],
    'frostpeak-mountain': [['seel', 18, 40, 46, 'common'], ['shellder', 18, 40, 46, 'common'], ['sandslash', 14, 42, 48, 'common'], ['primeape', 14, 42, 48, 'common'],
      ['dewgong', 10, 45, 50, 'uncommon'], ['jynx', 10, 44, 50, 'uncommon'], ['cloyster', 7, 46, 50, 'rare'], ['machoke', 6, 44, 50, 'rare'], ['lapras', 3, 48, 50, 'very-rare']],
    'ancient-ruins': [['kabuto', 16, 50, 56, 'common'], ['omanyte', 16, 50, 56, 'common'], ['marowak', 14, 52, 58, 'common'], ['hypno', 14, 52, 58, 'common'],
      ['porygon', 10, 54, 60, 'uncommon'], ['golem', 10, 54, 60, 'uncommon'], ['kabutops', 7, 56, 60, 'rare'], ['omastar', 7, 56, 60, 'rare'], ['aerodactyl', 4, 58, 60, 'rare'], ['alakazam', 2, 60, 60, 'very-rare']],
    'shadow-woods': [['haunter', 18, 60, 66, 'common'], ['golbat', 18, 60, 66, 'common'], ['venomoth', 14, 62, 68, 'common'], ['arbok', 12, 62, 68, 'uncommon'],
      ['muk', 10, 64, 70, 'uncommon'], ['weezing', 10, 64, 70, 'uncommon'], ['hypno', 10, 64, 70, 'uncommon'], ['gengar', 6, 68, 70, 'rare'], ['vileplume', 2, 70, 70, 'very-rare']],
    'dragons-valley': [['seadra', 16, 70, 76, 'common'], ['gyarados', 14, 70, 78, 'common'], ['nidoking', 14, 70, 76, 'common'], ['nidoqueen', 14, 70, 76, 'common'],
      ['rhydon', 12, 72, 78, 'uncommon'], ['dragonair', 12, 72, 78, 'uncommon'], ['charizard', 8, 76, 80, 'rare'], ['aerodactyl', 6, 76, 80, 'rare'], ['dragonite', 4, 80, 80, 'very-rare']],
    'celestial-summit': [['pidgeot', 16, 80, 86, 'common'], ['fearow', 14, 80, 86, 'common'], ['clefable', 14, 80, 86, 'common'], ['wigglytuff', 12, 80, 86, 'common'],
      ['dodrio', 12, 82, 88, 'uncommon'], ['starmie', 10, 82, 88, 'uncommon'], ['mr-mime', 10, 82, 88, 'uncommon'], ['alakazam', 7, 85, 90, 'rare'], ['snorlax', 5, 88, 90, 'very-rare']],
    'legendary-realm': [['dragonite', 16, 90, 96, 'common'], ['gyarados', 16, 90, 96, 'common'], ['arcanine', 14, 90, 96, 'common'], ['lapras', 14, 90, 96, 'common'],
      ['gengar', 10, 92, 98, 'uncommon'], ['alakazam', 10, 92, 98, 'uncommon'], ['snorlax', 10, 92, 98, 'uncommon'],
      ['articuno', 3, 95, 100, 'rare'], ['zapdos', 3, 95, 100, 'rare'], ['moltres', 3, 95, 100, 'rare'], ['mew', 1, 100, 100, 'very-rare']],
    'master-trials': [['venusaur', 10, 95, 100, 'common'], ['charizard', 10, 95, 100, 'common'], ['blastoise', 10, 95, 100, 'common'], ['machamp', 10, 95, 100, 'common'],
      ['golem', 10, 95, 100, 'common'], ['gengar', 10, 95, 100, 'common'], ['alakazam', 8, 96, 100, 'uncommon'], ['dragonite', 8, 96, 100, 'uncommon'],
      ['tauros', 6, 95, 100, 'uncommon'], ['kangaskhan', 6, 95, 100, 'uncommon'], ['snorlax', 5, 98, 100, 'rare'], ['aerodactyl', 5, 98, 100, 'rare'], ['lapras', 2, 100, 100, 'very-rare']],
  };
  // Phase 7 balance (from journey simulations): coins per trip grow ~15× from first to last area instead of ~40×,
  // explore EXP is a quarter of before, and Hard/Expert/Master areas have elite wild Pokémon
  const BAL = {
    coinsMin: [5, 8, 12, 16, 22, 28, 34, 42, 50, 60, 70, 80, 90], coinsMax: [15, 22, 30, 40, 50, 62, 75, 90, 105, 120, 140, 160, 180],
    exp: [1, 3, 4, 6, 7, 9, 10, 12, 13, 15, 16, 18, 19], bossCoins: [0, 60, 90, 120, 160, 200, 250, 300, 360, 420, 500, 600, 700],
    elite: { easy: 0, normal: 0, hard: 4, expert: 8, master: 12 },
  };
  PP.GEN1_BALANCE = BAL;
  const areas = AREAS.map(([id, name, unlock, lo, hi, env, walk, difficulty, boss, bossLevel, description], i) => ({
    id, name, region: 'gen1', environment: env, enabled: true, description, thumbnail: '', reqStep: 'none', unlockLevel: unlock, reqAreas: [], reqItems: [],
    levelMin: lo, levelMax: hi, recommendedLevel: hi, difficulty,
    // rewards rise gently with the area (balance: see README → Game balance); explore EXP is small, battles give most EXP
    encounterChance: 55, energyCost: 4 + i, coinsMin: BAL.coinsMin[i], coinsMax: BAL.coinsMax[i],
    gemChance: 2 + Math.round(i * .7), gemAmount: 1 + Math.floor(i / 5), itemChance: 20 + i, dropItem: 'random', exp: BAL.exp[i],
    eliteChance: BAL.elite[difficulty],
    background: 'home', battleBackground: 'auto', walkBackground: walk,
    boss, bossLevel: bossLevel || 1, bossCooldownHours: 20, bossCoins: boss === 'none' ? 0 : BAL.bossCoins[i],
    bossGems: boss === 'none' ? 0 : 2 + Math.floor(i / 2), bossExp: boss === 'none' ? 0 : (bossLevel || 1) * 4,
  }));
  const tables = AREAS.map(([id, name]) => ({ id: `${id}-wild`, name: `${name}: wild Pokémon`, location: id, method: 'walking', enabled: true, note: 'Gen 1 wild battle area (game design)' }));
  const encounters = [];
  Object.entries(POOLS).forEach(([area, list]) => list.forEach(([species, weight, lo, hi, rarity]) => encounters.push([`${area}-wild`, species, weight, lo, hi, rarity])));
  PP.GEN1 = { region: { id: 'gen1', name: 'Gen 1', enabled: true, description: 'The wild battle areas: from Starter Meadow to the Master Trials.', map: '' }, areas, tables, encounters };
})();
