const crypto = require("crypto");

// 🎨 / ⚙️ EASY RULE CUSTOMIZATION — tweak any of these numbers anytime!
const RULES = {
  TRICKS_TO_WIN_HAND: 7,     // First team to 7 tricks wins the hand
  TARGET_MATCH_SCORE: 7,     // Default if room doesn't specify (3 or 7)
  POINTS_NORMAL: 1,          // Standard hand win
  POINTS_KOT: 2,             // Win 7-0 (Kot)
  POINTS_HAKEM_KOT: 3,       // Win 7-0 against the Hakem's team (Hakem Kot)
  TURN_STEP: 3,              // 3 = counter-clockwise (right, authentic Persian), 1 = clockwise (left)
  TRICK_CLEAR_DELAY_MS: 1800 // How long all 4 cards stay visible before clearing the table
};

const SUITS = ["S", "H", "C", "D"]; // Spades, Hearts, Clubs, Diamonds
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]; // 11=J, 12=Q, 13=K, 14=A
const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 }; // Alternating black/red prevents misclicks

function getTeam(seat) {
  return seat % 2 === 0 ? "A" : "B"; // Seats 0 & 2 = Team A, 1 & 3 = Team B
}

function nextSeat(seat) {
  return (seat + RULES.TURN_STEP) % 4;
}

function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      const rankLabel =
        rank === 14 ? "A" : rank === 13 ? "K" : rank === 12 ? "Q" : rank === 11 ? "J" : String(rank);
      deck.push({ id: `${rankLabel}${suit}`, suit, rank });
    }
  }
  return deck;
}

