import { useId } from "react";

const RANK_LABELS = {
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

const SUIT_INFO = {
  S: { symbol: "♠", color: "#151921", accent: "#334155", name: "Spades" },
  H: { symbol: "♥", color: "#be123c", accent: "#e11d48", name: "Hearts" },
  C: { symbol: "♣", color: "#151921", accent: "#334155", name: "Clubs" },
  D: { symbol: "♦", color: "#be123c", accent: "#e11d48", name: "Diamonds" },
};

// Authentic playing-card pip positions: [x, y, flip180]
const PIP_LAYOUTS = {
  2: [
    [50, 29, false],
    [50, 111, true],
  ],
  3: [
    [50, 29, false],
    [50, 70, false],
    [50, 111, true],
  ],
  4: [
    [32, 29, false],
    [68, 29, false],
    [32, 111, true],
    [68, 111, true],
  ],
  5: [
    [32, 29, false],
    [68, 29, false],
    [50, 70, false],
    [32, 111, true],
    [68, 111, true],
  ],
  6: [
    [32, 29, false],
    [68, 29, false],
    [32, 70, false],
    [68, 70, false],
    [32, 111, true],
    [68, 111, true],
  ],
  7: [
    [32, 29, false],
    [68, 29, false],
    [50, 49, false],
    [32, 70, false],
    [68, 70, false],
    [32, 111, true],
    [68, 111, true],
  ],
  8: [
    [32, 29, false],
    [68, 29, false],
    [50, 49, false],
    [32, 70, false],
    [68, 70, false],
    [50, 91, true],
    [32, 111, true],
    [68, 111, true],
  ],
  9: [
    [32, 26, false],
    [68, 26, false],
    [32, 55, false],
    [68, 55, false],
    [50, 70, false],
    [32, 85, true],
    [68, 85, true],
    [32, 114, true],
    [68, 114, true],
  ],
  10: [
    [32, 26, false],
    [68, 26, false],
    [50, 41, false],
    [32, 55, false],
    [68, 55, false],
    [32, 85, true],
    [68, 85, true],
    [50, 99, true],
    [32, 114, true],
    [68, 114, true],
  ],
};

function CourtArt({ rank, suit, color, accent, goldId }) {
  const crownPoints =
    rank === 13
      ? "32,57 35,43 43,50 50,38 57,50 65,43 68,57"
      : rank === 12
        ? "35,57 39,46 45,52 50,41 55,52 61,46 65,57"
        : "36,57 39,47 50,44 61,47 64,57";

  const title = rank === 13 ? "KING" : rank === 12 ? "QUEEN" : "JACK";

  return (
    <g>
      <rect
        x="21"
        y="19"
        width="58"
        height="102"
        rx="6"
        fill="#faf6ea"
        stroke={`url(#${goldId})`}
        strokeWidth="1.6"
      />
      <rect
        x="24"
        y="22"
        width="52"
        height="96"
        rx="4"
        fill="none"
        stroke={accent}
        strokeWidth="0.6"
        strokeOpacity="0.35"
      />

      {/* Subtle royal diamond background */}
      <polygon
        points="50,27 72,70 50,113 28,70"
        fill={accent}
        fillOpacity="0.06"
      />

      {/* Royal Crown / Cap */}
      <polygon
        points={crownPoints}
        fill={`url(#${goldId})`}
        stroke={color}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <rect
        x={rank === 13 ? "32" : "35"}
        y="57"
        width={rank === 13 ? "36" : "30"}
        height="4.5"
        rx="1.5"
        fill={accent}
      />

      {/* Center Medallion & Suit */}
      <circle
        cx="50"
        cy="75"
        r="14"
        fill="#fffdf7"
        stroke={`url(#${goldId})`}
        strokeWidth="1.5"
      />
      <text
        x="50"
        y="76"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="20"
        fill={color}
        fontFamily="Georgia, serif"
      >
        {suit.symbol}
      </text>

      {/* Bottom Mirror Flourish */}
      <path
        d="M34 98 Q50 92 66 98"
        fill="none"
        stroke={`url(#${goldId})`}
        strokeWidth="1.4"
      />
      <text
        x="50"
        y="108"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="7.2"
        fontWeight="700"
        letterSpacing="2"
        fill={accent}
        fontFamily="Cinzel, Georgia, serif"
      >
        {title}
      </text>
      <text
        x="50"
        y="33"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="8.5"
        fontWeight="700"
        letterSpacing="1.6"
        fill={color}
        fillOpacity="0.85"
        fontFamily="Cinzel, Georgia, serif"
      >
        {RANK_LABELS[rank]}
      </text>
    </g>
  );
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
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const paperId = `paper-${uid}`;
  const goldId = `gold-${uid}`;
  const backId = `back-${uid}`;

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
        <svg viewBox="0 0 100 140" className="card-svg">
          <defs>
            <linearGradient id={backId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0f5c41" />
              <stop offset="50%" stopColor="#083827" />
              <stop offset="100%" stopColor="#041f16" />
            </linearGradient>
            <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f8e196" />
              <stop offset="50%" stopColor="#d4af37" />
              <stop offset="100%" stopColor="#9f791d" />
            </linearGradient>
          </defs>

          <rect x="0.5" y="0.5" width="99" height="139" rx="9" fill="#f7f2e4" />
          <rect x="5" y="5" width="90" height="130" rx="6" fill={`url(#${backId})`} />
          <rect
            x="9"
            y="9"
            width="82"
            height="122"
            rx="4"
            fill="none"
            stroke={`url(#${goldId})`}
            strokeWidth="1.2"
          />

          {/* Subtle lattice */}
          <path
            d="M15 25 L85 115 M85 25 L15 115 M50 12 L88 70 L50 128 L12 70 Z"
            fill="none"
            stroke={`url(#${goldId})`}
            strokeWidth="0.6"
            strokeOpacity="0.4"
          />

          {/* Persian Shamseh 8-point rosette */}
          <g transform="translate(50 70)">
            <rect
              x="-16"
              y="-16"
              width="32"
              height="32"
              fill="none"
              stroke={`url(#${goldId})`}
              strokeWidth="1.4"
            />
            <rect
              x="-16"
              y="-16"
              width="32"
              height="32"
              transform="rotate(45)"
              fill="none"
              stroke={`url(#${goldId})`}
              strokeWidth="1.4"
            />
            <circle r="10" fill="#06291d" stroke={`url(#${goldId})`} strokeWidth="1.2" />
            <circle r="4.5" fill={`url(#${goldId})`} />
          </g>
        </svg>
      </div>
    );
  }

  const suit = SUIT_INFO[card.suit] || SUIT_INFO.S;
  const label = RANK_LABELS[card.rank] || String(card.rank);
  const isCourt = card.rank >= 11 && card.rank <= 13;
  const isAce = card.rank === 14;
  const isAceSpades = isAce && card.suit === "S";
  const pips = PIP_LAYOUTS[card.rank] || [];

  return (
    <div
      className={classes}
      style={style}
      role={playable ? "button" : undefined}
      aria-label={`${label} of ${suit.name}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <svg viewBox="0 0 100 140" className="card-svg">
        <defs>
          <linearGradient id={paperId} x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0%" stopColor="#fffef9" />
            <stop offset="65%" stopColor="#f8f4e8" />
            <stop offset="100%" stopColor="#ece5d2" />
          </linearGradient>
          <linearGradient id={goldId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f5d97e" />
            <stop offset="50%" stopColor="#cfa631" />
            <stop offset="100%" stopColor="#946f18" />
          </linearGradient>
        </defs>

        {/* Card face & crisp subtle border */}
        <rect
          x="0.5"
          y="0.5"
          width="99"
          height="139"
          rx="9"
          fill={`url(#${paperId})`}
          stroke={winning ? "#f4d77b" : "#cfc4ab"}
          strokeWidth={winning ? "2" : "1"}
        />

        {/* Faint luxury inner border */}
        <rect
          x="4.5"
          y="4.5"
          width="91"
          height="131"
          rx="6"
          fill="none"
          stroke={`url(#${goldId})`}
          strokeOpacity="0.24"
          strokeWidth="0.7"
        />

        {/* Top-left Corner Index */}
        <text
          x="12.5"
          y="18"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={label === "10" ? "13.5" : "15.5"}
          fontWeight="800"
          fill={suit.color}
          fontFamily="Georgia, 'Times New Roman', serif"
        >
          {label}
        </text>
        <text
          x="12.5"
          y="31"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="12.5"
          fill={suit.color}
          fontFamily="Georgia, serif"
        >
          {suit.symbol}
        </text>

        {/* Bottom-right Mirrored Corner Index */}
        <g transform="rotate(180 50 70)">
          <text
            x="12.5"
            y="18"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={label === "10" ? "13.5" : "15.5"}
            fontWeight="800"
            fill={suit.color}
            fontFamily="Georgia, 'Times New Roman', serif"
          >
            {label}
          </text>
          <text
            x="12.5"
            y="31"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="12.5"
            fill={suit.color}
            fontFamily="Georgia, serif"
          >
            {suit.symbol}
          </text>
        </g>

        {/* Center Artwork */}
        {isAce && (
          <g>
            {isAceSpades && (
              <>
                <circle
                  cx="50"
                  cy="70"
                  r="31"
                  fill="none"
                  stroke={`url(#${goldId})`}
                  strokeWidth="1.5"
                  strokeDasharray="3 2.5"
                />
                <circle
                  cx="50"
                  cy="70"
                  r="25"
                  fill="#0c3a2a"
                  fillOpacity="0.06"
                  stroke={`url(#${goldId})`}
                  strokeWidth="1.4"
                />
              </>
            )}
            {!isAceSpades && (
              <polygon
                points="50,37 78,70 50,103 22,70"
                fill={suit.accent}
                fillOpacity="0.06"
                stroke={`url(#${goldId})`}
                strokeWidth="1"
              />
            )}
            <text
              x="50"
              y={isAceSpades ? "71" : "72"}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={isAceSpades ? "50" : "46"}
              fill={suit.color}
              fontFamily="Georgia, serif"
            >
              {suit.symbol}
            </text>
            {isAceSpades && (
              <text
                x="50"
                y="112"
                textAnchor="middle"
                fontSize="5.8"
                fontWeight="700"
                letterSpacing="1.6"
                fill="#946f18"
                fontFamily="Cinzel, Georgia, serif"
              >
                HOKM ROYALE
              </text>
            )}
          </g>
        )}

        {isCourt && (
          <CourtArt
            rank={card.rank}
            suit={suit}
            color={suit.color}
            accent={suit.accent}
            goldId={goldId}
          />
        )}

        {!isAce &&
          !isCourt &&
          pips.map(([x, y, flip], idx) => (
            <text
              key={idx}
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={card.rank >= 9 ? "20" : "22"}
              fill={suit.color}
              fontFamily="Georgia, serif"
              transform={flip ? `rotate(180 ${x} ${y})` : undefined}
            >
              {suit.symbol}
            </text>
          ))}
      </svg>
    </div>
  );
}

export default PlayingCard;