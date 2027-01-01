const RANK_NAMES = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "jack",
  12: "queen",
  13: "king",
  14: "ace",
};

const SUIT_FOLDERS = {
  S: "spades",
  H: "hearts",
  C: "clubs",
  D: "diamonds",
};

const SUIT_LABELS = {
  S: "Spades",
  H: "Hearts",
  C: "Clubs",
  D: "Diamonds",
};

// Change to "card back blue.svg" anytime if you want the blue deck!
const CARD_BACK_SRC = "/cards/card backs/card back red.svg";

function getCardImageSrc(card) {
  const rankName = RANK_NAMES[card.rank] || String(card.rank);
  const suitFolder = SUIT_FOLDERS[card.suit] || "spades";
  return `/cards/card fronts/${suitFolder}/${rankName} of ${suitFolder}.svg`;
}

function PlayingCard({
  card,
  faceDown = false,
  playable = false,
  dimmed = false,
  winning = false,
  size = "md",
  className = "",
  style = {},
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}) {
  const classes = [
    "playing-card",
    `card-${size}`,
    faceDown ? "is-back" : "is-face",
    playable ? "is-playable" : "",
    dimmed ? "is-dimmed" : "",
    winning ? "is-winning" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  if (faceDown || !card) {
    return (
      <div className={classes} style={style} aria-hidden="true">
        <img
          src={CARD_BACK_SRC}
          alt=""
          className="card-svg"
          draggable={false}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            objectFit: "contain",
            borderRadius: "8px",
            userSelect: "none",
            pointerEvents: "none",
          }}
        />
      </div>
    );
  }

  const rankLabel = RANK_NAMES[card.rank] || String(card.rank);
  const suitLabel = SUIT_LABELS[card.suit] || "Spades";

  return (
    <div
      className={classes}
      style={{
        ...style,
        borderRadius: "8px",
        boxShadow: winning
          ? "0 0 0 2px #f4d77b, 0 8px 20px rgba(244, 215, 123, 0.45)"
          : undefined,
      }}
      role={playable ? "button" : undefined}
      aria-label={`${rankLabel} of ${suitLabel}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <img
        src={getCardImageSrc(card)}
        alt={`${rankLabel} of ${suitLabel}`}
        className="card-svg"
        draggable={false}
        style={{
          width: "100%",
          height: "100%",
          display: "block",
          objectFit: "contain",
          borderRadius: "8px",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}

export default PlayingCard;