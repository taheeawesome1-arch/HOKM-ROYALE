import { useEffect, useRef, useState } from "react";
import PlayingCard from "./PlayingCard";
import { soundEngine } from "../soundEngine";
import "../game.css";

const SUITS = [
  { id: "S", symbol: "♠", label: "Spades", dark: true },
  { id: "H", symbol: "♥", label: "Hearts", dark: false },
  { id: "C", symbol: "♣", label: "Clubs", dark: true },
  { id: "D", symbol: "♦", label: "Diamonds", dark: false },
];

const SUIT_META = {
  S: { symbol: "♠", label: "Spades", cssClass: "suit-black" },
  H: { symbol: "♥", label: "Hearts", cssClass: "suit-red" },
  C: { symbol: "♣", label: "Clubs", cssClass: "suit-black" },
  D: { symbol: "♦", label: "Diamonds", cssClass: "suit-red" },
};

const SUIT_SORT_ORDER = { C: 0, H: 1, D: 2, S: 3 };
const RANK_SORT_ORDER = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

const CONFETTI_PIECES = Array.from({ length: 36 }, (_, i) => ({
  id: i,
  left: `${(i * 2.85 + (i % 5) * 1.1) % 98}%`,
  delay: `${(i % 9) * 0.22}s`,
  duration: `${2.8 + (i % 5) * 0.45}s`,
  color: ["#f4d77b", "#d4af37", "#22c55e", "#f7f4eb", "#38bdf8", "#fb7185"][i % 6],
  rotate: `${(i * 47) % 360}deg`,
}));

// Speed of sequential one-by-one dealing (higher = more suspense!)
const DEAL_STEP_MS = 320;

// Deterministic natural rug angle & tiny position jitter from card ID
function getNaturalCardJitter(cardId) {
  let hash = 0;
  const str = String(cardId || "card");
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  const abs = Math.abs(hash);
  const rot = (abs % 19) - 9; // -9deg to +9deg
  const dx = ((abs >> 3) % 13) - 6; // -6px to +6px
  const dy = ((abs >> 6) % 11) - 5; // -5px to +5px
  return { rot, dx, dy };
}

function Matchsticks({ count, playerName }) {
  if (!count || count <= 0) return null;
  const shown = Math.min(count, 13);
  const label = `${playerName ? `${playerName}: ` : ""}${count} ${
    count === 1 ? "trick won" : "tricks won"
  }`;
  return (
    <div className="tbl-matchsticks" aria-label={label} title={label}>
      {Array.from({ length: shown }).map((_, i) => (
        <span
          key={i}
          className="matchstick"
          style={{ "--ms-rot": `${((i % 3) - 1) * 5}deg` }}
        />
      ))}
    </div>
  );
}

