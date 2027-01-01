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
  const [revealedDrawCount, setRevealedDrawCount] = useState(0);
  const [pendingPlay, setPendingPlay] = useState(null); // { seat, card } shown instantly on drop
  const [dragState, setDragState] = useState(null);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [isShuffling, setIsShuffling] = useState(() => game.phase === "ace_draw");
  const [dealtIds, setDealtIds] = useState(() => new Set());
  const [newestDealtId, setNewestDealtId] = useState(null);
  const [isDealing, setIsDealing] = useState(false);
  const [isGathering, setIsGathering] = useState(false);
  const [sweepTarget, setSweepTarget] = useState(null);

  const dragRef = useRef(null);
  const mountedRef = useRef(false);
  const prevPhaseRef = useRef(game.phase);
  const prevTrickLenRef = useRef(game.currentTrick.length);
  const prevResolvingRef = useRef(game.resolvingTrick);
  const prevHandNumberRef = useRef(game.handNumber);
  const seenCardIdsRef = useRef(new Set());
  const dealTimerRef = useRef(null);
  const dealStartTimerRef = useRef(null);
  const dealEndTimerRef = useRef(null);
  const isShufflingRef = useRef(isShuffling);
  const prevBannerRef = useRef(null);

  isShufflingRef.current = isShuffling;

  const bottomSeat = mySeat ?? game.mySeat ?? 0;
  const seatPositions = {
    top: (bottomSeat + 2) % 4,
    left: (bottomSeat + 1) % 4,
    right: (bottomSeat + 3) % 4,
    bottom: bottomSeat,
  };

  const getPlayer = (seat) =>
    room.players[seat] || {
      name: `Player ${seat + 1}`,
      avatar: "🎴",
      team: seat % 2 === 0 ? "A" : "B",
      connected: true,
    };

  const getSeatPosition = (seat) => {
    if (seat === seatPositions.bottom) return "bottom";
    if (seat === seatPositions.top) return "top";
    if (seat === seatPositions.left) return "left";
    return "right";
  };

  const myTeam = bottomSeat % 2 === 0 ? "A" : "B";
  const myHand = game.myHand || [];

  // Only show cards that have been dealt one-by-one so far, and hide any card just dropped
  const visibleHand = myHand.filter((c) => {
    if (pendingPlay && c.id === pendingPlay.card.id) return false;
    return dealtIds.has(c.id);
  });

  const displayedTrick = (() => {
    if (!pendingPlay) return game.currentTrick;
    const alreadyOnServer = game.currentTrick.some((p) => p.card.id === pendingPlay.card.id);
    return alreadyOnServer ? game.currentTrick : [...game.currentTrick, pendingPlay];
  })();

  // Unlock browser audio on first tap/click anywhere on the screen (iOS + Android)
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

  // Clear pending card once the server confirms it in currentTrick or advances the phase
  useEffect(() => {
    if (!pendingPlay) return;
    const confirmed = game.currentTrick.some((p) => p.card.id === pendingPlay.card.id);
    if (confirmed || game.phase !== "playing" || game.currentTrick.length === 0) {
      setPendingPlay(null);
      return;
    }
    // Safety net: if server rejects silently or drops packet, restore card after 3s
    const safety = setTimeout(() => setPendingPlay(null), 3000);
    return () => clearTimeout(safety);
  }, [game.currentTrick, game.phase, pendingPlay]);

  // Brief shuffle riffle animation & sound when a new game or Ace Draw starts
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

    if (game.phase === "ace_draw" || myHand.length === 0) {
      clearDealTimers();
      setIsDealing(false);
      return;
    }

    // Find newly arrived cards that haven't been dealt yet
    const newCards = myHand.filter((c) => !seenCardIdsRef.current.has(c.id));
    if (newCards.length === 0) return;

    // Mark them as seen right away so re-renders don't restart the sequence
    newCards.forEach((c) => seenCardIdsRef.current.add(c.id));

    // If reconnecting mid-hand during "playing" with > 5 unseen cards, show immediately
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
  }, [myHand, game.handNumber, game.phase]);

  // Sound when any opponent's card hits the central table
  useEffect(() => {
    if (game.currentTrick.length > prevTrickLenRef.current) {
      const lastCard = game.currentTrick[game.currentTrick.length - 1];
      if (!pendingPlay || lastCard?.card?.id !== pendingPlay.card.id) {
        soundEngine.playCardPlace();
      }
    }
    prevTrickLenRef.current = game.currentTrick.length;
  }, [game.currentTrick, pendingPlay]);

  // Trick end: pause briefly -> gather into center stack -> sweep to winner's seat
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

    const gatherTimer = setTimeout(() => {
      setIsGathering(true);
    }, 850);

    const sweepTimer = setTimeout(() => {
      setSweepTarget(winPos);
    }, 1220);

    return () => {
      clearTimeout(soundTimer);
      clearTimeout(gatherTimer);
      clearTimeout(sweepTimer);
    };
  }, [game.resolvingTrick, game.lastTrick, myTeam, bottomSeat]);

  // Sound for Trump Declared banner
  useEffect(() => {
    if (trumpBanner && trumpBanner !== prevBannerRef.current) {
      soundEngine.playTrumpDeclared();
    }
    prevBannerRef.current = trumpBanner;
  }, [trumpBanner]);

  // Sound for Hand Over & Match Over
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

  // Step-by-step Ace Draw reveal animation + card flip sound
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
    game.phase === "playing" &&
    !game.resolvingTrick &&
    !isDealing &&
    game.currentTurnSeat === bottomSeat;
  const isHakem = game.hakemSeat === bottomSeat;
  const hakemPlayer = getPlayer(game.hakemSeat);
  const currentTurnPlayer = getPlayer(game.currentTurnSeat);
  const aceDrawFinished =
    game.phase === "ace_draw" &&
    game.aceDraw.length > 0 &&
    revealedDrawCount >= game.aceDraw.length;
  const latestDrawEntry =
    game.phase === "ace_draw" && game.aceDraw.length > 0
      ? game.aceDraw[Math.min(revealedDrawCount - 1, game.aceDraw.length - 1)]
      : null;

  const legalSet = new Set(game.legalCardIds || []);
  const ledSuit = displayedTrick.length > 0 ? displayedTrick[0].card.suit : null;
  const winningPlayCardId = game.resolvingTrick && game.lastTrick?.winningCard?.id;
  const winningTrickPlayer =
    game.resolvingTrick && game.lastTrick ? getPlayer(game.lastTrick.winnerSeat) : null;

  function handleToggleMute() {
    setMuted(soundEngine.toggleMute());
  }

  function clickWrap(fn) {
    return (...args) => {
      soundEngine.unlock();
      soundEngine.playClick();
      fn?.(...args);
    };
  }

  function triggerPlay(card) {
    if (!isMyTurn || !legalSet.has(card.id) || pendingPlay) return;
    soundEngine.unlock();
    soundEngine.playCardPlace();
    setPendingPlay({ seat: bottomSeat, card });
    onPlayCard(card.id, () => setPendingPlay(null));
  }

  // DRAG UP TO PLAY — multi-touch guarded & mobile friendly
  function handleCardPointerDown(e, card) {
    if (!isMyTurn || !legalSet.has(card.id) || pendingPlay || dragRef.current) return;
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
    const { card, dy } = dragRef.current;
    dragRef.current = null;
    setDragState(null);

    if (dy < -42) {
      triggerPlay(card);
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
    const isPartner = seat === seatPositions.top;
    const isMe = seat === bottomSeat;
    const cardCount = game.handCounts?.[seat] ?? 0;

    return (
      <div
        className={`tbl-player tbl-pos-${pos} ${isSeatTurn ? "is-turn" : ""} ${
          isSeatHakem ? "is-hakem" : ""
        }`}
      >
        {pos === "top" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "top")}
        {pos === "left" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "left")}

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
              {isMe && <span className="mini-tag">YOU</span>}
              {isPartner && <span className="mini-tag partner">PARTNER</span>}
              {isSeatDealer && <span className="mini-tag dealer">D</span>}
            </div>
            <div className="player-sub-line">
              <span className={`team-dot-pill team-${player.team}`}>Team {player.team}</span>
              {isSeatHakem && <span className="hakem-pill">HAKEM</span>}
              {game.phase !== "ace_draw" && (
                <span className="card-count-pill">{cardCount} cards</span>
              )}
            </div>
          </div>
        </div>

        {/* Gold Flake pack + 2 loose cigarettes resting on rug beside player */}
        <img
          src="/goldflake.png"
          alt=""
          className="tbl-goldflake"
          draggable={false}
        />

        {/* Kashmiri Noon Chai cup resting on rug beside player */}
        <img
          src="/nunchai.png"
          alt=""
          className="tbl-nunchai"
          draggable={false}
        />

        {pos === "right" && game.phase !== "ace_draw" && renderOpponentBacks(cardCount, "right")}
      </div>
    );
  }

  const handResult = game.handResult;
  const matchWinner = game.phase === "match_over" ? handResult?.winnerTeam : null;

  return (
    <div className="game-screen">
      {/* TOP SCOREBOARD BAR */}
      <header className="game-hud">
        <div className="hud-scores">
          <div className={`hud-team team-A ${myTeam === "A" ? "is-mine" : ""}`}>
            <span className="hud-team-label">Team A {myTeam === "A" ? "(Us)" : ""}</span>
            <span className="hud-team-score">{game.matchScore.A}</span>
            <span className="hud-team-tricks">
              Tricks: {game.tricksWon.A}/{game.tricksToWinHand}
            </span>
          </div>

          <div className="hud-center-info">
            <span className="hud-hand-tag">HAND {game.handNumber}</span>
            {game.trumpSuit ? (
              <div className={`hud-trump ${SUIT_META[game.trumpSuit].cssClass}`}>
                <span className="hud-trump-symbol">{SUIT_META[game.trumpSuit].symbol}</span>
                <span className="hud-trump-text">HOKM</span>
              </div>
            ) : (
              <div className="hud-trump waiting">
                <span className="hud-trump-text">NO TRUMP</span>
              </div>
            )}
            <span className="hud-target">First to {game.targetScore}</span>
          </div>

          <div className={`hud-team team-B ${myTeam === "B" ? "is-mine" : ""}`}>
            <span className="hud-team-label">Team B {myTeam === "B" ? "(Us)" : ""}</span>
            <span className="hud-team-score">{game.matchScore.B}</span>
            <span className="hud-team-tricks">
              Tricks: {game.tricksWon.B}/{game.tricksToWinHand}
            </span>
          </div>
        </div>

        <div className="hud-actions">
          <span className="hud-room-code">#{room.code}</span>
          <button
            type="button"
            className={`hud-btn mute-btn ${muted ? "is-muted" : ""}`}
            onClick={handleToggleMute}
            title={muted ? "Unmute sound effects" : "Mute sound effects"}
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
          >
            {muted ? "🔇 Muted" : "🔊 SFX"}
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={clickWrap(() => setShowHistory(true))}
          >
            History ({game.handHistory?.length || 0})
          </button>
          <button type="button" className="hud-btn danger" onClick={clickWrap(onLeaveRoom)}>
            Leave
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
                    <h2 className="trump-prompt">Choose the Trump Suit (Hokm)</h2>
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
                    <h3>Choosing the Trump Suit...</h3>
                    <p>You already have your first 5 cards below.</p>
                  </div>
                )}
              </div>
            )}

            {(game.phase === "playing" ||
              game.phase === "hand_over" ||
              game.phase === "match_over") && (
              <div className="trick-zone">
                {ledSuit && !game.resolvingTrick && (
                  <div className={`led-pill ${SUIT_META[ledSuit].cssClass}`}>
                    Led: {SUIT_META[ledSuit].symbol} {SUIT_META[ledSuit].label}
                  </div>
                )}

                <div
                  className={`trick-cards-group ${isGathering ? "is-gathering" : ""} ${
                    sweepTarget ? `sweep-to-${sweepTarget}` : ""
                  }`}
                >
                  {displayedTrick.map((play, idx) => {
                    const pos = getSeatPosition(play.seat);
                    const isWinner = winningPlayCardId === play.card.id;
                    return (
                      <div
                        key={play.card.id}
                        className={`trick-card-slot trick-from-${pos} ${isWinner ? "is-winner" : ""}`}
                        style={{ zIndex: isWinner ? 10 : idx + 1 }}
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

        {/* TURN INDICATOR STRIP */}
        {game.phase === "playing" && !game.resolvingTrick && (
          <div className={`turn-banner ${isMyTurn ? "my-turn" : ""}`}>
            {isDealing
              ? "Dealing cards..."
              : isMyTurn
                ? "Your turn — drag a highlighted card up onto the rug!"
                : `Waiting for ${currentTurnPlayer.name} to play...`}
          </div>
        )}

        {error && <p className="game-error">{error}</p>}

        {/* MY HAND AT THE BOTTOM */}
        {game.phase !== "ace_draw" && (
          <section className="my-hand-dock" aria-label="Your cards">
            <div className="my-hand-fan">
              {visibleHand.map((card, idx) => {
                const count = visibleHand.length;
                const center = (count - 1) / 2;
                const offset = idx - center;
                const isLegal = isMyTurn && legalSet.has(card.id) && !pendingPlay;
                const isDimmed = isMyTurn && !isLegal;
                const isDragging = dragState?.card?.id === card.id;
                const isJustDealt = newestDealtId === card.id;
                const maxFanAngle = count > 8 ? 18 : 10;
                const angle = count > 1 ? (offset / center) * maxFanAngle : 0;
                const arcY = Math.abs(offset) * (count > 8 ? 2.4 : 1.5);

                const transform = isDragging
                  ? `translate(${dragState.dx}px, ${dragState.dy - 18}px) rotate(${
                      dragState.dx * 0.06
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
                      size="lg"
                      playable={isLegal}
                      dimmed={isDimmed}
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
            <h2 className={`result-title team-${handResult.winnerTeam}`}>
              Team {handResult.winnerTeam} Wins the Hand!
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
                  {handResult.tricksWon.A} – {handResult.tricksWon.B}
                </span>
              </div>
              <div>
                <span className="rs-label">Match Score</span>
                <span className="rs-val">
                  A: {handResult.matchScore.A} | B: {handResult.matchScore.B}
                </span>
              </div>
            </div>

            <p className="result-sub">
              Next Hakem: <strong>{getPlayer(handResult.nextHakemSeat).name}</strong>
            </p>

            {isHost ? (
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
              {matchWinner === myTeam ? "VICTORY!" : "MATCH COMPLETE"}
            </span>
            <h2 className={`result-title team-${matchWinner}`}>
              Team {matchWinner} Are the Champions!
            </h2>
            <p className="victory-names">
              {matchWinner === "A"
                ? `${getPlayer(0).name} & ${getPlayer(2).name}`
                : `${getPlayer(1).name} & ${getPlayer(3).name}`}
            </p>

            <div className="result-score-grid">
              <div>
                <span className="rs-label">Team A</span>
                <span className="rs-val">{game.matchScore.A}</span>
              </div>
              <div>
                <span className="rs-label">Team B</span>
                <span className="rs-val">{game.matchScore.B}</span>
              </div>
            </div>

            <div className="victory-buttons">
              {isHost ? (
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
              <h3>Match Hand History</h3>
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
                      <strong>Team {h.winnerTeam}</strong> ({h.tricksWon.A}-{h.tricksWon.B})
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