// Cryptographically secure Fisher-Yates shuffle
function shuffleDeck(deck) {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function sortHand(hand) {
  return [...hand].sort((a, b) => {
    if (SUIT_ORDER[a.suit] !== SUIT_ORDER[b.suit]) {
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    }
    return b.rank - a.rank; // Ace down to 2
  });
}

// Deal cards one by one face-up until someone hits an Ace — they become the first Hakem
function runAceDraw() {
  const drawDeck = shuffleDeck(createDeck());
  const aceDraw = [];
  let seat = 0;

  for (const card of drawDeck) {
    aceDraw.push({ seat, card });
    if (card.rank === 14) {
      return { hakemSeat: seat, aceDraw };
    }
    seat = nextSeat(seat);
  }
  return { hakemSeat: 0, aceDraw };
}

function dealFirstFive(game) {
  const deck = shuffleDeck(createDeck());
  const hands = [[], [], [], []];

  // Authentic order: start with the Hakem, deal 5 cards each (20 total)
  let seat = game.hakemSeat;
  for (let round = 0; round < 4; round++) {
    hands[seat] = sortHand(deck.splice(0, 5));
    seat = nextSeat(seat);
  }

  game.deck = deck; // 32 cards remaining (for two batches of 4 later)
  game.hands = hands;
  game.currentTrick = [];
  game.lastTrick = null;
  game.resolvingTrick = false;
  game.tricksWon = { A: 0, B: 0 };
  game.trumpSuit = null;
  game.currentTurnSeat = game.hakemSeat;
  game.dealerSeat = (game.hakemSeat + (4 - RULES.TURN_STEP)) % 4;
  game.handResult = null;
}

function dealRemainingEight(game) {
  // Two authentic batches of 4 cards each (4 + 4 = 8; 5 + 8 = 13 per player)
  for (let batch = 0; batch < 2; batch++) {
    let seat = game.hakemSeat;
    for (let round = 0; round < 4; round++) {
      game.hands[seat].push(...game.deck.splice(0, 4));
      seat = nextSeat(seat);
    }
  }
  for (let s = 0; s < 4; s++) {
    game.hands[s] = sortHand(game.hands[s]);
  }
}

function createMatch(room) {
  const { hakemSeat, aceDraw } = runAceDraw();
  const targetScore = Number(room.targetScore) === 3 ? 3 : RULES.TARGET_MATCH_SCORE;

  const game = {
    phase: "ace_draw", // ace_draw | choosing_trump | playing | hand_over | match_over
    handNumber: 1,
    hakemSeat,
    dealerSeat: (hakemSeat + (4 - RULES.TURN_STEP)) % 4,
    trumpSuit: null,
    currentTurnSeat: hakemSeat,
    targetScore,
    matchScore: { A: 0, B: 0 },
    tricksWon: { A: 0, B: 0 },
    deck: [],
    hands: [[], [], [], []],
    currentTrick: [],
    lastTrick: null,
    resolvingTrick: false,
    aceDraw,
    handResult: null,
    handHistory: [],
    trumpDeclaredAt: null,
    timers: { phase: null, trick: null },
  };

  room.game = game;
  room.phase = "playing";
  return game;
}

function startNextHand(game) {
  clearGameTimers(game);
  game.handNumber += 1;
  game.phase = "choosing_trump";
  game.aceDraw = [];
  game.trumpDeclaredAt = null;
  dealFirstFive(game);
}

function clearGameTimers(game) {
  if (!game?.timers) return;
  if (game.timers.phase) {
    clearTimeout(game.timers.phase);
    game.timers.phase = null;
  }
  if (game.timers.trick) {
    clearTimeout(game.timers.trick);
    game.timers.trick = null;
  }
}

function getLegalCardIds(game, seat) {
  if (game.phase !== "playing" || game.resolvingTrick) return [];
  if (game.currentTurnSeat !== seat) return [];

  const hand = game.hands[seat] || [];
  if (game.currentTrick.length === 0) {
    return hand.map((c) => c.id);
  }

  const ledSuit = game.currentTrick[0].card.suit;
  const matching = hand.filter((c) => c.suit === ledSuit);
  return (matching.length > 0 ? matching : hand).map((c) => c.id);
}

function selectTrump(game, seat, suit) {
  if (game.phase !== "choosing_trump") {
    return { ok: false, error: "Not waiting for trump selection." };
  }
  if (seat !== game.hakemSeat) {
    return { ok: false, error: "Only the Hakem can choose the trump suit." };
  }
  if (typeof suit !== "string" || !SUITS.includes(suit)) {
    return { ok: false, error: "Invalid trump suit." };
  }

  game.trumpSuit = suit;
  game.trumpDeclaredAt = Date.now();
  dealRemainingEight(game);
  game.phase = "playing";
  game.currentTurnSeat = game.hakemSeat;

  return { ok: true, trumpSuit: suit };
}

function determineTrickWinner(trick, trumpSuit) {
  const ledSuit = trick[0].card.suit;
  let winner = trick[0];

  for (let i = 1; i < trick.length; i++) {
    const play = trick[i];
    const pIsTrump = play.card.suit === trumpSuit;
    const wIsTrump = winner.card.suit === trumpSuit;

    if (pIsTrump && !wIsTrump) {
      winner = play;
    } else if (pIsTrump && wIsTrump && play.card.rank > winner.card.rank) {
      winner = play;
    } else if (!pIsTrump && !wIsTrump && play.card.suit === ledSuit && play.card.rank > winner.card.rank) {
      winner = play;
    }
  }

  const wasBoresh = ledSuit !== trumpSuit && winner.card.suit === trumpSuit;
  return {
    winnerSeat: winner.seat,
    winnerTeam: getTeam(winner.seat),
    winningCard: winner.card,
    wasBoresh,
  };
}

function playCard(game, seat, cardId) {
  if (game.phase !== "playing") {
    return { ok: false, error: "You cannot play a card right now." };
  }
  if (game.resolvingTrick) {
    return { ok: false, error: "Wait for the current trick to finish." };
  }
  if (game.currentTurnSeat !== seat) {
    return { ok: false, error: "It is not your turn." };
  }
  if (typeof cardId !== "string" || !cardId) {
    return { ok: false, error: "Invalid card." };
  }

  const hand = game.hands[seat];
  const cardIndex = hand.findIndex((c) => c.id === cardId);
  if (cardIndex === -1) {
    return { ok: false, error: "You do not have that card." };
  }

  const card = hand[cardIndex];
  if (game.currentTrick.length > 0) {
    const ledSuit = game.currentTrick[0].card.suit;
    const hasLedSuit = hand.some((c) => c.suit === ledSuit);
    if (hasLedSuit && card.suit !== ledSuit) {
      return { ok: false, error: "You must follow the suit led." };
    }
  }

  // Commit the legal move
  hand.splice(cardIndex, 1);
  game.currentTrick.push({ seat, card });

  if (game.currentTrick.length < 4) {
    game.currentTurnSeat = nextSeat(seat);
    return { ok: true, trickComplete: false, card };
  }

  // All 4 cards played — resolve the trick!
  const result = determineTrickWinner(game.currentTrick, game.trumpSuit);
  game.tricksWon[result.winnerTeam] += 1;
  game.resolvingTrick = true;
  game.lastTrick = {
    plays: [...game.currentTrick],
    ...result,
  };

  return { ok: true, trickComplete: true, card, trickResult: result };
}

function finishTrick(room) {
  const game = room.game;
  if (!game || !game.lastTrick) return;

  const lastResult = game.lastTrick;
  game.currentTrick = [];
  game.resolvingTrick = false;

  const winnerTeam = lastResult.winnerTeam;
  if (game.tricksWon[winnerTeam] >= RULES.TRICKS_TO_WIN_HAND) {
    const loserTeam = winnerTeam === "A" ? "B" : "A";
    const hakemTeam = getTeam(game.hakemSeat);

    let pointsAwarded = RULES.POINTS_NORMAL;
    let kotType = null;
    if (game.tricksWon[loserTeam] === 0) {
      if (loserTeam === hakemTeam) {
        pointsAwarded = RULES.POINTS_HAKEM_KOT;
        kotType = "hakem_kot";
      } else {
        pointsAwarded = RULES.POINTS_KOT;
        kotType = "kot";
      }
    }

    game.matchScore[winnerTeam] += pointsAwarded;
    const nextHakemSeat =
      winnerTeam === hakemTeam ? game.hakemSeat : nextSeat(game.hakemSeat);

    const hakemPlayer = room.players.find((p) => p.seat === game.hakemSeat);
    const handSummary = {
      handNumber: game.handNumber,
      winnerTeam,
      tricksWon: { ...game.tricksWon },
      trumpSuit: game.trumpSuit,
      hakemSeat: game.hakemSeat,
      hakemName: hakemPlayer?.name || `Seat ${game.hakemSeat + 1}`,
      kotType,
      pointsAwarded,
      nextHakemSeat,
      matchScore: { ...game.matchScore },
    };

    game.handHistory.unshift(handSummary);
    game.handResult = handSummary;
    game.hakemSeat = nextHakemSeat;

    const target = game.targetScore || RULES.TARGET_MATCH_SCORE;
    if (game.matchScore[winnerTeam] >= target) {
      game.phase = "match_over";
    } else {
      game.phase = "hand_over";
    }
    return;
  }

  // Trick winner leads the next trick
  game.currentTurnSeat = lastResult.winnerSeat;
}

// Personalized view sent to ONE player — NEVER leaks opponents' cards!
function getPlayerView(room, viewerToken) {
  const game = room.game;
  if (!game) return null;

  const viewer = room.players.find((p) => p.token === viewerToken);
  if (!viewer) return null;

  const viewerSeat = viewer.seat;
  const showMyHand = game.phase !== "ace_draw";

  return {
    phase: game.phase,
    handNumber: game.handNumber,
    hakemSeat: game.hakemSeat,
    dealerSeat: game.dealerSeat,
    trumpSuit: game.trumpSuit,
    trumpDeclaredAt: game.trumpDeclaredAt,
    currentTurnSeat: game.currentTurnSeat,
    matchScore: { ...game.matchScore },
    targetScore: game.targetScore || RULES.TARGET_MATCH_SCORE,
    tricksWon: { ...game.tricksWon },
    tricksToWinHand: RULES.TRICKS_TO_WIN_HAND,
    currentTrick: game.currentTrick,
    lastTrick: game.lastTrick,
    resolvingTrick: game.resolvingTrick,
    aceDraw: game.phase === "ace_draw" ? game.aceDraw : [],
    handCounts: [0, 1, 2, 3].map((s) => game.hands[s].length),
    mySeat: viewerSeat,
    myHand: showMyHand ? game.hands[viewerSeat] : [],
    legalCardIds: getLegalCardIds(game, viewerSeat),
    handResult: game.handResult,
    handHistory: game.handHistory.slice(0, 10),
  };
}

module.exports = {
  RULES,
  createMatch,
  dealFirstFive,
  startNextHand,
  selectTrump,
  playCard,
  finishTrick,
  clearGameTimers,
  getPlayerView,
};