function GameTable({
  room,
  game,
  mySeat,
  isHost,
  trumpBanner,
  error,
  onSelectTrump,
  onPlayCard,
  onNextHand,
  onRematch,
  onLeaveRoom,
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [sortHand, setSortHand] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [revealedDrawCount, setRevealedDrawCount] = useState(0);
  const [pendingPlay, setPendingPlay] = useState(null);
  const [dragState, setDragState] = useState(null);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [isShuffling, setIsShuffling] = useState(() => game.phase === "ace_draw");
  const [dealtIds, setDealtIds] = useState(() => new Set());
  const [newestDealtId, setNewestDealtId] = useState(null);
  const [isDealing, setIsDealing] = useState(false);
  const [isGathering, setIsGathering] = useState(false);
  const [sweepTarget, setSweepTarget] = useState(null);
  const [cardDrops, setCardDrops] = useState({});
  const [seatTrickCounts, setSeatTrickCounts] = useState([0, 0, 0, 0]);

  const dragRef = useRef(null);
  const copyTimerRef = useRef(null);
  const mountedRef = useRef(false);
  const prevPhaseRef = useRef(game.phase);
  const prevTrickLenRef = useRef(game.currentTrick.length);
  const prevResolvingRef = useRef(game.resolvingTrick);
  const prevHandNumberRef = useRef(game.handNumber);
  const trickHandRef = useRef(game.handNumber);
  const countedTricksRef = useRef(new Set());
  const seenCardIdsRef = useRef(new Set());
  const dealTimerRef = useRef(null);
  const dealStartTimerRef = useRef(null);
  const dealEndTimerRef = useRef(null);
  const isShufflingRef = useRef(isShuffling);
  const prevBannerRef = useRef(null);

  isShufflingRef.current = isShuffling;

  const isSpectator = Boolean(game.isSpectator || (mySeat === null && game.mySeat === null));
  const bottomSeat = isSpectator ? 0 : (mySeat ?? game.mySeat ?? 0);
  const seatPositions = {
    top: (bottomSeat + 2) % 4,
    left: (bottomSeat + 1) % 4,
    right: (bottomSeat + 3) % 4,
    bottom: bottomSeat,
  };

  const getPlayer = (seat) =>
    room.players[seat] || {
      name: `Seat ${seat + 1}`,
      avatar: "🎴",
      team: seat % 2 === 0 ? "A" : "B",
      connected: false,
    };

  const getSeatPosition = (seat) => {
    if (seat === seatPositions.bottom) return "bottom";
    if (seat === seatPositions.top) return "top";
    if (seat === seatPositions.left) return "left";
    return "right";
  };

  const myTeam = bottomSeat % 2 === 0 ? "A" : "B";
  const oppTeam = myTeam === "A" ? "B" : "A";
  const myHand = isSpectator ? [] : (game.myHand || []);

  const visibleHand = myHand
    .filter((c) => {
      if (pendingPlay && c.id === pendingPlay.card.id) return false;
      return dealtIds.has(c.id);
    })
    .sort((a, b) => {
      if (!sortHand) return 0;
      const suitDiff = (SUIT_SORT_ORDER[a.suit] ?? 9) - (SUIT_SORT_ORDER[b.suit] ?? 9);
      if (suitDiff !== 0) return suitDiff;
      return (RANK_SORT_ORDER[b.rank] ?? 0) - (RANK_SORT_ORDER[a.rank] ?? 0);
    });

  const displayedTrick = (() => {
    if (!pendingPlay) return game.currentTrick;
    const alreadyOnServer = game.currentTrick.some((p) => p.card.id === pendingPlay.card.id);
    return alreadyOnServer ? game.currentTrick : [...game.currentTrick, pendingPlay];
  })();

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Reset client-side fallback matchsticks on a fresh hand or rematch
  useEffect(() => {
    const isNewHand = game.handNumber !== trickHandRef.current;
    const isFreshStart =
      (game.phase === "ace_draw" || game.phase === "choosing_trump") &&
      (game.tricksWon?.A ?? 0) === 0 &&
      (game.tricksWon?.B ?? 0) === 0 &&
      !game.resolvingTrick;

    if (isNewHand || isFreshStart) {
      trickHandRef.current = game.handNumber;
      countedTricksRef.current = new Set();
      setSeatTrickCounts([0, 0, 0, 0]);
    }
  }, [
    game.handNumber,
    game.phase,
    game.tricksWon?.A,
    game.tricksWon?.B,
    game.resolvingTrick,
  ]);

  // Client-side fallback per-player trick tracker (used if server hasn't sent playerTricksWon)
  useEffect(() => {
    if (Array.isArray(game.playerTricksWon)) return;
    const shouldCount =
      (game.resolvingTrick || game.phase === "hand_over" || game.phase === "match_over") &&
      game.lastTrick &&
      typeof game.lastTrick.winnerSeat === "number";
    if (!shouldCount) return;

    const winSeat = game.lastTrick.winnerSeat;
    if (winSeat < 0 || winSeat > 3) return;
    const cardId = game.lastTrick.winningCard?.id;
    const key = cardId
      ? `${game.handNumber}:${cardId}`
      : `${game.handNumber}:${game.tricksWon?.A ?? 0}-${game.tricksWon?.B ?? 0}:${winSeat}`;

    if (countedTricksRef.current.has(key)) return;
    countedTricksRef.current.add(key);
    setSeatTrickCounts((prev) => {
      const next = [...prev];
      next[winSeat] = (next[winSeat] ?? 0) + 1;
      return next;
    });
  }, [
    game.playerTricksWon,
    game.resolvingTrick,
    game.phase,
    game.lastTrick,
    game.handNumber,
    game.tricksWon?.A,
    game.tricksWon?.B,
  ]);

  // Clear natural drop overrides when a new trick begins
  useEffect(() => {
    if (game.currentTrick.length === 0 && !pendingPlay) {
      setCardDrops({});
    }
  }, [game.currentTrick.length, pendingPlay]);

  // Unlock browser audio on first tap/click anywhere (iOS + Android)
  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("touchend", unlock, { once: true });
    window.addEventListener("click", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchend", unlock);
      window.removeEventListener("click", unlock);
    };
  }, []);

  useEffect(() => {
    if (!pendingPlay) return;
    const confirmed = game.currentTrick.some((p) => p.card.id === pendingPlay.card.id);
    if (confirmed || game.phase !== "playing" || game.currentTrick.length === 0) {
      setPendingPlay(null);
      return;
    }
    const safety = setTimeout(() => setPendingPlay(null), 3000);
    return () => clearTimeout(safety);
  }, [game.currentTrick, game.phase, pendingPlay]);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      if (game.phase === "ace_draw") {
        soundEngine.playShuffle();
        const t = setTimeout(() => setIsShuffling(false), 750);
        return () => clearTimeout(t);
      }
      return;
    }

    const handChanged = game.handNumber !== prevHandNumberRef.current;
    const enteringAceDraw = game.phase === "ace_draw" && prevPhaseRef.current !== "ace_draw";

    if (enteringAceDraw || (handChanged && game.phase === "choosing_trump")) {
      setIsShuffling(true);
      soundEngine.playShuffle();
      const t = setTimeout(() => setIsShuffling(false), 750);
      return () => clearTimeout(t);
    }
  }, [game.phase, game.handNumber]);

  // SEQUENTIAL ONE-BY-ONE CARD DEALING
  useEffect(() => {
    const clearDealTimers = () => {
      if (dealStartTimerRef.current) {
        clearTimeout(dealStartTimerRef.current);
        dealStartTimerRef.current = null;
      }
      if (dealTimerRef.current) {
        clearInterval(dealTimerRef.current);
        dealTimerRef.current = null;
      }
      if (dealEndTimerRef.current) {
        clearTimeout(dealEndTimerRef.current);
        dealEndTimerRef.current = null;
      }
    };

    const isFreshHand = game.handNumber !== prevHandNumberRef.current;
    if (isFreshHand) {
      prevHandNumberRef.current = game.handNumber;
      clearDealTimers();
      seenCardIdsRef.current = new Set();
      setDealtIds(new Set());
      setNewestDealtId(null);
      setIsDealing(false);
    }

    if (isSpectator || game.phase === "ace_draw" || myHand.length === 0) {
      clearDealTimers();
      setIsDealing(false);
      return;
    }

    const newCards = myHand.filter((c) => !seenCardIdsRef.current.has(c.id));
    if (newCards.length === 0) return;

    newCards.forEach((c) => seenCardIdsRef.current.add(c.id));

    if (
      game.phase === "playing" &&
      seenCardIdsRef.current.size === myHand.length &&
      myHand.length > 5 &&
      dealtIds.size === 0
    ) {
      setDealtIds(new Set(myHand.map((c) => c.id)));
      setIsDealing(false);
      setNewestDealtId(null);
      return;
    }

    const queue = newCards.map((c) => c.id);
    let idx = 0;
    setIsDealing(true);

    const dealOne = () => {
      const nextId = queue[idx];
      if (!nextId) {
        clearDealTimers();
        setIsDealing(false);
        setNewestDealtId(null);
        return;
      }
      setDealtIds((prev) => {
        const next = new Set(prev);
        next.add(nextId);
        return next;
      });
      setNewestDealtId(nextId);
      soundEngine.playDeal();
      idx += 1;
    };

    const startDelay = isShufflingRef.current ? 700 : 120;
    dealStartTimerRef.current = setTimeout(() => {
      dealOne();
      if (queue.length > 1) {
        dealTimerRef.current = setInterval(() => {
          if (idx >= queue.length) {
            clearDealTimers();
            setIsDealing(false);
            setNewestDealtId(null);
          } else {
            dealOne();
          }
        }, DEAL_STEP_MS);
      } else {
        dealEndTimerRef.current = setTimeout(() => {
          setIsDealing(false);
          setNewestDealtId(null);
        }, DEAL_STEP_MS);
      }
    }, startDelay);

    return () => {
      clearDealTimers();
    };
  }, [myHand, game.handNumber, game.phase, isSpectator]);

  useEffect(() => {
    if (game.currentTrick.length > prevTrickLenRef.current) {
      const lastCard = game.currentTrick[game.currentTrick.length - 1];
      if (!pendingPlay || lastCard?.card?.id !== pendingPlay.card.id) {
        soundEngine.playCardPlace();
      }
    }
    prevTrickLenRef.current = game.currentTrick.length;
  }, [game.currentTrick, pendingPlay]);

  useEffect(() => {
    const justResolved = !prevResolvingRef.current && game.resolvingTrick;
    prevResolvingRef.current = game.resolvingTrick;

    if (!justResolved || !game.lastTrick) {
      if (!game.resolvingTrick) {
        setIsGathering(false);
        setSweepTarget(null);
      }
      return;
    }

    const isMyTeamWin = game.lastTrick.winnerTeam === myTeam;
    const winSeat = game.lastTrick.winnerSeat;
    const winPos =
      winSeat === bottomSeat
        ? "bottom"
        : winSeat === (bottomSeat + 2) % 4
          ? "top"
          : winSeat === (bottomSeat + 1) % 4
            ? "left"
            : "right";

    const soundTimer = setTimeout(() => {
      if (game.lastTrick?.wasBoresh) {
        soundEngine.playBoresh();
      } else {
        soundEngine.playTrickWin(isMyTeamWin);
      }
    }, 150);

    const gatherTimer = setTimeout(() => setIsGathering(true), 850);
    const sweepTimer = setTimeout(() => setSweepTarget(winPos), 1220);

    return () => {
      clearTimeout(soundTimer);
      clearTimeout(gatherTimer);
      clearTimeout(sweepTimer);
    };
  }, [game.resolvingTrick, game.lastTrick, myTeam, bottomSeat]);

  useEffect(() => {
    if (trumpBanner && trumpBanner !== prevBannerRef.current) {
      soundEngine.playTrumpDeclared();
    }
    prevBannerRef.current = trumpBanner;
  }, [trumpBanner]);

  useEffect(() => {
    if (game.phase !== prevPhaseRef.current) {
      if (game.phase === "hand_over" && game.handResult) {
        soundEngine.playHandWin(game.handResult.winnerTeam === myTeam);
      } else if (game.phase === "match_over" && game.handResult) {
        soundEngine.playGameVictory(game.handResult.winnerTeam === myTeam);
      }
      prevPhaseRef.current = game.phase;
    }
  }, [game.phase, game.handResult, myTeam]);

  useEffect(() => {
    if (game.phase !== "ace_draw" || !game.aceDraw?.length) {
      setRevealedDrawCount(0);
      return;
    }

    const total = game.aceDraw.length;
    const stepMs = Math.min(290, Math.max(115, Math.floor(4800 / total)));
    setRevealedDrawCount(1);

    let count = 1;
    const timer = setInterval(() => {
      count += 1;
      setRevealedDrawCount(count);
      if (count < total) {
        soundEngine.playDeal();
      } else if (count === total) {
        soundEngine.playTrickWin(true);
        clearInterval(timer);
      }
    }, stepMs);

    return () => clearInterval(timer);
  }, [game.phase, game.aceDraw]);

  const isMyTurn =
    !isSpectator &&
    game.phase === "playing" &&
    !game.resolvingTrick &&
    !isDealing &&
    game.currentTurnSeat === bottomSeat;
  const isHakem = !isSpectator && game.hakemSeat === bottomSeat;
  const hakemPlayer = getPlayer(game.hakemSeat);
  const aceDrawFinished =
    game.phase === "ace_draw" &&
    game.aceDraw.length > 0 &&
    revealedDrawCount >= game.aceDraw.length;
  const latestDrawEntry =
    game.phase === "ace_draw" && game.aceDraw.length > 0
      ? game.aceDraw[Math.min(revealedDrawCount - 1, game.aceDraw.length - 1)]
      : null;

  const legalSet = new Set(isSpectator ? [] : (game.legalCardIds || []));
  const winningPlayCardId = game.resolvingTrick && game.lastTrick?.winningCard?.id;
  const winningTrickPlayer =
    game.resolvingTrick && game.lastTrick ? getPlayer(game.lastTrick.winnerSeat) : null;

  function handleToggleMute() {
    setMuted(soundEngine.toggleMute());
  }

  function handleCopyCode() {
    const code = room?.code || "";
    if (!code) return;
    soundEngine.unlock();
    soundEngine.playClick();

    const markCopied = () => {
      setCopiedCode(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCode(false), 1600);
    };

    const fallbackCopy = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = code;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        markCopied();
      } catch {
        // Ignore clipboard errors gracefully
      }
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function clickWrap(fn) {
    return (...args) => {
      soundEngine.unlock();
      soundEngine.playClick();
      fn?.(...args);
    };
  }

  function triggerPlay(card, dropMeta) {
    if (!isMyTurn || pendingPlay) return;
    // Enforce rules silently: if card isn't legal, don't drop it on the mat
    if (!legalSet.has(card.id)) return;

    if (dropMeta) {
      setCardDrops((prev) => ({
        ...prev,
        [card.id]: dropMeta,
      }));
    }

    soundEngine.unlock();
    soundEngine.playCardPlace();
    setPendingPlay({ seat: bottomSeat, card });
    onPlayCard(card.id, () => setPendingPlay(null));
  }

  function handleCardPointerDown(e, card) {
    if (!isMyTurn || pendingPlay || dragRef.current) return;
    soundEngine.unlock();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const start = {
      card,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
    };
    dragRef.current = start;
    setDragState(start);
  }

  function handleCardPointerMove(e) {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const updated = {
      ...dragRef.current,
      dx: e.clientX - dragRef.current.startX,
      dy: e.clientY - dragRef.current.startY,
    };
    dragRef.current = updated;
    setDragState(updated);
  }

  function handleCardPointerUp(e) {
    if (!dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const { card, dx, dy } = dragRef.current;
    dragRef.current = null;
    setDragState(null);

    if (dy < -36) {
      const naturalRot = Math.round(Math.max(-18, Math.min(18, dx * 0.1)));
      const naturalX = Math.round(Math.max(-20, Math.min(20, dx * 0.22)));
      const naturalY = Math.round(Math.max(-12, Math.min(12, (dy + 120) * 0.12)));
      triggerPlay(card, { rot: naturalRot, dx: naturalX, dy: naturalY });
    }
  }

  function handleCardPointerCancel() {
    dragRef.current = null;
    setDragState(null);
  }

  function renderOpponentBacks(count, orientation) {
    const shown = Math.min(count, 13);
    if (shown <= 0) return null;

    return (
      <div className={`opp-hand opp-hand-${orientation}`}>
        {Array.from({ length: shown }).map((_, idx) => {
          const offset = idx - (shown - 1) / 2;
          const style =
            orientation === "top"
              ? {
                  transform: `translateX(${offset * 15}px) rotate(${offset * 2.2}deg)`,
                  zIndex: idx,
                }
              : {
                  transform: `translateY(${offset * 11}px) rotate(${
                    orientation === "left" ? 90 + offset * 1.5 : -90 - offset * 1.5
                  }deg)`,
                  zIndex: idx,
                };
          return <PlayingCard key={idx} faceDown size="xs" style={style} />;
        })}
      </div>
    );
  }

  function renderPlayerBadge(seat, pos) {
    const player = getPlayer(seat);
    const isSeatTurn =
      game.phase === "playing" && !game.resolvingTrick && game.currentTurnSeat === seat;
    const isSeatHakem = game.hakemSeat === seat;
    const isSeatDealer = game.dealerSeat === seat;
    const isPartner = !isSpectator && seat === seatPositions.top;
    const isMe = !isSpectator && seat === bottomSeat;
    const cardCount = game.handCounts?.[seat] ?? 0;
    const seatTricks = Array.isArray(game.playerTricksWon)
      ? (game.playerTricksWon[seat] ?? 0)
      : (seatTrickCounts[seat] ?? 0);

    return (
      <div
        className={`tbl-player tbl-pos-${pos} ${isSeatTurn ? "is-turn" : ""} ${
          isSeatHakem ? "is-hakem" : ""
        }`}
      >
        {pos === "top" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "top")}
        {pos === "left" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "left")}

        <div className="player-seat-core">
          <div className="player-chip">
            <div className="player-avatar-wrap">
              <span className="player-avatar">{player.avatar}</span>
              <span className={`tbl-conn ${player.connected ? "on" : "off"}`} />
              {isSeatHakem && (
                <span className="hakem-crown" title="Hakem">
                  👑
                </span>
              )}
            </div>
            <div className="player-meta">
              <div className="player-name-line">
                <span className="player-name">{player.name}</span>
              </div>
              {(isMe || isPartner || isSeatDealer) && (
                <div className="player-sub-line">
                  {isMe && <span className="mini-tag">YOU</span>}
                  {isPartner && <span className="mini-tag partner">PARTNER</span>}
                  {isSeatDealer && <span className="mini-tag dealer">D</span>}
                </div>
              )}
            </div>
          </div>

          {/* INDIVIDUAL MATCHSTICKS — EACH PLAYER GETS ONE FOR EVERY TRICK THEY WIN */}
          {game.phase !== "ace_draw" && (
            <Matchsticks count={seatTricks} playerName={player.name} />
          )}
        </div>

        {/* Gold Flake pack + 2 loose cigarettes resting on rug beside player */}
        <img src="/goldflake.png" alt="" className="tbl-goldflake" draggable={false} />

        {/* Kashmiri Noon Chai cup resting on rug beside player */}
        <img src="/nunchai.png" alt="" className="tbl-nunchai" draggable={false} />

        {pos === "right" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "right")}
      </div>
    );
  }

  const handResult = game.handResult;
  const matchWinner = game.phase === "match_over" ? handResult?.winnerTeam : null;
  const spectatorCount = room.spectators?.length || game.spectatorCount || 0;

  return (
    <div className="game-screen">
      {/* TOP SCOREBOARD BAR */}
      <header className="game-hud">
        <div className="hud-scores">
          <div className="hud-team is-mine">
            <span className="hud-corner-dot" aria-hidden="true" />
            <span className="hud-team-label">{isSpectator ? "A" : "US"}</span>
            <span className="hud-score-medallion">
              <span className="hud-team-score">{game.matchScore[myTeam]}</span>
            </span>
          </div>

          <div className="hud-center-info">
            {game.trumpSuit ? (
              <div className={`hud-trump ${SUIT_META[game.trumpSuit].cssClass}`}>
                <span className="hud-ornament" aria-hidden="true">◆</span>
                <span className="hud-trump-gem">
                  <span className="hud-trump-symbol">{SUIT_META[game.trumpSuit].symbol}</span>
                </span>
                <span className="hud-trump-text">HOKM</span>
                <span className="hud-ornament" aria-hidden="true">◆</span>
              </div>
            ) : (
              <div className="hud-trump waiting">
                <span className="hud-ornament" aria-hidden="true">◆</span>
                <span className="hud-trump-text">NO TRUMP</span>
                <span className="hud-ornament" aria-hidden="true">◆</span>
              </div>
            )}
          </div>

          <div className="hud-team is-opp">
            <span className="hud-score-medallion">
              <span className="hud-team-score">{game.matchScore[oppTeam]}</span>
            </span>
            <span className="hud-team-label">{isSpectator ? "B" : "THEM"}</span>
            <span className="hud-corner-dot" aria-hidden="true" />
          </div>
        </div>

        <div className="hud-actions">
          {(isSpectator || spectatorCount > 0) && (
            <span className="hud-spectator-pill" title="Watching live">
              👁 {isSpectator ? "LIVE" : spectatorCount}
            </span>
          )}
          <button
            type="button"
            className="hud-room-code"
            onClick={handleCopyCode}
            title="Tap to copy room code"
          >
            {copiedCode ? (
              "✓ COPIED"
            ) : (
              <>
                <span className="code-hash">#</span>
                {room.code}
              </>
            )}
          </button>
          <button
            type="button"
            className={`hud-btn mute-btn ${muted ? "is-muted" : ""}`}
            onClick={handleToggleMute}
            title={muted ? "Unmute sound effects" : "Mute sound effects"}
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
          >
            {muted ? (
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon
                  points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"
                  fill="currentColor"
                  fillOpacity="0.22"
                />
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon
                  points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"
                  fill="currentColor"
                  fillOpacity="0.24"
                />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={clickWrap(() => setShowHistory(true))}
          >
            Log
          </button>
          <button type="button" className="hud-btn danger" onClick={clickWrap(onLeaveRoom)}>
            Exit
          </button>
        </div>
      </header>

      {/* TRUMP DECLARED BURST */}
      {trumpBanner && (
        <div className="trump-burst" role="status" aria-live="polite">
          <div className={`trump-burst-card ${SUIT_META[trumpBanner.suit]?.cssClass}`}>
            <span className="burst-symbol">{SUIT_META[trumpBanner.suit]?.symbol}</span>
            <span className="burst-title">TRUMP HAS BEEN DECLARED!</span>
            <span className="burst-sub">
              {trumpBanner.hakemName} chose {SUIT_META[trumpBanner.suit]?.label}
            </span>
          </div>
        </div>
      )}

      {/* MAIN RUG TABLE */}
      <main className="table-arena">
        <div className="felt-table">
          {/* ALWAYS-VISIBLE MOBILE ROOM CODE (TAP TO COPY) */}
          <button
            type="button"
            className="mobile-room-code"
            onClick={handleCopyCode}
            title="Tap to copy room code"
            aria-label={`Copy room code ${room.code}`}
          >
            {copiedCode ? (
              "✓ COPIED"
            ) : (
              <>
                <span className="code-hash">#</span>
                {room.code}
              </>
            )}
          </button>

          <div className="felt-shamseh" aria-hidden="true">
            <span className="shamseh-ring" />
            <span className="shamseh-text">HOKM ROYALE</span>
          </div>

          {renderPlayerBadge(seatPositions.top, "top")}
          {renderPlayerBadge(seatPositions.left, "left")}
          {renderPlayerBadge(seatPositions.right, "right")}
          {renderPlayerBadge(seatPositions.bottom, "bottom")}

          {/* CENTER PLAY ZONE */}
          <div className="table-center-stage">
            {isShuffling && (
              <div className="shuffle-stage" aria-live="polite">
                <div className="shuffle-deck">
                  <PlayingCard faceDown size="md" className="shuf-card shuf-l" />
                  <PlayingCard faceDown size="md" className="shuf-card shuf-c" />
                  <PlayingCard faceDown size="md" className="shuf-card shuf-r" />
                </div>
                <span className="stage-kicker">SHUFFLING DECK...</span>
              </div>
            )}

            {!isShuffling && game.phase === "ace_draw" && latestDrawEntry && (
              <div className="ace-draw-box">
                <p className="stage-kicker">DRAWING FOR HAKEM</p>
                <div className="ace-draw-card-slot" key={revealedDrawCount}>
                  <PlayingCard card={latestDrawEntry.card} size="lg" winning={aceDrawFinished} />
                </div>
                <p className={`ace-draw-caption ${aceDrawFinished ? "is-winner" : ""}`}>
                  {aceDrawFinished
                    ? isHakem
                      ? "👑 YOU ARE THE HAKEM!"
                      : `👑 ${hakemPlayer.name} IS THE HAKEM!`
                    : `${getPlayer(latestDrawEntry.seat).name} drew...`}
                </p>
              </div>
            )}

            {!isShuffling && game.phase === "choosing_trump" && (
              <div className="trump-select-box">
                {isHakem ? (
                  <>
                    <span className="hakem-banner-tag">👑 YOU ARE THE HAKEM</span>
                    <h2 className="trump-prompt">Choose Trump (Hokm)</h2>
                    <div className="suit-choice-grid">
                      {SUITS.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`suit-btn ${s.dark ? "dark" : "red"}`}
                          onClick={clickWrap(() => onSelectTrump(s.id))}
                        >
                          <span className="suit-btn-sym">{s.symbol}</span>
                          <span className="suit-btn-lbl">{s.label}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="waiting-hakem">
                    <span className="hakem-banner-tag">
                      {hakemPlayer.avatar} {hakemPlayer.name}
                    </span>
                    <h3>Choosing Trump Suit...</h3>
                    <p>
                      {isSpectator
                        ? "Spectator mode — hands are hidden."
                        : "Cards flip once trump is chosen."}
                    </p>
                  </div>
                )}
              </div>
            )}

            {(game.phase === "playing" ||
              game.phase === "hand_over" ||
              game.phase === "match_over") && (
              <div className="trick-zone">
                <div
                  className={`trick-cards-group ${isGathering ? "is-gathering" : ""} ${
                    sweepTarget ? `sweep-to-${sweepTarget}` : ""
                  }`}
                >
                  {displayedTrick.map((play, idx) => {
                    const pos = getSeatPosition(play.seat);
                    const isWinner = winningPlayCardId === play.card.id;
                    const drop = cardDrops[play.card.id] || getNaturalCardJitter(play.card.id);

                    return (
                      <div
                        key={play.card.id}
                        className={`trick-card-slot trick-from-${pos} ${isWinner ? "is-winner" : ""}`}
                        style={{
                          zIndex: isWinner ? 10 : idx + 1,
                          "--drop-x": `${drop.dx}px`,
                          "--drop-y": `${drop.dy}px`,
                          "--drop-rot": `${drop.rot}deg`,
                        }}
                      >
                        <PlayingCard card={play.card} size="md" winning={isWinner} />
                      </div>
                    );
                  })}
                </div>

                {game.resolvingTrick && winningTrickPlayer && (
                  <div className={`trick-winner-banner ${game.lastTrick?.wasBoresh ? "has-boresh" : ""}`}>
                    {game.lastTrick?.wasBoresh && <span className="boresh-tag">BORESH!</span>}
                    <span>{winningTrickPlayer.name} takes the trick!</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {error && <p className="game-error">{error}</p>}

        {/* MY HAND AT THE BOTTOM (ALL CARDS LOOK NATURAL — NO DIMMING / NO HINTS) */}
        {!isSpectator && game.phase !== "ace_draw" && (
          <section className="my-hand-dock" aria-label="Your cards">
            <button
              type="button"
              className={`hand-sort-btn ${sortHand ? "is-active" : ""}`}
              onClick={clickWrap(() => setSortHand((prev) => !prev))}
              title="Sort cards: Clubs, Hearts, Diamonds, Spades"
              aria-label="Sort cards"
            >
              ⇅
            </button>
            <div className="my-hand-fan">
              {visibleHand.map((card, idx) => {
                const count = visibleHand.length;
                const center = (count - 1) / 2;
                const offset = idx - center;
                const isDragging = dragState?.card?.id === card.id;
                const isJustDealt = newestDealtId === card.id;
                const hideCardFace = game.phase === "choosing_trump" && !isHakem;
                const maxFanAngle = count > 8 ? 16 : 8;
                const angle = count > 1 ? (offset / center) * maxFanAngle : 0;
                const arcY = Math.abs(offset) * (count > 8 ? 2 : 1.2);

                const transform = isDragging
                  ? `translate(${dragState.dx}px, ${dragState.dy - 18}px) rotate(${
                      dragState.dx * 0.08
                    }deg) scale(1.06)`
                  : `translateY(${arcY}px) rotate(${angle}deg)`;

                return (
                  <div
                    key={card.id}
                    className={`hand-card-wrap ${isDragging ? "is-dragging" : ""}`}
                    style={{
                      transform,
                      zIndex: isDragging ? 999 : idx + 1,
                      touchAction: "none",
                    }}
                  >
                    <PlayingCard
                      card={card}
                      faceDown={hideCardFace}
                      size="lg"
                      playable={isMyTurn && !pendingPlay}
                      dimmed={false}
                      className={isJustDealt ? "is-dealing" : ""}
                      onPointerDown={(e) => handleCardPointerDown(e, card)}
                      onPointerMove={handleCardPointerMove}
                      onPointerUp={handleCardPointerUp}
                      onPointerCancel={handleCardPointerCancel}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* HAND OVER OVERLAY */}
      {game.phase === "hand_over" && handResult && (
        <div className="modal-backdrop">
          <div className="result-modal">
            <span className="result-kicker">HAND {handResult.handNumber} COMPLETE</span>
            <h2 className="result-title">
              {isSpectator
                ? `Team ${handResult.winnerTeam} Wins the Hand!`
                : handResult.winnerTeam === myTeam
                  ? "You Win the Hand!"
                  : "Opponents Win the Hand"}
            </h2>
            {handResult.kotType === "hakem_kot" && (
              <span className="kot-badge mega">HAKEM KOT! +3 PTS</span>
            )}
            {handResult.kotType === "kot" && <span className="kot-badge">KOT! +2 PTS</span>}
            {!handResult.kotType && (
              <span className="pts-badge">+{handResult.pointsAwarded} Point</span>
            )}

            <div className="result-score-grid">
              <div>
                <span className="rs-label">Tricks</span>
                <span className="rs-val">
                  {handResult.tricksWon[myTeam]} – {handResult.tricksWon[oppTeam]}
                </span>
              </div>
              <div>
                <span className="rs-label">Score</span>
                <span className="rs-val">
                  {handResult.matchScore[myTeam]} – {handResult.matchScore[oppTeam]}
                </span>
              </div>
            </div>

            <p className="result-sub">
              Next Hakem: <strong>{getPlayer(handResult.nextHakemSeat).name}</strong>
            </p>

            {isHost && !isSpectator ? (
              <button
                type="button"
                className="btn-gold full-width"
                onClick={clickWrap(onNextHand)}
              >
                Deal Next Hand
              </button>
            ) : (
              <p className="waiting-host-note">Waiting for the host to deal the next hand...</p>
            )}
          </div>
        </div>
      )}

      {/* MATCH OVER CELEBRATION + CONFETTI */}
      {game.phase === "match_over" && handResult && (
        <div className="modal-backdrop victory-bg">
          <div className="victory-confetti" aria-hidden="true">
            {CONFETTI_PIECES.map((p) => (
              <span
                key={p.id}
                className="confetti-piece"
                style={{
                  left: p.left,
                  backgroundColor: p.color,
                  animationDelay: p.delay,
                  animationDuration: p.duration,
                  "--rot": p.rotate,
                }}
              />
            ))}
          </div>

          <div className="result-modal victory-modal">
            <div className="trophy-glow">🏆</div>
            <span className="result-kicker">
              {isSpectator
                ? "MATCH COMPLETE"
                : matchWinner === myTeam
                  ? "VICTORY!"
                  : "MATCH COMPLETE"}
            </span>
            <h2 className="result-title">
              {isSpectator
                ? `Team ${matchWinner} Wins!`
                : matchWinner === myTeam
                  ? "Champions!"
                  : "Match Over"}
            </h2>
            <p className="victory-names">
              {matchWinner === "A"
                ? `${getPlayer(0).name} & ${getPlayer(2).name}`
                : `${getPlayer(1).name} & ${getPlayer(3).name}`}
            </p>

            <div className="result-score-grid">
              <div>
                <span className="rs-label">{isSpectator ? "A" : "US"}</span>
                <span className="rs-val">{game.matchScore[myTeam]}</span>
              </div>
              <div>
                <span className="rs-label">{isSpectator ? "B" : "THEM"}</span>
                <span className="rs-val">{game.matchScore[oppTeam]}</span>
              </div>
            </div>

            <div className="victory-buttons">
              {isHost && !isSpectator ? (
                <button type="button" className="btn-gold" onClick={clickWrap(onRematch)}>
                  Play Again
                </button>
              ) : (
                <p className="waiting-host-note">Waiting for host to start a rematch...</p>
              )}
              <button type="button" className="btn-outline" onClick={clickWrap(onLeaveRoom)}>
                Leave Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HAND HISTORY MODAL */}
      {showHistory && (
        <div className="modal-backdrop" onClick={clickWrap(() => setShowHistory(false))}>
          <div className="result-modal history-modal" onClick={(e) => e.stopPropagation()}>
            <div className="history-head">
              <h3>Hand History</h3>
              <button
                type="button"
                className="hud-btn"
                onClick={clickWrap(() => setShowHistory(false))}
              >
                Close
              </button>
            </div>
            {!game.handHistory?.length ? (
              <p className="muted-note">No completed hands yet.</p>
            ) : (
              <div className="history-list">
                {game.handHistory.map((h) => (
                  <div key={h.handNumber} className="history-row">
                    <span className="h-num">#{h.handNumber}</span>
                    <span className={`h-suit ${SUIT_META[h.trumpSuit]?.cssClass}`}>
                      {SUIT_META[h.trumpSuit]?.symbol}
                    </span>
                    <span className="h-info">
                      <strong>
                        {isSpectator
                          ? `Team ${h.winnerTeam}`
                          : h.winnerTeam === myTeam
                            ? "US"
                            : "THEM"}
                      </strong>{" "}
                      ({h.tricksWon[myTeam]}-{h.tricksWon[oppTeam]})
                      {h.kotType === "hakem_kot"
                        ? " • Hakem Kot!"
                        : h.kotType === "kot"
                          ? " • Kot!"
                          : ""}
                    </span>
                    <span className="h-pts">+{h.pointsAwarded}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default GameTable;