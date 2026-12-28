// Things worth remembering. Ids double as Steam achievement names.
export const ACHIEVEMENTS = [
  {
    id: 'first_win',
    name: 'On the board',
    note: 'Win your first match.',
    test: (s) => s.stats.won >= 1,
  },
  {
    id: 'cellar',
    name: 'Keys to the cellar',
    note: 'Beat Gus Tindall.',
    test: (s) => s.beaten('gus'),
  },
  {
    id: 'riverside',
    name: 'Out of the water',
    note: 'Beat Bruno Kessler.',
    test: (s) => s.beaten('bruno'),
  },
  {
    id: 'club',
    name: 'Club number one',
    note: 'Beat Priya Raman.',
    test: (s) => s.beaten('priya'),
  },
  {
    id: 'station',
    name: 'Right on time',
    note: 'Beat Viktor Halasz.',
    test: (s) => s.beaten('viktor'),
  },
  {
    id: 'desert',
    name: 'Just geometry',
    note: 'Beat Layla Sabry.',
    test: (s) => s.beaten('layla'),
  },
  {
    id: 'rooftop',
    name: 'Glitch fixed',
    note: 'Beat Kit Nakamura.',
    test: (s) => s.beaten('kit'),
  },
  {
    id: 'world',
    name: 'World number one',
    note: 'Beat Zara Quill.',
    test: (s) => s.beaten('zara'),
  },
  {
    id: 'stars_30',
    name: 'Collector',
    note: 'Earn 30 stars.',
    test: (s) => s.totalStars >= 30,
  },
  {
    id: 'stars_all',
    name: 'Nothing left to prove',
    note: 'Earn all 63 stars.',
    test: (s) => s.totalStars >= 63,
  },
  {
    id: 'rally_20',
    name: 'Long lungs',
    note: 'Win a rally of 20 shots.',
    test: (s, r) => r?.longestWon >= 20,
  },
  {
    id: 'rally_40',
    name: 'Still going',
    note: 'Win a rally of 40 shots.',
    test: (s, r) => r?.longestWon >= 40,
  },
  {
    id: 'dive_win',
    name: 'Floor burns',
    note: 'Win a rally you dived in.',
    test: (s, r) => r?.diveWins >= 1,
  },
  {
    id: 'nick',
    name: 'Dead nick',
    note: 'Hit the crack between wall and floor.',
    test: (s) => s.stats.nicks >= 1,
  },
  {
    id: 'nick_10',
    name: 'Crack shot',
    note: 'Hit ten nicks.',
    test: (s) => s.stats.nicks >= 10,
  },
  {
    id: 'bagel',
    name: 'Not today',
    note: 'Win a game without losing a point.',
    test: (s, r) => r?.won && r.cleanGame,
  },
  {
    id: 'comeback',
    name: 'Never in doubt',
    note: 'Win a match after facing match point.',
    test: (s, r) => r?.won && r.saved > 0,
  },
  {
    id: 'perfect_10',
    name: 'In the pocket',
    note: 'Time ten perfect shots in a match.',
    test: (s, r) => r?.perfect >= 10,
  },
  {
    id: 'daily_7',
    name: 'Creature of habit',
    note: 'Play the Daily Ten seven days running.',
    test: (s) => s.daily.streak >= 7,
  },
  {
    id: 'daily_25',
    name: 'Ten out of ten',
    note: 'Score 25 or more in a Daily Ten.',
    test: (s) => s.daily.best >= 25,
  },
  {
    id: 'gold_all',
    name: 'Coach’s favourite',
    note: 'Earn gold in every drill.',
    test: (s) => s.goldDrills,
  },
];

/** Newly earned ids for this state and, after a match, its result. */
export function newlyEarned(state, already, result) {
  return ACHIEVEMENTS.filter((a) => !already[a.id] && a.test(state, result));
}
